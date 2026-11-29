-- AttendEdge Database Schema Migration
-- Migration 001: Initial Schema
-- Supports Semesters 1-8, 63-Student Roster with Hardware Index 0..62,
-- Academic Working-Day Calendar, Attendance Sessions, Hardware Devices & Audit Logs.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Faculty Profiles
CREATE TABLE IF NOT EXISTS public.faculty_profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL UNIQUE,
    full_name VARCHAR(255) NOT NULL,
    department VARCHAR(120) NOT NULL DEFAULT 'Electronics Engineering',
    role VARCHAR(50) NOT NULL DEFAULT 'faculty' CHECK (role IN ('faculty', 'admin', 'lab_instructor')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Semesters (Supports Semester 1 through 8)
CREATE TABLE IF NOT EXISTS public.semesters (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    semester_number INT NOT NULL CHECK (semester_number BETWEEN 1 AND 8),
    academic_year VARCHAR(20) NOT NULL, -- e.g. '2026-27'
    department VARCHAR(120) NOT NULL DEFAULT 'Electronics Engineering',
    class_section VARCHAR(50) NOT NULL DEFAULT 'Section A',
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    attendance_target NUMERIC(5,2) NOT NULL DEFAULT 75.00 CHECK (attendance_target BETWEEN 1 AND 100),
    opening_time TIME NOT NULL DEFAULT '08:00:00',
    closing_time TIME NOT NULL DEFAULT '08:35:00',
    status VARCHAR(20) NOT NULL DEFAULT 'Upcoming' CHECK (status IN ('Upcoming', 'Active', 'Completed')),
    is_current BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_semester_dates CHECK (end_date >= start_date),
    CONSTRAINT uq_semester_term UNIQUE (semester_number, academic_year, department, class_section)
);

CREATE INDEX IF NOT EXISTS idx_semesters_status ON public.semesters(status);
CREATE INDEX IF NOT EXISTS idx_semesters_current ON public.semesters(is_current);

-- 3. Students (63-student initial roster mapped to FPGA indices 0..62)
CREATE TABLE IF NOT EXISTS public.students (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    roll_number VARCHAR(20) NOT NULL UNIQUE,
    hardware_index INT NOT NULL UNIQUE CHECK (hardware_index BETWEEN 0 AND 62),
    full_name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    department VARCHAR(120) NOT NULL DEFAULT 'Electronics Engineering',
    class_section VARCHAR(50) NOT NULL DEFAULT 'Section A',
    semester_id UUID REFERENCES public.semesters(id) ON DELETE SET NULL,
    current_semester INT NOT NULL DEFAULT 4 CHECK (current_semester BETWEEN 1 AND 8),
    gender VARCHAR(10) NOT NULL CHECK (gender IN ('Boy', 'Girl')),
    residence_type VARCHAR(20) NOT NULL CHECK (residence_type IN ('Hosteller', 'Day Scholar')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_students_roll ON public.students(roll_number);
CREATE INDEX IF NOT EXISTS idx_students_hw_idx ON public.students(hardware_index);
CREATE INDEX IF NOT EXISTS idx_students_sem ON public.students(current_semester);
CREATE INDEX IF NOT EXISTS idx_students_residence ON public.students(residence_type);
CREATE INDEX IF NOT EXISTS idx_students_gender ON public.students(gender);

-- 4. Semester Weekday Rules (Pattern for each day 0=Sun, 1=Mon, ..., 6=Sat)
CREATE TABLE IF NOT EXISTS public.semester_weekday_rules (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    semester_id UUID NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
    day_of_week INT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    is_working BOOLEAN NOT NULL DEFAULT true,
    label VARCHAR(50) NOT NULL DEFAULT 'Working Day',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_semester_weekday UNIQUE (semester_id, day_of_week)
);

-- 5. Academic Calendar (Every individual date in the semester)
CREATE TABLE IF NOT EXISTS public.academic_calendar (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    semester_id UUID NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    day_of_week INT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    status VARCHAR(30) NOT NULL CHECK (status IN ('Working Day', 'Non-Working Day', 'Holiday', 'Special Working Day')),
    is_working BOOLEAN NOT NULL DEFAULT true,
    is_override BOOLEAN NOT NULL DEFAULT false,
    holiday_name VARCHAR(150),
    faculty_reason TEXT,
    updated_by UUID REFERENCES public.faculty_profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_calendar_semester_date UNIQUE (semester_id, date)
);

CREATE INDEX IF NOT EXISTS idx_calendar_date ON public.academic_calendar(date);
CREATE INDEX IF NOT EXISTS idx_calendar_sem_date ON public.academic_calendar(semester_id, date);
CREATE INDEX IF NOT EXISTS idx_calendar_working ON public.academic_calendar(is_working);

-- 6. Academic Calendar Audit History (Immutable)
CREATE TABLE IF NOT EXISTS public.semester_calendar_audit (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    semester_id UUID NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    previous_status VARCHAR(30) NOT NULL,
    new_status VARCHAR(30) NOT NULL,
    previous_is_working BOOLEAN NOT NULL,
    new_is_working BOOLEAN NOT NULL,
    reason TEXT NOT NULL,
    faculty_id UUID REFERENCES public.faculty_profiles(id) ON DELETE SET NULL,
    faculty_email VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calendar_audit_sem ON public.semester_calendar_audit(semester_id);
CREATE INDEX IF NOT EXISTS idx_calendar_audit_date ON public.semester_calendar_audit(date);

-- 7. Attendance Sessions
CREATE TABLE IF NOT EXISTS public.attendance_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    semester_id UUID NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    session_status VARCHAR(20) NOT NULL DEFAULT 'Not Started' CHECK (session_status IN ('Not Started', 'Open', 'Closed')),
    opened_at TIMESTAMPTZ,
    closed_at TIMESTAMPTZ,
    opened_by UUID REFERENCES public.faculty_profiles(id) ON DELETE SET NULL,
    closed_by UUID REFERENCES public.faculty_profiles(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_attendance_session_date UNIQUE (semester_id, date)
);

CREATE INDEX IF NOT EXISTS idx_attendance_sessions_date ON public.attendance_sessions(date);

-- 8. Attendance Records (1 record per student per date)
CREATE TABLE IF NOT EXISTS public.attendance_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id UUID REFERENCES public.attendance_sessions(id) ON DELETE SET NULL,
    student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
    semester_id UUID NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    scan_time TIME NOT NULL,
    scan_timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),
    flip_flop_bit INT NOT NULL DEFAULT 1 CHECK (flip_flop_bit IN (0, 1)),
    hardware_source VARCHAR(50) NOT NULL DEFAULT 'esp32_cam' CHECK (hardware_source IN ('esp32_cam', 'fpga_uart', 'manual_authorized', 'web_fsm_sim')),
    capture_id INT NOT NULL DEFAULT 0,
    fsm_status_code INT NOT NULL DEFAULT 4 CHECK (fsm_status_code IN (0, 1, 2, 3, 4)),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_student_daily_attendance UNIQUE (student_id, date)
);

CREATE INDEX IF NOT EXISTS idx_records_date ON public.attendance_records(date);
CREATE INDEX IF NOT EXISTS idx_records_student_date ON public.attendance_records(student_id, date);
CREATE INDEX IF NOT EXISTS idx_records_sem_date ON public.attendance_records(semester_id, date);

-- 9. Attendance Audit Logs (Immutable)
CREATE TABLE IF NOT EXISTS public.attendance_audit (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    record_id UUID REFERENCES public.attendance_records(id) ON DELETE SET NULL,
    student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    action VARCHAR(50) NOT NULL,
    reason TEXT NOT NULL,
    performed_by UUID REFERENCES public.faculty_profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. Hardware Devices (ESP32-CAM and Basys 3 FPGA)
CREATE TABLE IF NOT EXISTS public.hardware_devices (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    device_id VARCHAR(100) NOT NULL UNIQUE,
    device_name VARCHAR(150) NOT NULL,
    device_type VARCHAR(50) NOT NULL CHECK (device_type IN ('ESP32-CAM', 'Basys3-FPGA')),
    api_key_hash VARCHAR(255) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'Never Connected' CHECK (status IN ('Connected', 'Disconnected', 'Never Connected', 'Error', 'Firmware Pending')),
    firmware_version VARCHAR(50) DEFAULT 'v1.0.0',
    protocol_version VARCHAR(50) DEFAULT 'UART-8N1-115200',
    last_heartbeat TIMESTAMPTZ,
    last_ip VARCHAR(50),
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 11. Hardware Event Logs
CREATE TABLE IF NOT EXISTS public.hardware_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    device_id VARCHAR(100) NOT NULL,
    event_type VARCHAR(50) NOT NULL,
    student_index INT,
    status_code INT,
    raw_payload JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hardware_events_dev ON public.hardware_events(device_id);
CREATE INDEX IF NOT EXISTS idx_hardware_events_created ON public.hardware_events(created_at DESC);
