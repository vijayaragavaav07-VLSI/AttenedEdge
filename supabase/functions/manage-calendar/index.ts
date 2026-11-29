// AttendEdge Supabase Edge Function: manage-calendar
// Handles bulk calendar generation, individual date overrides, and immutable audit logging.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Verify Faculty Auth Token
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authErr } = await supabase.auth.getUser(token);

    if (authErr || !user) {
      return new Response(
        JSON.stringify({ success: false, message: "Unauthorized: Faculty session required." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { action, semesterId, date, status, reason, pattern, startDate, endDate } = await req.json();

    if (action === "override_date") {
      // 1. Fetch current status
      const { data: currentDay } = await supabase
        .from("academic_calendar")
        .select("*")
        .eq("semester_id", semesterId)
        .eq("date", date)
        .single();

      const prevStatus = currentDay ? currentDay.status : "Default Timetable";
      const prevWorking = currentDay ? currentDay.is_working : false;
      const isWorking = status === "Working Day" || status === "Special Working Day";

      // 2. Upsert date in academic_calendar
      const dayOfWeek = new Date(date).getDay();
      const { data: updatedDay, error: calErr } = await supabase
        .from("academic_calendar")
        .upsert(
          {
            semester_id: semesterId,
            date,
            day_of_week: dayOfWeek,
            status,
            is_working: isWorking,
            is_override: true,
            faculty_reason: reason,
            updated_by: user.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "semester_id,date" }
        )
        .select()
        .single();

      if (calErr) throw calErr;

      // 3. Log Immutable Audit Record
      await supabase.from("semester_calendar_audit").insert({
        semester_id: semesterId,
        date,
        previous_status: prevStatus,
        new_status: status,
        previous_is_working: prevWorking,
        new_is_working: isWorking,
        reason: reason || "Faculty schedule override",
        faculty_id: user.id,
        faculty_email: user.email || "faculty@rmkcet.ac.in",
      });

      return new Response(
        JSON.stringify({
          success: true,
          message: `Date ${date} successfully updated to ${status}.`,
          day: updatedDay,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "generate_bulk") {
      // Generate all dates between startDate and endDate applying pattern
      // pattern: { 0: false, 1: true, 2: true, 3: true, 4: true, 5: true, 6: false }
      const start = new Date(startDate);
      const end = new Date(endDate);
      const entries = [];

      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const dateStr = d.toISOString().split("T")[0];
        const dow = d.getDay();
        const isWork = pattern[dow] !== undefined ? pattern[dow] : dow >= 1 && dow <= 5;
        const dayStatus = isWork ? "Working Day" : "Non-Working Day";

        entries.push({
          semester_id: semesterId,
          date: dateStr,
          day_of_week: dow,
          status: dayStatus,
          is_working: isWork,
          is_override: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }

      const { data: inserted, error: bulkErr } = await supabase
        .from("academic_calendar")
        .upsert(entries, { onConflict: "semester_id,date" });

      if (bulkErr) throw bulkErr;

      return new Response(
        JSON.stringify({
          success: true,
          message: `Generated ${entries.length} academic calendar dates for semester.`,
          count: entries.length,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ success: false, message: `Unknown action: ${action}` }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: err.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
