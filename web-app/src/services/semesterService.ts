import { Semester, SemesterStatus } from "../types";
import { supabase, isSupabaseConfigured } from "./supabaseClient";

export const DEFAULT_SEMESTERS: Semester[] = [
  {
    id: "11111111-1111-1111-1111-111111111111",
    semesterNumber: 1,
    academicYear: "2025-26",
    department: "Electronics Engineering",
    classSection: "Section A",
    startDate: "2025-08-01",
    endDate: "2025-12-15",
    attendanceTarget: 75,
    openingTime: "08:00:00",
    closingTime: "08:35:00",
    status: "Completed",
    isCurrent: false,
  },
  {
    id: "22222222-2222-2222-2222-222222222222",
    semesterNumber: 2,
    academicYear: "2025-26",
    department: "Electronics Engineering",
    classSection: "Section A",
    startDate: "2026-01-05",
    endDate: "2026-05-20",
    attendanceTarget: 75,
    openingTime: "08:00:00",
    closingTime: "08:35:00",
    status: "Completed",
    isCurrent: false,
  },
  {
    id: "33333333-3333-3333-3333-333333333333",
    semesterNumber: 3,
    academicYear: "2026-27",
    department: "Electronics Engineering",
    classSection: "Section A",
    startDate: "2026-08-03",
    endDate: "2026-11-27",
    attendanceTarget: 75,
    openingTime: "08:00:00",
    closingTime: "08:35:00",
    status: "Completed",
    isCurrent: false,
  },
  {
    id: "44444444-4444-4444-4444-444444444444",
    semesterNumber: 4,
    academicYear: "2026-27",
    department: "Electronics Engineering",
    classSection: "Section A",
    startDate: "2026-11-29",
    endDate: "2027-04-30",
    attendanceTarget: 75,
    openingTime: "08:00:00",
    closingTime: "08:35:00",
    status: "Active",
    isCurrent: true,
  },
  {
    id: "55555555-5555-5555-5555-555555555555",
    semesterNumber: 5,
    academicYear: "2027-28",
    department: "Electronics Engineering",
    classSection: "Section A",
    startDate: "2027-08-02",
    endDate: "2027-12-15",
    attendanceTarget: 75,
    openingTime: "08:00:00",
    closingTime: "08:35:00",
    status: "Upcoming",
    isCurrent: false,
  },
  {
    id: "66666666-6666-6666-6666-666666666666",
    semesterNumber: 6,
    academicYear: "2027-28",
    department: "Electronics Engineering",
    classSection: "Section A",
    startDate: "2028-01-05",
    endDate: "2028-05-20",
    attendanceTarget: 75,
    openingTime: "08:00:00",
    closingTime: "08:35:00",
    status: "Upcoming",
    isCurrent: false,
  },
  {
    id: "77777777-7777-7777-7777-777777777777",
    semesterNumber: 7,
    academicYear: "2028-29",
    department: "Electronics Engineering",
    classSection: "Section A",
    startDate: "2028-08-01",
    endDate: "2028-12-15",
    attendanceTarget: 75,
    openingTime: "08:00:00",
    closingTime: "08:35:00",
    status: "Upcoming",
    isCurrent: false,
  },
  {
    id: "88888888-8888-8888-8888-888888888888",
    semesterNumber: 8,
    academicYear: "2028-29",
    department: "Electronics Engineering",
    classSection: "Section A",
    startDate: "2029-01-05",
    endDate: "2029-05-20",
    attendanceTarget: 75,
    openingTime: "08:00:00",
    closingTime: "08:35:00",
    status: "Upcoming",
    isCurrent: false,
  },
];

const LOCAL_KEY = "attendedge_semesters_v2";

export const semesterService = {
  async getSemesters(): Promise<Semester[]> {
    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from("semesters")
          .select("*")
          .order("semester_number", { ascending: true });

        if (!error && data && data.length > 0) {
          return data.map((d: any) => ({
            id: d.id,
            semesterNumber: d.semester_number,
            academicYear: d.academic_year,
            department: d.department,
            classSection: d.class_section,
            startDate: d.start_date,
            endDate: d.end_date,
            attendanceTarget: Number(d.attendance_target),
            openingTime: d.opening_time,
            closingTime: d.closing_time,
            status: d.status as SemesterStatus,
            isCurrent: d.is_current,
            createdAt: d.created_at,
            updatedAt: d.updated_at,
          }));
        }
      } catch (e) {
        console.warn("Supabase fetch semesters failed, fallback to local:", e);
      }
    }

    const saved = localStorage.getItem(LOCAL_KEY);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }
    return DEFAULT_SEMESTERS;
  },

  async getCurrentSemester(): Promise<Semester> {
    const sems = await this.getSemesters();
    return sems.find((s) => s.isCurrent) || sems.find((s) => s.semesterNumber === 4) || sems[3];
  },

  async getSemesterByNumber(semNumber: number): Promise<Semester | undefined> {
    const sems = await this.getSemesters();
    return sems.find((s) => s.semesterNumber === semNumber);
  },

  async saveSemester(semester: Semester): Promise<Semester> {
    const all = await this.getSemesters();
    const idx = all.findIndex((s) => s.semesterNumber === semester.semesterNumber);

    let updatedList = [...all];
    if (idx >= 0) {
      // If marking as current, clear others
      if (semester.isCurrent) {
        updatedList = updatedList.map((s) => ({ ...s, isCurrent: s.semesterNumber === semester.semesterNumber }));
      }
      updatedList[idx] = { ...semester, updatedAt: new Date().toISOString() };
    } else {
      updatedList.push(semester);
    }

    localStorage.setItem(LOCAL_KEY, JSON.stringify(updatedList));

    if (isSupabaseConfigured) {
      try {
        if (semester.isCurrent) {
          await supabase.from("semesters").update({ is_current: false }).neq("id", semester.id);
        }

        const { error } = await supabase.from("semesters").upsert(
          {
            id: semester.id,
            semester_number: semester.semesterNumber,
            academic_year: semester.academicYear,
            department: semester.department,
            class_section: semester.classSection,
            start_date: semester.startDate,
            end_date: semester.endDate,
            attendance_target: semester.attendanceTarget,
            opening_time: semester.openingTime,
            closing_time: semester.closingTime,
            status: semester.status,
            is_current: semester.isCurrent,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "semester_number,academic_year,department,class_section" }
        );
        if (error) console.error("Supabase upsert semester error:", error);
      } catch (e) {
        console.error("Supabase save semester exception:", e);
      }
    }

    return semester;
  },
};
