
// AttendEdge Supabase Edge Function: approve-barcode-scan
// Authenticated faculty-only approval/rejection endpoint.
// Attendance is recorded ONLY through approve_barcode_scan_atomic().

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface ApproveScanRequest {
  scanId: string;
  action: "approve" | "reject";
  note?: string;
}

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function normalizeTimeToHms(value: string): string {
  const trimmed = String(value ?? "").trim();

  if (/^\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00`;
  }

  return trimmed.slice(0, 8);
}

function getTrustedNow() {
  const now = new Date();

  return {
    iso: now.toISOString(),
    istDate: new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now),
    istTime: new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).format(now),
  };
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse(
      { success: false, message: "Method not allowed." },
      405,
    );
  }

  try {
    // 1. Validate server environment.
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const supabaseServiceKey = Deno.env.get(
      "SUPABASE_SERVICE_ROLE_KEY",
    );

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
      console.error("Required Supabase environment variables are missing.");

      return jsonResponse(
        { success: false, message: "Server configuration error." },
        500,
      );
    }

    // 2. Require authenticated faculty JWT.
    const authHeader = req.headers.get("Authorization") ?? "";

    if (!authHeader.startsWith("Bearer ")) {
      return jsonResponse(
        {
          success: false,
          message: "Faculty authentication required.",
        },
        401,
      );
    }

    const userClient = createClient(
      supabaseUrl,
      supabaseAnonKey,
      {
        global: {
          headers: { Authorization: authHeader },
        },
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      },
    );

    const { data: userData, error: userErr } =
      await userClient.auth.getUser();

    if (userErr || !userData?.user) {
      return jsonResponse(
        {
          success: false,
          message: "Invalid or expired faculty session.",
        },
        401,
      );
    }

    // Service-role client is server-side only.
    const serviceClient = createClient(
      supabaseUrl,
      supabaseServiceKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      },
    );

    // 3. Verify active faculty profile.
    const { data: faculty, error: facultyErr } =
      await serviceClient
        .from("faculty_profiles")
        .select("id, email, full_name, role, is_active")
        .eq("id", userData.user.id)
        .maybeSingle();

    if (facultyErr) {
      console.error("Faculty profile lookup failed:", facultyErr);

      return jsonResponse(
        {
          success: false,
          message: "Unable to verify faculty profile.",
        },
        500,
      );
    }

    if (
      !faculty ||
      faculty.is_active !== true ||
      !["faculty", "admin", "lab_instructor"].includes(
        faculty.role,
      ) ||
      !faculty.email
    ) {
      return jsonResponse(
        {
          success: false,
          message: "Forbidden: active faculty role required.",
        },
        403,
      );
    }

    // 4. Validate request body.
    let body: ApproveScanRequest;

    try {
      body = await req.json();
    } catch {
      return jsonResponse(
        { success: false, message: "Invalid JSON request body." },
        400,
      );
    }

    if (
      !body ||
      typeof body !== "object" ||
      typeof body.scanId !== "string" ||
      !["approve", "reject"].includes(body.action)
    ) {
      return jsonResponse(
        {
          success: false,
          message: "Invalid scanId or action (expected approve|reject).",
        },
        400,
      );
    }

    const scanId = body.scanId.trim();
    const action = body.action;
    const note = typeof body.note === "string"
      ? body.note.trim()
      : "";

    if (!scanId || scanId.length > 120 || note.length > 2000) {
      return jsonResponse(
        {
          success: false,
          message: "Invalid scanId or approval note length.",
        },
        400,
      );
    }

    const now = getTrustedNow();

    // 5. Approval path.
    if (action === "approve") {
      // Fetch the stored scan metadata.
      // Never replace the stored scan date/time with current time.
      const { data: scanMeta, error: scanMetaErr } =
        await serviceClient
          .from("barcode_scans")
          .select(
            "scan_date, scan_time, scan_timestamp, approval_status",
          )
          .eq("scan_id", scanId)
          .maybeSingle();

      if (scanMetaErr) {
        console.error("Barcode scan lookup failed:", scanMetaErr);

        return jsonResponse(
          {
            success: false,
            message: "Failed to query barcode scan.",
          },
          500,
        );
      }

      if (!scanMeta) {
        return jsonResponse(
          {
            success: false,
            message: "Barcode scan record not found.",
          },
          404,
        );
      }

      // Preliminary check only.
      // The SQL RPC repeats this check under FOR UPDATE.
      if (scanMeta.approval_status !== "Pending") {
        return jsonResponse(
          {
            success: false,
            approvalStatus: scanMeta.approval_status,
            message: "This barcode scan has already been finalized.",
          },
          409,
        );
      }

      const scanDate = scanMeta.scan_date;
      const scanTime = normalizeTimeToHms(scanMeta.scan_time);

      if (
        !scanDate ||
        !scanMeta.scan_time ||
        !scanMeta.scan_timestamp
      ) {
        return jsonResponse(
          {
            success: false,
            message: "Stored barcode scan date/time is incomplete.",
          },
          400,
        );
      }

      // 6. Find the current active semester.
      const { data: semester, error: semesterErr } =
        await serviceClient
          .from("semesters")
          .select(
            "id, opening_time, closing_time, is_current, status",
          )
          .eq("is_current", true)
          .eq("status", "Active")
          .maybeSingle();

      if (semesterErr) {
        console.error("Active semester lookup failed:", semesterErr);

        return jsonResponse(
          {
            success: false,
            message: "Failed to query active semester.",
          },
          500,
        );
      }

      if (!semester) {
        return jsonResponse(
          {
            success: false,
            message: "No active semester configured.",
          },
          400,
        );
      }

      // 7. Validate academic calendar using STORED scan date.
      const { data: calendarDay, error: calendarErr } =
        await serviceClient
          .from("academic_calendar")
          .select("is_working")
          .eq("semester_id", semester.id)
          .eq("date", scanDate)
          .maybeSingle();

      if (calendarErr) {
        console.error("Academic calendar lookup failed:", calendarErr);

        return jsonResponse(
          {
            success: false,
            message: "Failed to query academic calendar.",
          },
          500,
        );
      }

      if (calendarDay?.is_working !== true) {
        return jsonResponse(
          {
            success: false,
            message:
              `Approval rejected: ${scanDate} is missing from the academic calendar or is a non-working day.`,
          },
          400,
        );
      }

      // 8. Preliminary attendance-window validation.
      const openingTime = normalizeTimeToHms(
        semester.opening_time,
      );
      const closingTime = normalizeTimeToHms(
        semester.closing_time,
      );

      if (
        scanTime < openingTime ||
        scanTime > closingTime
      ) {
        return jsonResponse(
          {
            success: false,
            message:
              `Scan time ${scanTime} is outside the attendance window (${openingTime} - ${closingTime} IST).`,
          },
          400,
        );
      }

      // 9. Find or create the attendance session.
      const { data: existingSession, error: sessionErr } =
        await serviceClient
          .from("attendance_sessions")
          .select("id, session_status")
          .eq("semester_id", semester.id)
          .eq("date", scanDate)
          .maybeSingle();

      if (sessionErr) {
        console.error("Attendance session lookup failed:", sessionErr);

        return jsonResponse(
          {
            success: false,
            message: "Failed to query attendance session.",
          },
          500,
        );
      }

      let sessionId: string | null = null;

      if (existingSession) {
        if (existingSession.session_status !== "Open") {
          return jsonResponse(
            {
              success: false,
              message:
                `Attendance session for ${scanDate} is ${existingSession.session_status}.`,
            },
            403,
          );
        }

        sessionId = existingSession.id;
      } else {
        const { data: newSession, error: createSessionErr } =
          await serviceClient
            .from("attendance_sessions")
            .insert({
              semester_id: semester.id,
              date: scanDate,
              session_status: "Open",
              opened_at: now.iso,
              opened_by: faculty.id,
            })
            .select("id")
            .single();

        if (createSessionErr) {
          // Another request may have created this date's session.
          // The UNIQUE(semester_id, date) constraint prevents duplicates.
          if (createSessionErr.code === "23505") {
            const {
              data: concurrentSession,
              error: concurrentSessionErr,
            } = await serviceClient
              .from("attendance_sessions")
              .select("id, session_status")
              .eq("semester_id", semester.id)
              .eq("date", scanDate)
              .maybeSingle();

            if (concurrentSessionErr) {
              console.error(
                "Concurrent session lookup failed:",
                concurrentSessionErr,
              );

              return jsonResponse(
                {
                  success: false,
                  message:
                    "Failed to resolve concurrently created attendance session.",
                },
                500,
              );
            }

            if (!concurrentSession) {
              return jsonResponse(
                {
                  success: false,
                  message:
                    "Concurrent session creation conflict; no session could be resolved.",
                },
                409,
              );
            }

            if (concurrentSession.session_status !== "Open") {
              return jsonResponse(
                {
                  success: false,
                  message:
                    `Concurrent attendance session for ${scanDate} is not Open.`,
                },
                403,
              );
            }

            sessionId = concurrentSession.id;
          } else {
            console.error(
              "Attendance session creation failed:",
              createSessionErr,
            );

            return jsonResponse(
              {
                success: false,
                message: "Failed to create attendance session.",
              },
              500,
            );
          }
        } else {
          sessionId = newSession?.id ?? null;

          if (!sessionId) {
            return jsonResponse(
              {
                success: false,
                message:
                  "Attendance session creation returned no session ID.",
              },
              500,
            );
          }
        }
      }

      if (!sessionId) {
        return jsonResponse(
          {
            success: false,
            message: "Attendance session ID could not be resolved.",
          },
          500,
        );
      }

      // 10. Execute the atomic database approval RPC.
      // IMPORTANT:
      // p_scan_time receives the ORIGINAL stored database value.
      // Do not pass the normalized preliminary comparison value.
      const { data: rpcResult, error: rpcErr } =
        await serviceClient.rpc(
          "approve_barcode_scan_atomic",
          {
            p_scan_id: scanId,
            p_action: "approve",
            p_faculty_id: faculty.id,
            p_faculty_email: faculty.email,
            p_note: note,
            p_semester_id: semester.id,
            p_session_id: sessionId,
            p_date: scanMeta.scan_date,
            p_scan_time: scanMeta.scan_time,
            p_scan_timestamp: scanMeta.scan_timestamp,
          },
        );

      if (rpcErr) {
        console.error("Atomic approval RPC failed:", rpcErr);

        return jsonResponse(
          {
            success: false,
            message: "Atomic attendance approval failed.",
          },
          500,
        );
      }

      const httpStatus = Number(rpcResult?.http_status ?? 500);

      return jsonResponse(
        {
          success: Boolean(rpcResult?.success),
          scanId,
          approvalStatus: rpcResult?.approval_status ?? null,
          attendanceRecorded: Boolean(
            rpcResult?.attendance_recorded,
          ),
          attendanceRecordId:
            rpcResult?.attendance_record_id ?? null,
          approvedBy: faculty.email,
          approvedAt: rpcResult?.success ? now.iso : null,
          message: rpcResult?.message ?? null,
        },
        httpStatus >= 200 && httpStatus <= 599 ? httpStatus : 500,
      );
    }

    // 11. Explicit rejection path.
    // No semester, session, date, or time is required.
    const { data: rejectResult, error: rejectErr } =
      await serviceClient.rpc(
        "approve_barcode_scan_atomic",
        {
          p_scan_id: scanId,
          p_action: "reject",
          p_faculty_id: faculty.id,
          p_faculty_email: faculty.email,
          p_note: note,
          p_semester_id: null,
          p_session_id: null,
          p_date: null,
          p_scan_time: null,
          p_scan_timestamp: null,
        },
      );

    if (rejectErr) {
      console.error("Atomic rejection RPC failed:", rejectErr);

      return jsonResponse(
        {
          success: false,
          message: "Atomic barcode scan rejection failed.",
        },
        500,
      );
    }

    const rejectStatus = Number(
      rejectResult?.http_status ?? 500,
    );

    return jsonResponse(
      {
        success: Boolean(rejectResult?.success),
        scanId,
        approvalStatus: rejectResult?.approval_status ?? null,
        attendanceRecorded: Boolean(
          rejectResult?.attendance_recorded,
        ),
        attendanceRecordId:
          rejectResult?.attendance_record_id ?? null,
        rejectedBy: faculty.email,
        rejectedAt: rejectResult?.success ? now.iso : null,
        message: rejectResult?.message ?? null,
      },
      rejectStatus >= 200 && rejectStatus <= 599
        ? rejectStatus
        : 500,
    );
  } catch (err) {
    console.error("Unexpected approve-barcode-scan error:", err);

    return jsonResponse(
      {
        success: false,
        message: "Unexpected server error.",
      },
      500,
    );
  }
});
