import { Student } from "../types";
import { supabase, isSupabaseConfigured } from "./supabaseClient";

const DEFAULT_FIRST_NAMES = ["Anika", "Rohan", "Meera", "Kabir", "Isha", "Dev", "Tara", "Neel", "Zoya"];
const DEFAULT_LAST_NAMES = ["Verma", "Nair", "Iyer", "Menon", "Kulkarni", "Bose", "Rao"];

export function generateDefault63Students(): Student[] {
  const students: Student[] = [];
  for (let r = 1; r <= 63; r++) {
    const fn = DEFAULT_FIRST_NAMES[(r - 1) % 9];
    const ln = DEFAULT_LAST_NAMES[(r - 1) % 7];
    const roll = `25EV${String(r).padStart(3, "0")}`;
    const isGirl = [1, 3, 5, 7, 9, 10, 12, 14, 16, 18, 19, 21, 23, 25, 27, 28, 30, 32, 34, 36, 37, 39, 41, 43, 45, 46, 48, 50, 52, 54, 55, 57, 59, 61, 63].includes(r);
    const isHosteller = [4, 5, 7, 10, 13, 14, 17, 19, 21, 24, 25, 28, 30, 31, 34, 37, 40, 41, 44, 46, 48, 51, 52, 55, 57, 60, 62].includes(r);

    students.push({
      id: `stu-${String(r).padStart(2, "0")}`,
      rollNumber: roll,
      hardwareIndex: r - 1, // 0..62 (strictly persistent)
      name: `${fn} ${ln}`,
      email: `${fn.toLowerCase()}.${ln.toLowerCase()}.${String(r).padStart(2, "0")}@rmkcet.ac.in`,
      department: "Electronics Engineering",
      classSection: "Section A",
      semester: 4,
      academicYear: "2026-27",
      gender: isGirl ? "Girl" : "Boy",
      residence: isHosteller ? "Hosteller" : "Day Scholar",
      isActive: true,
    });
  }
  return students;
}

const LOCAL_STUDENTS_KEY = "attendedge_students_v2";

function mapDbStudent(d: any): Student {
  return {
    id: d.id,
    rollNumber: d.roll_number,
    hardwareIndex: d.hardware_index,
    name: d.full_name,
    email: d.email,
    department: d.department,
    classSection: d.class_section,
    semester: d.current_semester,
    academicYear: d.academic_year || "2026-27",
    gender: d.gender,
    residence: d.residence_type,
    isActive: d.is_active,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
  };
}

export const studentService = {
  async getStudents(): Promise<Student[]> {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from("students")
        .select("*")
        .order("hardware_index", { ascending: true });

      if (error) {
        throw new Error(`Failed to load students from Supabase: ${error.message}`);
      }

      return (data || []).map(mapDbStudent);
    }

    const saved = localStorage.getItem(LOCAL_STUDENTS_KEY);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }

    const initial = generateDefault63Students();
    localStorage.setItem(LOCAL_STUDENTS_KEY, JSON.stringify(initial));
    return initial;
  },

  async addStudent(student: Omit<Student, "id" | "hardwareIndex">): Promise<Student> {
    const list = await this.getStudents();
    // Validate uniqueness of rollNumber
    if (list.some((s) => s.rollNumber.toUpperCase() === student.rollNumber.toUpperCase())) {
      throw new Error(`Roll number ${student.rollNumber} already exists in the roster.`);
    }

    // Determine next available hardware index (0..62)
    const usedIndices = new Set(list.map((s) => s.hardwareIndex));
    let nextIndex = -1;
    for (let i = 0; i < 64; i++) {
      if (!usedIndices.has(i)) {
        nextIndex = i;
        break;
      }
    }

    if (nextIndex < 0) {
      throw new Error("FPGA 64-bit register capacity reached. Maximum 63 students allowed.");
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from("students")
        .insert({
          roll_number: student.rollNumber,
          hardware_index: nextIndex,
          full_name: student.name,
          email: student.email,
          department: student.department,
          class_section: student.classSection,
          current_semester: student.semester,
          gender: student.gender,
          residence_type: student.residence,
          is_active: true,
        })
        .select()
        .single();

      if (error) {
        throw new Error(`Failed to create student in Supabase: ${error.message}`);
      }
      if (!data) {
        throw new Error("Student creation returned no data from Supabase.");
      }

      return mapDbStudent(data);
    }

    const newStudent: Student = {
      ...student,
      id: "stu-" + Math.random().toString(36).substring(2, 9),
      hardwareIndex: nextIndex,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const updated = [...list, newStudent];
    localStorage.setItem(LOCAL_STUDENTS_KEY, JSON.stringify(updated));
    return newStudent;
  },

  async updateStudent(id: string, updates: Partial<Student>): Promise<Student> {
    if (isSupabaseConfigured) {
      const payload: Record<string, any> = {
        updated_at: new Date().toISOString(),
      };
      if (updates.name !== undefined) payload.full_name = updates.name;
      if (updates.email !== undefined) payload.email = updates.email;
      if (updates.department !== undefined) payload.department = updates.department;
      if (updates.classSection !== undefined) payload.class_section = updates.classSection;
      if (updates.semester !== undefined) payload.current_semester = updates.semester;
      if (updates.gender !== undefined) payload.gender = updates.gender;
      if (updates.residence !== undefined) payload.residence_type = updates.residence;
      if (updates.isActive !== undefined) payload.is_active = updates.isActive;

      const { data, error } = await supabase
        .from("students")
        .update(payload)
        .eq("id", id)
        .select()
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to update student in Supabase: ${error.message}`);
      }
      if (!data) {
        throw new Error(
          "Student update was denied or no matching record was found in Supabase. Ensure you are signed in as authorized faculty."
        );
      }

      return mapDbStudent(data);
    }

    const list = await this.getStudents();
    const idx = list.findIndex((s) => s.id === id || s.rollNumber === id);
    if (idx < 0) throw new Error("Student not found.");

    const updated = { ...list[idx], ...updates, updatedAt: new Date().toISOString() };
    list[idx] = updated;
    localStorage.setItem(LOCAL_STUDENTS_KEY, JSON.stringify(list));
    return updated;
  },

  async deleteStudent(id: string): Promise<boolean> {
    if (isSupabaseConfigured) {
      const { error } = await supabase.from("students").delete().eq("id", id);
      if (error) {
        throw new Error(`Failed to delete student in Supabase: ${error.message}`);
      }
      return true;
    }

    const list = await this.getStudents();
    const filtered = list.filter((s) => s.id !== id && s.rollNumber !== id);
    localStorage.setItem(LOCAL_STUDENTS_KEY, JSON.stringify(filtered));
    return true;
  },

  exportRosterCSV(students: Student[]): string {
    const header = ["Roll Number", "Full Name", "Email", "Department", "Class Section", "Semester", "Gender", "Residence", "FPGA Hardware Bit"];
    const rows = students.map((s) => [
      s.rollNumber,
      `"${s.name}"`,
      s.email,
      s.department,
      s.classSection,
      s.semester,
      s.gender,
      s.residence,
      s.hardwareIndex,
    ]);

    const csvContent = [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
    return csvContent;
  },

  parseAndValidateRosterCSV(csvText: string): { valid: Omit<Student, "id" | "hardwareIndex">[]; errors: string[] } {
    const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const valid: Omit<Student, "id" | "hardwareIndex">[] = [];
    const errors: string[] = [];

    if (lines.length < 2) {
      return { valid: [], errors: ["CSV file is empty or missing data rows."] };
    }

    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(",").map((p) => p.trim().replace(/^"|"$/g, ""));
      if (parts.length < 5) {
        errors.push(`Row ${i + 1}: Insufficient columns. Expected roll number, name, email, department, class.`);
        continue;
      }

      const roll = parts[0].toUpperCase();
      const name = parts[1];
      const email = parts[2];
      const dept = parts[3] || "Electronics Engineering";
      const cls = parts[4] || "Section A";
      const sem = parseInt(parts[5] || "4") || 4;
      const gender = (parts[6] === "Girl" ? "Girl" : "Boy") as "Boy" | "Girl";
      const res = (parts[7] === "Hosteller" ? "Hosteller" : "Day Scholar") as "Hosteller" | "Day Scholar";

      if (!/^25EV\d{3}$/i.test(roll)) {
        errors.push(`Row ${i + 1}: Invalid roll number format '${roll}'. Must match 25EV001..25EV063.`);
        continue;
      }

      valid.push({
        rollNumber: roll,
        name,
        email,
        department: dept,
        classSection: cls,
        semester: sem,
        academicYear: "2026-27",
        gender,
        residence: res,
        isActive: true,
      });
    }

    return { valid, errors };
  },
};
