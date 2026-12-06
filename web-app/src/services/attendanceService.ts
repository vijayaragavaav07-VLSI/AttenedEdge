import { AttendanceRecord, AttendanceSession, Student } from "../types";
import { supabase, isSupabaseConfigured } from "./supabaseClient";

const LOCAL_RECORDS_KEY = "attendedge_records_v2";
const LOCAL_SESSIONS_KEY = "attendedge_sessions_v2";

export const attendanceService = {
  getTodayString(): string {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return formatter.format(new Date());
  },

  getCurrentTimeString(): string {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    const parts = formatter.formatToParts(new Date());
    const h = parts.find((p) => p.type === "hour")?.value || "08";
    const m = parts.find((p) => p.type === "minute")?.value || "15";
    const s = parts.find((p) => p.type === "second")?.value || "00";
    return `${h}:${m}:${s}`;
  },

  async getRecordsForDate(date: string): Promise<Record<string, AttendanceRecord>> {
    const localMap: Record<string, AttendanceRecord> = {};
    const saved = localStorage.getItem(`${LOCAL_RECORDS_KEY}_${date}`);
    if (saved) {
      try {
        Object.assign(localMap, JSON.parse(saved));
      } catch {}
    }

    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from("attendance_records")
          .select("*, students(roll_number, full_name)")
          .eq("date", date);

        if (!error && data) {
          const map: Record<string, AttendanceRecord> = { ...localMap };
          data.forEach((r: any) => {
            const roll = r.students?.roll_number || "";
            if (roll) {
              map[roll] = {
                id: r.id,
                sessionId: r.session_id,
                studentId: r.student_id,
                rollNumber: roll,
                studentName: r.students?.full_name,
                semesterId: r.semester_id,
                date: r.date,
                scanTime: r.scan_time,
                scanTimestamp: r.scan_timestamp,
                flipFlopBit: r.flip_flop_bit,
                hardwareSource: r.hardware_source,
                captureId: r.capture_id,
                fsmStatusCode: r.fsm_status_code,
              };
            }
          });
          return map;
        }
      } catch (e) {
        console.warn("Supabase fetch records error, fallback to local:", e);
      }
    }

    return localMap;
  },

  async getRecordsForDateRange(
    startDate: string,
    endDate: string
  ): Promise<Record<string, Record<string, AttendanceRecord>>> {
    const byDate: Record<string, Record<string, AttendanceRecord>> = {};

    const curr = new Date(`${startDate}T00:00:00`);
    const end = new Date(`${endDate}T00:00:00`);
    while (curr <= end) {
      const dStr = curr.toISOString().slice(0, 10);
      const saved = localStorage.getItem(`${LOCAL_RECORDS_KEY}_${dStr}`);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed && Object.keys(parsed).length > 0) {
            byDate[dStr] = parsed;
          }
        } catch {}
      }
      curr.setDate(curr.getDate() + 1);
    }

    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from("attendance_records")
          .select("*, students(roll_number, full_name)")
          .gte("date", startDate)
          .lte("date", endDate);

        if (!error && data) {
          data.forEach((r: any) => {
            const roll = r.students?.roll_number || "";
            if (!roll || !r.date) return;
            if (!byDate[r.date]) byDate[r.date] = {};
            byDate[r.date][roll] = {
              id: r.id,
              sessionId: r.session_id,
              studentId: r.student_id,
              rollNumber: roll,
              studentName: r.students?.full_name,
              semesterId: r.semester_id,
              date: r.date,
              scanTime: r.scan_time,
              scanTimestamp: r.scan_timestamp,
              flipFlopBit: r.flip_flop_bit,
              hardwareSource: r.hardware_source,
              captureId: r.capture_id,
              fsmStatusCode: r.fsm_status_code,
            };
          });
        }
      } catch (e) {
        console.warn("Supabase range fetch error:", e);
      }
    }

    return byDate;
  },

  async saveRecord(record: AttendanceRecord): Promise<boolean> {
    const existing = await this.getRecordsForDate(record.date);
    existing[record.rollNumber] = record;
    localStorage.setItem(`${LOCAL_RECORDS_KEY}_${record.date}`, JSON.stringify(existing));

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("attendedge-attendance-updated", { detail: { date: record.date } })
      );
    }

    if (isSupabaseConfigured) {
      try {
        await supabase.from("attendance_records").upsert(
          {
            session_id: record.sessionId,
            student_id: record.studentId,
            semester_id: record.semesterId,
            date: record.date,
            scan_time: record.scanTime,
            scan_timestamp: record.scanTimestamp,
            flip_flop_bit: 1,
            hardware_source: record.hardwareSource,
            capture_id: record.captureId,
            fsm_status_code: record.fsmStatusCode,
          },
          { onConflict: "student_id,date" }
        );
      } catch (e) {
        console.error("Supabase save record error:", e);
      }
    }

    return true;
  },

  async getSession(semesterId: string, date: string): Promise<AttendanceSession> {
    if (isSupabaseConfigured) {
      try {
        const { data } = await supabase
          .from("attendance_sessions")
          .select("*")
          .eq("semester_id", semesterId)
          .eq("date", date)
          .single();

        if (data) {
          return {
            id: data.id,
            semesterId: data.semester_id,
            date: data.date,
            sessionStatus: data.session_status,
            openedAt: data.opened_at,
            closedAt: data.closed_at,
            notes: data.notes,
          };
        }
      } catch {}
    }

    const saved = localStorage.getItem(`${LOCAL_SESSIONS_KEY}_${date}`);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }

    return {
      id: "ses-" + date,
      semesterId,
      date,
      sessionStatus: "Open",
      openedAt: new Date().toISOString(),
    };
  },

  async closeSession(semesterId: string, date: string): Promise<boolean> {
    const session: AttendanceSession = {
      id: "ses-" + date,
      semesterId,
      date,
      sessionStatus: "Closed",
      closedAt: new Date().toISOString(),
    };
    localStorage.setItem(`${LOCAL_SESSIONS_KEY}_${date}`, JSON.stringify(session));

    if (isSupabaseConfigured) {
      try {
        await supabase
          .from("attendance_sessions")
          .upsert({
            semester_id: semesterId,
            date,
            session_status: "Closed",
            closed_at: new Date().toISOString(),
          }, { onConflict: "semester_id,date" });
      } catch (e) {
        console.error("Supabase close session error:", e);
      }
    }

    return true;
  },

  async openSession(semesterId: string, date: string): Promise<boolean> {
    const session: AttendanceSession = {
      id: "ses-" + date,
      semesterId,
      date,
      sessionStatus: "Open",
      openedAt: new Date().toISOString(),
    };
    localStorage.setItem(`${LOCAL_SESSIONS_KEY}_${date}`, JSON.stringify(session));

    if (isSupabaseConfigured) {
      try {
        await supabase
          .from("attendance_sessions")
          .upsert({
            semester_id: semesterId,
            date,
            session_status: "Open",
            opened_at: new Date().toISOString(),
          }, { onConflict: "semester_id,date" });
      } catch (e) {
        console.error("Supabase open session error:", e);
      }
    }

    return true;
  },

  async resetDay(date: string): Promise<number> {
    const records = await this.getRecordsForDate(date);
    const count = Object.keys(records).length;
    localStorage.removeItem(`${LOCAL_RECORDS_KEY}_${date}`);

    if (isSupabaseConfigured) {
      try {
        await supabase.from("attendance_records").delete().eq("date", date);
      } catch (e) {
        console.error("Supabase reset day error:", e);
      }
    }

    return count;
  },

  // Calculate detailed demographic breakdown
  calculateDemographics(students: Student[], records: Record<string, AttendanceRecord>) {
    let boys = 0, girls = 0;
    let hostellers = 0, dayScholars = 0;
    let boysHosteller = 0, boysDayScholar = 0;
    let girlsHosteller = 0, girlsDayScholar = 0;
    let presentCount = 0;

    students.forEach((s) => {
      const isPresent = Boolean(records[s.rollNumber]);
      if (isPresent) presentCount++;

      if (s.gender === "Boy") {
        boys++;
        if (s.residence === "Hosteller") boysHosteller++;
        else boysDayScholar++;
      } else {
        girls++;
        if (s.residence === "Hosteller") girlsHosteller++;
        else girlsDayScholar++;
      }

      if (s.residence === "Hosteller") hostellers++;
      else dayScholars++;
    });

    const total = students.length;
    const absentCount = total - presentCount;
    const pct = total > 0 ? (presentCount / total) * 100 : 0;

    return {
      total,
      presentCount,
      absentCount,
      pct,
      boys,
      girls,
      hostellers,
      dayScholars,
      boysHosteller,
      boysDayScholar,
      girlsHosteller,
      girlsDayScholar,
    };
  },
};
