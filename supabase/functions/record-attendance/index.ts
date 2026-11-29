// AttendEdge Supabase Edge Function: record-attendance
// Validates Hardware Device, Trusted Server Time (Asia/Kolkata),
// Academic Calendar Working-Day Status, Student Hardware Index (0..62),
// and executes Atomic Attendance + Event Ingestion RPC.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-device-key, x-device-id",
};

interface AttendanceRequest {
  deviceId: string;
  studentIndex: number; // 0..62 (64-bit register bit position)
  captureId?: number;
  scanTime?: string;    // Client provided; strictly logged but NOT used for window check
  fsmResult?: number;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const body: AttendanceRequest = await req.json();
    const { deviceId, studentIndex, captureId = 0, fsmResult = 4 } = body;
    const deviceKeyHeader = req.headers.get("x-device-key") || "";

    // 1. Hardware Device Authentication & Identity Verification
    if (!deviceId || typeof deviceId !== "string") {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: 2, // BAD_ID / Unauthorized Device
          message: "Missing or invalid deviceId.",
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!deviceKeyHeader) {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: 2, // BAD_ID / Unauthorized Device
          message: "Missing device authentication credentials (x-device-key).",
        }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: device, error: devErr } = await supabase
      .from("hardware_devices")
      .select("*")
      .eq("device_id", deviceId)
      .single();

    if (devErr || !device) {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: 2, // BAD_ID / Unauthorized Device
          message: "Unauthorized hardware device. Device identity rejected.",
        }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Verify device status is not deactivated or error
    if (device.status === "Disconnected" || device.status === "Error") {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: 2,
          message: `Hardware device ${deviceId} is currently inactive or revoked (Status: ${device.status}).`,
        }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Verify device key: SHA-256 hash the incoming x-device-key header
    // and compare against the stored api_key_hash in hardware_devices.
    const storedHash = device.api_key_hash;
    if (!storedHash || !deviceKeyHeader) {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: 2,
          message: "Invalid device authentication credentials.",
        }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Compute SHA-256 hash of the incoming plaintext device key
    const encoder = new TextEncoder();
    const keyData = encoder.encode(deviceKeyHeader);
    const hashBuffer = await crypto.subtle.digest("SHA-256", keyData);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const computedHash = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

    if (computedHash !== storedHash) {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: 2,
          message: "Invalid device authentication credentials.",
        }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Update Device Heartbeat and state
    await supabase
      .from("hardware_devices")
      .update({ last_heartbeat: new Date().toISOString(), status: "Connected" })
      .eq("id", device.id);

    // 2. Resolve Active Semester
    const { data: semester, error: semErr } = await supabase
      .from("semesters")
      .select("*")
      .eq("is_current", true)
      .eq("status", "Active")
      .single();

    if (semErr || !semester) {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: 3,
          message: "No active semester configured in AttendEdge.",
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 3. Authoritative Trusted Server Time (Asia/Kolkata)
    // Server derives time independently; ignores any client-submitted scanTime
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    const parts = formatter.formatToParts(new Date());
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const todayStr = `${getPart("year")}-${getPart("month")}-${getPart("day")}`;
    const currentTimeStr = `${getPart("hour")}:${getPart("minute")}:${getPart("second")}`;
    const currentHM = `${getPart("hour")}:${getPart("minute")}`;

    // 4. Verify Academic Working Day in Calendar
    const { data: calDay } = await supabase
      .from("academic_calendar")
      .select("*")
      .eq("semester_id", semester.id)
      .eq("date", todayStr)
      .single();

    const isWorkingDay = calDay ? calDay.is_working : true;
    if (!isWorkingDay) {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: 3, // Out of window / non-working day
          message: `Attendance rejected: ${todayStr} is configured as a Non-Working Day (${calDay?.holiday_name || calDay?.faculty_reason || "Scheduled Off"}).`,
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 5. Verify Hardware Attendance Window (Default 08:00 - 08:35 Asia/Kolkata)
    const openTime = semester.opening_time.slice(0, 5);
    const closeTime = semester.closing_time.slice(0, 5);
    const inWindow = currentHM >= openTime && currentHM <= closeTime;

    if (!inWindow) {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: 3, // OUT_WINDOW
          message: `Attendance rejected: Outside attendance window (${openTime} - ${closeTime}). Current IST: ${currentTimeStr}`,
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 6. Validate Student Hardware Index (0..62)
    if (typeof studentIndex !== "number" || studentIndex < 0 || studentIndex > 62) {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: 2, // S_BAD_ID
          message: `Invalid student hardware index (${studentIndex}). Must be between 0 and 62.`,
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: student, error: stuErr } = await supabase
      .from("students")
      .select("*")
      .eq("hardware_index", studentIndex)
      .single();

    if (stuErr || !student || !student.is_active) {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: 2, // S_BAD_ID
          message: `Student hardware index ${studentIndex} is inactive or unassigned.`,
        }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 7. Ensure Attendance Session Exists
    let sessionId: string | null = null;
    const { data: session } = await supabase
      .from("attendance_sessions")
      .select("id, session_status")
      .eq("semester_id", semester.id)
      .eq("date", todayStr)
      .single();

    if (session) {
      if (session.session_status === "Closed") {
        return new Response(
          JSON.stringify({
            success: false,
            statusCode: 3,
            message: `Attendance rejected: Session for ${todayStr} was closed by faculty.`,
          }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      sessionId = session.id;
    } else {
      const { data: newSession } = await supabase
        .from("attendance_sessions")
        .insert({
          semester_id: semester.id,
          date: todayStr,
          session_status: "Open",
          opened_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (newSession) sessionId = newSession.id;
    }

    // 8. ATOMIC ATTENDANCE & HARDWARE EVENT INGESTION (RPC)
    // Invokes record_attendance_atomic() stored procedure via single PostgreSQL transaction
    const { data: rpcResult, error: rpcErr } = await supabase.rpc(
      "record_attendance_atomic",
      {
        p_device_id: deviceId,
        p_student_id: student.id,
        p_semester_id: semester.id,
        p_session_id: sessionId,
        p_date: todayStr,
        p_scan_time: currentTimeStr,
        p_scan_timestamp: new Date().toISOString(),
        p_flip_flop_bit: 1,
        p_hardware_source: device.device_type === "ESP32-CAM" ? "esp32_cam" : "fpga_uart",
        p_capture_id: captureId,
        p_fsm_status_code: 4, // S_RECORDED
        p_student_index: studentIndex,
        p_raw_payload: {
          rollNumber: student.roll_number,
          time: currentTimeStr,
          fsmResult: fsmResult,
        },
      }
    );

    if (rpcErr) {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: 0,
          message: `Transaction execution failed: ${rpcErr.message}`,
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Check RPC transaction outcome
    if (!rpcResult.success) {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: rpcResult.status_code || 1, // S_ALREADY
          message: rpcResult.message,
          student: {
            rollNumber: student.roll_number,
            name: student.full_name,
            index: student.hardware_index,
          },
        }),
        { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        statusCode: 4, // S_RECORDED
        message: `Attendance RECORDED: ${student.roll_number} (${student.full_name}) flip-flop bit updated 0 -> 1.`,
        record: {
          id: rpcResult.record_id,
          eventId: rpcResult.event_id,
          rollNumber: student.roll_number,
          name: student.full_name,
          hardwareIndex: student.hardware_index,
          time: currentTimeStr,
          date: todayStr,
        },
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        statusCode: 0,
        message: `Server Error: ${err.message}`,
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
