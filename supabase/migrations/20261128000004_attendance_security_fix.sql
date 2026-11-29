-- AttendEdge Database Security & Transaction Fix Migration
-- Migration 004: Restrict Attendance Insertion & Atomic Ingestion RPC
-- Enforces zero-trust hardware ingestion:
-- 1. Revokes direct INSERT privilege on attendance_records and hardware_events from authenticated faculty/public.
-- 2. Restricts attendance_records and hardware_events INSERT RLS strictly to service_role.
-- 3. Implements atomic SECURITY DEFINER function record_attendance_atomic() with explicit search_path and execution privileges.

-- ============================================================================
-- 1. TABLE PRIVILEGES HARDENING
-- ============================================================================
-- Revoke direct INSERT/UPDATE/DELETE privileges from authenticated and anon roles on attendance tables
REVOKE INSERT, UPDATE, DELETE ON public.attendance_records FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.hardware_events FROM anon, authenticated;

-- Grant SELECT to authenticated so faculty can still view records and reports
GRANT SELECT ON public.attendance_records TO authenticated;
GRANT SELECT ON public.hardware_events TO authenticated;

-- Service role retains full access for backend processing
GRANT ALL ON public.attendance_records TO service_role;
GRANT ALL ON public.hardware_events TO service_role;

-- ============================================================================
-- 2. ROW LEVEL SECURITY (RLS) POLICIES REFINEMENT
-- ============================================================================
-- Drop existing insert policies that allowed faculty insertion
DROP POLICY IF EXISTS "Faculty and service role can insert attendance records" ON public.attendance_records;
DROP POLICY IF EXISTS "Service role and faculty can insert attendance records" ON public.attendance_records;
DROP POLICY IF EXISTS "Service role can insert hardware events" ON public.hardware_events;

-- Enforce strict service_role ONLY insert on attendance_records
-- Authenticated faculty attempting supabase.from('attendance_records').insert(...) will be blocked by RLS
DROP POLICY IF EXISTS "Strict service_role only insert on attendance_records" ON public.attendance_records;
CREATE POLICY "Strict service_role only insert on attendance_records"
    ON public.attendance_records FOR INSERT
    TO service_role
    WITH CHECK (auth.role() = 'service_role');

-- Enforce strict service_role ONLY insert on hardware_events
DROP POLICY IF EXISTS "Strict service_role only insert on hardware_events" ON public.hardware_events;
CREATE POLICY "Strict service_role only insert on hardware_events"
    ON public.hardware_events FOR INSERT
    TO service_role
    WITH CHECK (auth.role() = 'service_role');

-- ============================================================================
-- 3. ATOMIC ATTENDANCE & EVENT INGESTION RPC (TRANSACTIONAL)
-- ============================================================================
-- Performs attendance insertion and hardware event logging within a single atomic PostgreSQL transaction.
-- If duplicate attendance occurs or if either insert fails, the transaction rolls back both completely.
CREATE OR REPLACE FUNCTION public.record_attendance_atomic(
    p_device_id VARCHAR(100),
    p_student_id UUID,
    p_semester_id UUID,
    p_session_id UUID,
    p_date DATE,
    p_scan_time TIME,
    p_scan_timestamp TIMESTAMPTZ,
    p_flip_flop_bit INT,
    p_hardware_source VARCHAR(50),
    p_capture_id INT,
    p_fsm_status_code INT,
    p_student_index INT,
    p_raw_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_record_id UUID;
    v_event_id UUID;
    v_existing_id UUID;
    v_existing_time TIME;
BEGIN
    -- 1. Check for existing attendance record (idempotency check)
    SELECT id, scan_time INTO v_existing_id, v_existing_time
    FROM public.attendance_records
    WHERE student_id = p_student_id AND date = p_date;

    IF v_existing_id IS NOT NULL THEN
        -- Return duplicate response without inserting or logging error
        RETURN jsonb_build_object(
            'success', false,
            'status_code', 1, -- S_ALREADY
            'message', 'Student attendance already recorded for this date',
            'record_id', v_existing_id,
            'scan_time', v_existing_time
        );
    END IF;

    -- 2. Insert attendance record (unique constraint uq_student_daily_attendance protects concurrent race conditions)
    BEGIN
        INSERT INTO public.attendance_records (
            session_id,
            student_id,
            semester_id,
            date,
            scan_time,
            scan_timestamp,
            flip_flop_bit,
            hardware_source,
            capture_id,
            fsm_status_code
        ) VALUES (
            p_session_id,
            p_student_id,
            p_semester_id,
            p_date,
            p_scan_time,
            p_scan_timestamp,
            p_flip_flop_bit,
            p_hardware_source,
            p_capture_id,
            p_fsm_status_code
        ) RETURNING id INTO v_record_id;
    EXCEPTION WHEN unique_violation THEN
        -- Caught concurrent insert collision
        RETURN jsonb_build_object(
            'success', false,
            'status_code', 1, -- S_ALREADY
            'message', 'Concurrent attendance scan detected; already recorded.'
        );
    END;

    -- 3. Insert hardware event record within the same transaction
    INSERT INTO public.hardware_events (
        device_id,
        event_type,
        student_index,
        status_code,
        raw_payload
    ) VALUES (
        p_device_id,
        'ATTENDANCE_RECORDED',
        p_student_index,
        p_fsm_status_code,
        jsonb_set(COALESCE(p_raw_payload, '{}'::jsonb), '{recordId}', to_jsonb(v_record_id))
    ) RETURNING id INTO v_event_id;

    -- 4. Return successful atomic result
    RETURN jsonb_build_object(
        'success', true,
        'status_code', 4, -- S_RECORDED
        'record_id', v_record_id,
        'event_id', v_event_id,
        'message', 'Attendance and hardware event logged atomically'
    );
END;
$$;

-- Revoke execute on RPC from public, anon, and authenticated roles
REVOKE EXECUTE ON FUNCTION public.record_attendance_atomic FROM PUBLIC, anon, authenticated;

-- Grant execute exclusively to service_role (used by Edge Function)
GRANT EXECUTE ON FUNCTION public.record_attendance_atomic TO service_role;
