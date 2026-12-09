
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

const admin = createClient(
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  },
);

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return response(405, {
      success: false,
      message: "Only POST requests are allowed.",
    });
  }

  try {
    // 1. Authenticate faculty using their Supabase JWT.

    const authorization = req.headers.get("Authorization");

    if (!authorization?.startsWith("Bearer ")) {
      return response(401, {
        success: false,
        message: "Faculty authentication is required.",
      });
    }

    const accessToken = authorization.slice(7).trim();

    if (!accessToken) {
      return response(401, {
        success: false,
        message: "Missing access token.",
      });
    }

    const facultyClient = createClient(
      SUPABASE_URL,
      SUPABASE_ANON_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
        global: {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
      },
    );

    const {
      data: userData,
      error: userError,
    } = await facultyClient.auth.getUser(accessToken);

    if (userError || !userData.user || !userData.user.email) {
      return response(401, {
        success: false,
        message: "Invalid or expired faculty session.",
      });
    }

    const faculty = userData.user;

    // Verify faculty role using the existing database helper.

    const {
      data: isFaculty,
      error: facultyError,
    } = await facultyClient.rpc("is_faculty");

    if (facultyError) {
      console.error("Faculty verification failed:", facultyError.message);

      return response(403, {
        success: false,
        message: "Could not verify faculty permissions.",
      });
    }

    if (isFaculty !== true) {
      return response(403, {
        success: false,
        message: "Only authorized faculty can review barcode scans.",
      });
    }

    // 2. Validate request.

    const body = await req.json();

    const scanId =
      typeof body.scanId === "string" ? body.scanId.trim() : "";

    const action =
      typeof body.action === "string"
        ? body.action.trim().toLowerCase()
        : "";

    const note =
      typeof body.note === "string"
        ? body.note.trim().slice(0, 1000)
        : "";

    if (!scanId || scanId.length > 120) {
      return response(400, {
        success: false,
        message: "A valid scanId is required.",
      });
    }

    if (!["approve", "reject"].includes(action)) {
      return response(400, {
        success: false,
        message: "Action must be approve or reject.",
      });
    }

    // 3. Read the stored scan.
    // Never trust attendance date/time supplied by the browser.

    const {
      data: scan,
      error: scanError,
    } = await admin
      .from("barcode_scans")
      .select(
        "scan_id, scan_date, scan_time, scan_timestamp, approval_status",
      )
      .eq("scan_id", scanId)
      .maybeSingle();

    if (scanError) {
      console.error("Scan lookup failed:", scanError.message);

      return response(500, {
        success: false,
        message: "Could not retrieve barcode scan.",
      });
    }

    if (!scan) {
      return response(404, {
        success: false,
        message: "Barcode scan was not found.",
      });
    }

    if (scan.approval_status !== "Pending") {
      return response(409, {
        success: false,
        approval_status: scan.approval_status,
        message: "This barcode scan has already been finalized.",
      });
    }

    // 4. Find the active semester and open session for this scan date.
    // Rejection does not require an attendance session.

    let semesterId: string | null = null;
    let sessionId: string | null = null;

    if (action === "approve") {
      const {
        data: semester,
        error: semesterError,
      } = await admin
        .from("semesters")
        .select("id")
        .eq("is_current", true)
        .eq("status", "Active")
        .maybeSingle();

      if (semesterError) {
        console.error("Semester lookup failed:", semesterError.message);

        return response(500, {
          success: false,
          message: "Could not verify the active semester.",
        });
      }

      if (!semester) {
        return response(400, {
          success: false,
          message: "No active semester is available.",
        });
      }

      semesterId = semester.id;

      const {
        data: session,
        error: sessionError,
      } = await admin
        .from("attendance_sessions")
        .select("id")
        .eq("semester_id", semesterId)
        .eq("date", scan.scan_date)
        .eq("session_status", "Open")
        .maybeSingle();

      if (sessionError) {
        console.error("Session lookup failed:", sessionError.message);

        return response(500, {
          success: false,
          message: "Could not verify the attendance session.",
        });
      }

      if (!session) {
        return response(403, {
          success: false,
          message: "No open attendance session exists for this scan date.",
        });
      }

      sessionId = session.id;
    }

    // 5. Call the existing secure atomic database function.

    const {
      data: result,
      error: rpcError,
    } = await admin.rpc("approve_barcode_scan_atomic", {
      p_scan_id: scanId,
      p_action: action,
      p_faculty_id: faculty.id,
      p_faculty_email: faculty.email,
      p_note: note || null,
      p_semester_id: semesterId,
      p_session_id: sessionId,
      p_date: action === "approve" ? scan.scan_date : null,
      p_scan_time: action === "approve" ? scan.scan_time : null,
      p_scan_timestamp:
        action === "approve" ? scan.scan_timestamp : null,
    });

    if (rpcError) {
      console.error("Approval RPC failed:", rpcError.message);

      return response(500, {
        success: false,
        message: "The attendance approval operation failed.",
      });
    }

    if (!result || typeof result !== "object") {
      return response(500, {
        success: false,
        message: "The database returned an invalid approval response.",
      });
    }

    const status =
      typeof result.http_status === "number"
        ? result.http_status
        : result.success === true
          ? 200
          : 400;

    return response(status, {
      ...result,
      scan_id: scanId,
    });
  } catch (error) {
    console.error("Unexpected approval error:", error);

    return response(500, {
      success: false,
      message: "Unexpected server error during faculty approval.",
    });
  }
});
