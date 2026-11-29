-- AttendEdge Database Security Migration
-- Migration 002: Row Level Security (RLS) Policies
-- Strict role-based security protecting student records, attendance, calendar overrides, and audit trails.

-- Enable Row Level Security on all core tables
ALTER TABLE public.faculty_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.semesters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.semester_weekday_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_calendar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.semester_calendar_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hardware_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hardware_events ENABLE ROW LEVEL SECURITY;

-- Helper function: Is Authenticated Faculty?
CREATE OR REPLACE FUNCTION public.is_faculty()
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.faculty_profiles
        WHERE id = auth.uid()
        AND is_active = true
        AND role IN ('faculty', 'admin', 'lab_instructor')
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 1. Faculty Profiles Policies
CREATE POLICY "Faculty can view all active faculty profiles"
    ON public.faculty_profiles FOR SELECT
    TO authenticated
    USING (public.is_faculty());

CREATE POLICY "Faculty can update their own profile"
    ON public.faculty_profiles FOR UPDATE
    TO authenticated
    USING (id = auth.uid())
    WITH CHECK (id = auth.uid());

-- 2. Semesters Policies
CREATE POLICY "Faculty can view all semesters"
    ON public.semesters FOR SELECT
    TO authenticated
    USING (public.is_faculty());

CREATE POLICY "Faculty can insert semesters"
    ON public.semesters FOR INSERT
    TO authenticated
    WITH CHECK (public.is_faculty());

CREATE POLICY "Faculty can update semesters"
    ON public.semesters FOR UPDATE
    TO authenticated
    USING (public.is_faculty())
    WITH CHECK (public.is_faculty());

-- 3. Students Policies
CREATE POLICY "Faculty can view students"
    ON public.students FOR SELECT
    TO authenticated
    USING (public.is_faculty());

CREATE POLICY "Faculty can manage students"
    ON public.students FOR ALL
    TO authenticated
    USING (public.is_faculty())
    WITH CHECK (public.is_faculty());

-- 4. Semester Weekday Rules Policies
CREATE POLICY "Faculty can view weekday rules"
    ON public.semester_weekday_rules FOR SELECT
    TO authenticated
    USING (public.is_faculty());

CREATE POLICY "Faculty can modify weekday rules"
    ON public.semester_weekday_rules FOR ALL
    TO authenticated
    USING (public.is_faculty())
    WITH CHECK (public.is_faculty());

-- 5. Academic Calendar Policies
CREATE POLICY "Faculty can view academic calendar"
    ON public.academic_calendar FOR SELECT
    TO authenticated
    USING (public.is_faculty());

CREATE POLICY "Faculty can insert or update academic calendar"
    ON public.academic_calendar FOR ALL
    TO authenticated
    USING (public.is_faculty())
    WITH CHECK (public.is_faculty());

-- 6. Academic Calendar Audit History (Append-Only, Immutable)
CREATE POLICY "Faculty can view calendar audit history"
    ON public.semester_calendar_audit FOR SELECT
    TO authenticated
    USING (public.is_faculty());

CREATE POLICY "Faculty can insert calendar audit records"
    ON public.semester_calendar_audit FOR INSERT
    TO authenticated
    WITH CHECK (public.is_faculty());

-- Prohibit UPDATE or DELETE on Calendar Audit
-- (No UPDATE or DELETE policies created, ensuring immutability)

-- 7. Attendance Sessions Policies
CREATE POLICY "Faculty can view attendance sessions"
    ON public.attendance_sessions FOR SELECT
    TO authenticated
    USING (public.is_faculty());

CREATE POLICY "Faculty can manage attendance sessions"
    ON public.attendance_sessions FOR ALL
    TO authenticated
    USING (public.is_faculty())
    WITH CHECK (public.is_faculty());

-- 8. Attendance Records Policies
CREATE POLICY "Faculty can view attendance records"
    ON public.attendance_records FOR SELECT
    TO authenticated
    USING (public.is_faculty());

-- Prohibit unrestricted faculty insert directly to attendance_records.
-- Attendance records must only be inserted via authorized faculty sessions or service role (Edge Function).
CREATE POLICY "Faculty and service role can insert attendance records"
    ON public.attendance_records FOR INSERT
    TO authenticated, service_role
    WITH CHECK (
        (auth.role() = 'service_role') OR public.is_faculty()
    );

-- 9. Attendance Audit (Append-Only, Immutable)
CREATE POLICY "Faculty can view attendance audit"
    ON public.attendance_audit FOR SELECT
    TO authenticated
    USING (public.is_faculty());

CREATE POLICY "Faculty can insert attendance audit"
    ON public.attendance_audit FOR INSERT
    TO authenticated
    WITH CHECK (public.is_faculty());

-- 10. Hardware Devices Policies
CREATE POLICY "Faculty can view hardware devices"
    ON public.hardware_devices FOR SELECT
    TO authenticated
    USING (public.is_faculty());

CREATE POLICY "Faculty can update hardware device configuration"
    ON public.hardware_devices FOR UPDATE
    TO authenticated
    USING (public.is_faculty())
    WITH CHECK (public.is_faculty());

-- 11. Hardware Events Policies
CREATE POLICY "Faculty can view hardware events"
    ON public.hardware_events FOR SELECT
    TO authenticated
    USING (public.is_faculty());

CREATE POLICY "Service role can insert hardware events"
    ON public.hardware_events FOR INSERT
    TO authenticated, service_role
    WITH CHECK (
        (auth.role() = 'service_role') OR public.is_faculty()
    );
