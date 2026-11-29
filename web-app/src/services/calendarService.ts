import { CalendarDay, CalendarAuditRecord, DayStatus } from "../types";
import { supabase, isSupabaseConfigured } from "./supabaseClient";

const LOCAL_CALENDAR_PREFIX = "attendedge_calendar_sem_";
const LOCAL_AUDIT_PREFIX = "attendedge_cal_audit_sem_";

export const calendarService = {
  // Generate date list between start and end date
  generateCalendarDays(
    semesterId: string,
    startDate: string,
    endDate: string,
    workingWeekdays: number[] = [1, 2, 3, 4, 5],
    holidays: { date: string; name: string }[] = []
  ): CalendarDay[] {
    const days: CalendarDay[] = [];
    const curr = new Date(startDate);
    const end = new Date(endDate);

    while (curr <= end) {
      const dateStr = curr.toISOString().split("T")[0];
      const dow = curr.getDay(); // 0=Sun..6=Sat
      const holiday = holidays.find((h) => h.date === dateStr);

      let status: DayStatus = "Working Day";
      let isWorking = true;

      if (holiday) {
        status = "Holiday";
        isWorking = false;
      } else if (!workingWeekdays.includes(dow)) {
        status = "Non-Working Day";
        isWorking = false;
      }

      days.push({
        semesterId,
        date: dateStr,
        dayOfWeek: dow,
        status,
        isWorking,
        isOverride: false,
        holidayName: holiday?.name,
      });

      curr.setDate(curr.getDate() + 1);
    }

    return days;
  },

  async getCalendarDays(semesterId: string, startDate?: string, endDate?: string): Promise<CalendarDay[]> {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from("academic_calendar")
          .select("*")
          .eq("semester_id", semesterId)
          .order("date", { ascending: true });

        if (!error && data && data.length > 0) {
          return data.map((d: any) => ({
            id: d.id,
            semesterId: d.semester_id,
            date: d.date,
            dayOfWeek: d.day_of_week,
            status: d.status as DayStatus,
            isWorking: d.is_working,
            isOverride: d.is_override,
            holidayName: d.holiday_name,
            facultyReason: d.faculty_reason,
            updatedBy: d.updated_by,
            updatedAt: d.updated_at,
          }));
        }
      } catch (e) {
        console.warn("Supabase calendar load error, fallback to local:", e);
      }
    }

    const saved = localStorage.getItem(`${LOCAL_CALENDAR_PREFIX}${semesterId}`);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }

    // Default generate if start and end dates provided
    if (startDate && endDate) {
      const generated = this.generateCalendarDays(semesterId, startDate, endDate);
      localStorage.setItem(`${LOCAL_CALENDAR_PREFIX}${semesterId}`, JSON.stringify(generated));
      return generated;
    }

    return [];
  },

  async saveCalendarDays(semesterId: string, days: CalendarDay[]): Promise<boolean> {
    localStorage.setItem(`${LOCAL_CALENDAR_PREFIX}${semesterId}`, JSON.stringify(days));

    if (isSupabaseConfigured) {
      try {
        const rows = days.map((d) => ({
          semester_id: d.semesterId,
          date: d.date,
          day_of_week: d.dayOfWeek,
          status: d.status,
          is_working: d.isWorking,
          is_override: d.isOverride,
          holiday_name: d.holidayName,
          faculty_reason: d.facultyReason,
          updated_at: new Date().toISOString(),
        }));

        const { error } = await supabase
          .from("academic_calendar")
          .upsert(rows, { onConflict: "semester_id,date" });
        if (error) console.error("Supabase upsert calendar error:", error);
      } catch (e) {
        console.error("Supabase save calendar exception:", e);
      }
    }

    return true;
  },

  async overrideDay(
    semesterId: string,
    date: string,
    newStatus: DayStatus,
    reason: string,
    facultyEmail: string
  ): Promise<CalendarDay> {
    const days = await this.getCalendarDays(semesterId);
    const idx = days.findIndex((d) => d.date === date);

    const prevDay = idx >= 0 ? days[idx] : null;
    const prevStatus = prevDay ? prevDay.status : "Default Timetable";
    const prevWorking = prevDay ? prevDay.isWorking : false;
    const isWorking = newStatus === "Working Day" || newStatus === "Special Working Day";

    const updatedDay: CalendarDay = {
      semesterId,
      date,
      dayOfWeek: new Date(date).getDay(),
      status: newStatus,
      isWorking,
      isOverride: true,
      facultyReason: reason,
      updatedAt: new Date().toISOString(),
    };

    if (idx >= 0) {
      days[idx] = updatedDay;
    } else {
      days.push(updatedDay);
    }

    await this.saveCalendarDays(semesterId, days);

    // Save Audit
    const auditRecord: CalendarAuditRecord = {
      id: "aud-" + Math.random().toString(36).substring(2, 9),
      semesterId,
      date,
      previousStatus: prevStatus,
      newStatus,
      previousIsWorking: prevWorking,
      newIsWorking: isWorking,
      reason,
      facultyEmail,
      createdAt: new Date().toISOString(),
    };

    const savedAudits = this.getLocalAudits(semesterId);
    savedAudits.unshift(auditRecord);
    localStorage.setItem(`${LOCAL_AUDIT_PREFIX}${semesterId}`, JSON.stringify(savedAudits.slice(0, 50)));

    if (isSupabaseConfigured) {
      try {
        await supabase.from("semester_calendar_audit").insert({
          semester_id: semesterId,
          date,
          previous_status: prevStatus,
          new_status: newStatus,
          previous_is_working: prevWorking,
          new_is_working: isWorking,
          reason,
          faculty_email: facultyEmail,
        });
      } catch (e) {
        console.error("Supabase audit insert error:", e);
      }
    }

    return updatedDay;
  },

  getLocalAudits(semesterId: string): CalendarAuditRecord[] {
    const saved = localStorage.getItem(`${LOCAL_AUDIT_PREFIX}${semesterId}`);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }
    return [];
  },

  async getAuditHistory(semesterId: string): Promise<CalendarAuditRecord[]> {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from("semester_calendar_audit")
          .select("*")
          .eq("semester_id", semesterId)
          .order("created_at", { ascending: false })
          .limit(30);

        if (!error && data && data.length > 0) {
          return data.map((d: any) => ({
            id: d.id,
            semesterId: d.semester_id,
            date: d.date,
            previousStatus: d.previous_status,
            newStatus: d.new_status,
            previousIsWorking: d.previous_is_working,
            newIsWorking: d.new_is_working,
            reason: d.reason,
            facultyEmail: d.faculty_email,
            createdAt: d.created_at,
          }));
        }
      } catch (e) {
        console.warn("Supabase fetch audits error:", e);
      }
    }

    return this.getLocalAudits(semesterId);
  },
};
