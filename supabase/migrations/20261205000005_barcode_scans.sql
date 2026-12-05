
-- AttendEdge Barcode Scanning & Image Storage Migration
-- Migration 005: Private Storage Bucket, barcode_scans Table, and Strict RLS
-- Preserves all existing tables, migrations (001-004), and record_attendance_atomic() workflow.
-- Target runtime: PostgreSQL 15 (Supabase)

-- ============================================================================
-- 1. PRIVATE SUPABASE STORAGE BUCKET: attendance-barcode-images
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'attendance-barcode-images',
    'attendance-barcode-images',
    false,
    6291456,
    ARRAY['image/bmp', 'image/png', 'image/jpeg']
)
ON CONFLICT (id) DO NOTHING;

-- Validate bucket configuration
DO $$
DECLARE
    v_bucket RECORD;
BEGIN
    SELECT id, public, file_size_limit, allowed_mime_types
    INTO v_bucket
    FROM storage.buckets
    WHERE id = 'attendance-barcode-images';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Storage bucket attendance-barcode-images does not exist after insert.';
    END IF;

    IF v_bucket.public IS DISTINCT FROM false THEN
        RAISE EXCEPTION 'Security violation: bucket attendance-barcode-images must have public = false.';
    END IF;

    IF v_bucket.file_size_limit IS DISTINCT FROM 6291456 THEN
        RAISE EXCEPTION 'Bucket attendance-barcode-images file_size_limit (%) must be exactly 6291456 bytes.', v_bucket.file_size_limit;
    END IF;

    IF v_bucket.allowed_mime_types IS NULL
       OR NOT (v_bucket.allowed_mime_types @> ARRAY['image/bmp', 'image/png', 'image/jpeg']::text[])
       OR NOT (v_bucket.allowed_mime_types <@ ARRAY['image/bmp', 'image/png', 'image/jpeg']::text[])
    THEN
        RAISE EXCEPTION 'Bucket attendance-barcode-images allowed_mime_types (%) must be exactly image/bmp, image/png, image/jpeg.', v_bucket.allowed_mime_types;
    END IF;
END $$;

-- Storage RLS Policies
DROP POLICY IF EXISTS "Faculty can view barcode images" ON storage.objects;
CREATE POLICY "Faculty can view barcode images"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'attendance-barcode-images'
        AND public.is_faculty()
    );

DROP POLICY IF EXISTS "Service role can manage barcode images" ON storage.objects;
CREATE POLICY "Service role can manage barcode images"
    ON storage.objects FOR ALL
    TO service_role
    USING (bucket_id = 'attendance-barcode-images')
    WITH CHECK (bucket_id = 'attendance-barcode-images');

-- Verify faculty policy
DO $$
DECLARE
    v_fac RECORD;
BEGIN
    SELECT policyname, permissive, roles, cmd, qual, with_check
    INTO v_fac
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Faculty can view barcode images';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Required policy "Faculty can view barcode images" is missing.';
    END IF;

    IF v_fac.cmd IS DISTINCT FROM 'SELECT'
       OR v_fac.permissive IS DISTINCT FROM 'PERMISSIVE'
       OR v_fac.roles IS DISTINCT FROM ARRAY['authenticated']::name[]
       OR v_fac.with_check IS NOT NULL
       OR regexp_replace(btrim(COALESCE(v_fac.qual, '')), '\s+', ' ', 'g') NOT IN (
           '(((bucket_id)::text = ''attendance-barcode-images''::text) AND is_faculty())',
           '(((bucket_id)::text = ''attendance-barcode-images''::text) AND public.is_faculty())',
           '((bucket_id = ''attendance-barcode-images''::text) AND is_faculty())',
           '((bucket_id = ''attendance-barcode-images''::text) AND public.is_faculty())',
           '(bucket_id = ''attendance-barcode-images'' AND is_faculty())',
           '(bucket_id = ''attendance-barcode-images'' AND public.is_faculty())'
       )
    THEN
        RAISE EXCEPTION 'Security violation: faculty storage policy differs from its intended definition.';
    END IF;
END $$;

-- Verify service_role policy
DO $$
DECLARE
    v_srv RECORD;
    v_qual TEXT;
    v_wchk TEXT;
BEGIN
    SELECT policyname, permissive, roles, cmd, qual, with_check
    INTO v_srv
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Service role can manage barcode images';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Required service_role storage policy is missing.';
    END IF;

    v_qual := regexp_replace(btrim(COALESCE(v_srv.qual, '')), '\s+', ' ', 'g');
    v_wchk := regexp_replace(btrim(COALESCE(v_srv.with_check, '')), '\s+', ' ', 'g');

    IF v_srv.cmd IS DISTINCT FROM 'ALL'
       OR v_srv.permissive IS DISTINCT FROM 'PERMISSIVE'
       OR v_srv.roles IS DISTINCT FROM ARRAY['service_role']::name[]
       OR v_qual NOT IN (
           '((bucket_id)::text = ''attendance-barcode-images''::text)',
           '(bucket_id = ''attendance-barcode-images''::text)',
           '(bucket_id = ''attendance-barcode-images'')'
       )
       OR v_wchk NOT IN (
           '((bucket_id)::text = ''attendance-barcode-images''::text)',
           '(bucket_id = ''attendance-barcode-images''::text)',
           '(bucket_id = ''attendance-barcode-images'')'
       )
    THEN
        RAISE EXCEPTION 'Security violation: service_role storage policy differs from its intended definition.';
    END IF;
END $$;

-- Strict allowlist: reject unexpected permissive policies affecting
-- PUBLIC, anon, authenticated, or roles inherited by them.
DO $$
DECLARE
    v_unexpected RECORD;
BEGIN
    FOR v_unexpected IN
        WITH RECURSIVE applicable_roles AS (
            SELECT oid, rolname
            FROM pg_roles
            WHERE rolname IN ('anon', 'authenticated')

            UNION

            SELECT r.oid, r.rolname
            FROM pg_roles r
            JOIN pg_auth_members m ON m.roleid = r.oid
            JOIN applicable_roles ar ON m.member = ar.oid
        )
        SELECT p.policyname, p.roles, p.cmd
        FROM pg_policies p
        WHERE p.schemaname = 'storage'
          AND p.tablename = 'objects'
          AND p.permissive = 'PERMISSIVE'
          AND NOT (
              p.policyname = 'Faculty can view barcode images'
              AND p.cmd = 'SELECT'
              AND p.roles = ARRAY['authenticated']::name[]
          )
          AND (
              'public' = ANY(p.roles)
              OR EXISTS (
                  SELECT 1
                  FROM applicable_roles ar
                  WHERE ar.rolname = ANY(p.roles)
              )
          )
    LOOP
        RAISE EXCEPTION 'Unexpected permissive storage policy "%" (cmd: %, roles: %).',
            v_unexpected.policyname, v_unexpected.cmd, v_unexpected.roles;
    END LOOP;
END $$;

-- ============================================================================
-- 2. BARCODE SCANS METADATA TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.barcode_scans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scan_id VARCHAR(120) NOT NULL UNIQUE,
    payload_hash VARCHAR(64) NOT NULL,
    student_id UUID REFERENCES public.students(id) ON DELETE SET NULL,
    roll_number VARCHAR(20),
    student_name VARCHAR(255),
    image_path TEXT NOT NULL,
    scan_timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),

    scan_date DATE GENERATED ALWAYS AS (
        (scan_timestamp AT TIME ZONE 'Asia/Kolkata')::date
    ) STORED,

    scan_time TIME(0) GENERATED ALWAYS AS (
        (scan_timestamp AT TIME ZONE 'Asia/Kolkata')::time(0)
    ) STORED,

    barcode_format VARCHAR(30) NOT NULL DEFAULT 'Code 128',

    decoding_status VARCHAR(40) NOT NULL CHECK (
        decoding_status IN (
            'Waiting for camera',
            'Image received',
            'Barcode detected',
            'Student verified',
            'Invalid barcode',
            'Duplicate scan',
            'Processing failed'
        )
    ),

    device_id VARCHAR(100) NOT NULL,
    processing_status VARCHAR(60) NOT NULL,

    approval_status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (
        approval_status IN ('Pending', 'Approved', 'Rejected')
    ),

    approved_by UUID REFERENCES public.faculty_profiles(id) ON DELETE SET NULL,
    approved_by_email VARCHAR(255),
    approved_at TIMESTAMPTZ,
    approval_note TEXT,

    attendance_record_id UUID REFERENCES public.attendance_records(id) ON DELETE SET NULL,

    error_message TEXT,
    raw_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_approved_has_attendance CHECK (
        approval_status <> 'Approved' OR attendance_record_id IS NOT NULL
    )
);

CREATE INDEX IF NOT EXISTS idx_barcode_scans_timestamp
    ON public.barcode_scans(scan_timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_barcode_scans_date
    ON public.barcode_scans(scan_date DESC);

CREATE INDEX IF NOT EXISTS idx_barcode_scans_student
    ON public.barcode_scans(student_id);

CREATE INDEX IF NOT EXISTS idx_barcode_scans_roll
    ON public.barcode_scans(roll_number);

CREATE INDEX IF NOT EXISTS idx_barcode_scans_device
    ON public.barcode_scans(device_id);

-- ============================================================================
-- 3. ROW LEVEL SECURITY & PRIVILEGE HARDENING
-- ============================================================================
ALTER TABLE public.barcode_scans ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.barcode_scans FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.barcode_scans TO authenticated;
GRANT ALL ON public.barcode_scans TO service_role;

DROP POLICY IF EXISTS "Faculty can view barcode scans" ON public.barcode_scans;
CREATE POLICY "Faculty can view barcode scans"
    ON public.barcode_scans FOR SELECT
    TO authenticated
    USING (public.is_faculty());

DROP POLICY IF EXISTS "Strict service_role only write on barcode_scans" ON public.barcode_scans;
CREATE POLICY "Strict service_role only write on barcode_scans"
    ON public.barcode_scans FOR ALL
    TO service_role
    USING (auth.role() = 'service_role')
    WITH CHECK (auth.role() = 'service_role');

-- Verify barcode_scans schema and policies
DO $$
DECLARE
    v_tbl OID;
    v_bad_col RECORD;
    v_date_gen TEXT;
    v_time_gen TEXT;
    v_rls_enabled BOOLEAN;
    v_unexpected RECORD;
BEGIN
    SELECT c.oid, c.relrowsecurity
    INTO v_tbl, v_rls_enabled
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'barcode_scans';

    IF v_tbl IS NULL THEN
        RAISE EXCEPTION 'Table public.barcode_scans does not exist.';
    END IF;

    -- Verify columns, types, and NOT NULL requirements
    FOR v_bad_col IN
        WITH expected(col_name, exp_type, exp_notnull) AS (
            VALUES
                ('id', 'uuid', true),
                ('scan_id', 'character varying(120)', true),
                ('payload_hash', 'character varying(64)', true),
                ('student_id', 'uuid', false),
                ('roll_number', 'character varying(20)', false),
                ('student_name', 'character varying(255)', false),
                ('image_path', 'text', true),
                ('scan_timestamp', 'timestamp with time zone', true),
                ('scan_date', 'date', false),
                ('scan_time', 'time(0) without time zone', false),
                ('barcode_format', 'character varying(30)', true),
                ('decoding_status', 'character varying(40)', true),
                ('device_id', 'character varying(100)', true),
                ('processing_status', 'character varying(60)', true),
                ('approval_status', 'character varying(20)', true),
                ('approved_by', 'uuid', false),
                ('approved_by_email', 'character varying(255)', false),
                ('approved_at', 'timestamp with time zone', false),
                ('approval_note', 'text', false),
                ('attendance_record_id', 'uuid', false),
                ('error_message', 'text', false),
                ('raw_metadata', 'jsonb', true),
                ('created_at', 'timestamp with time zone', true)
        )
        SELECT
            e.col_name,
            e.exp_type,
            e.exp_notnull,
            format_type(a.atttypid, a.atttypmod) AS actual_type,
            a.attnotnull AS actual_notnull
        FROM expected e
        LEFT JOIN pg_attribute a
          ON a.attrelid = v_tbl
         AND a.attname = e.col_name
         AND a.attnum > 0
         AND NOT a.attisdropped
        WHERE a.attname IS NULL
           OR format_type(a.atttypid, a.atttypmod) IS DISTINCT FROM e.exp_type
           OR (e.exp_notnull AND NOT a.attnotnull)
    LOOP
        RAISE EXCEPTION 'Incompatible barcode_scans column "%" (expected %, notnull=%; got %, notnull=%).',
            v_bad_col.col_name,
            v_bad_col.exp_type,
            v_bad_col.exp_notnull,
            v_bad_col.actual_type,
            v_bad_col.actual_notnull;
    END LOOP;

    -- Verify generated IST date expression
    SELECT pg_get_expr(d.adbin, d.adrelid)
    INTO v_date_gen
    FROM pg_attribute a
    JOIN pg_attrdef d
      ON d.adrelid = a.attrelid
     AND d.adnum = a.attnum
    WHERE a.attrelid = v_tbl
      AND a.attname = 'scan_date'
      AND a.attgenerated = 's';

    IF v_date_gen IS NULL OR v_date_gen NOT IN (
        '((scan_timestamp AT TIME ZONE ''Asia/Kolkata''::text))::date',
        '((scan_timestamp AT TIME ZONE ''Asia/Kolkata''))::date',
        '(timezone(''Asia/Kolkata''::text, scan_timestamp))::date'
    ) THEN
        RAISE EXCEPTION 'Incompatible scan_date generated expression: %', v_date_gen;
    END IF;

    -- Verify generated IST time expression
    SELECT pg_get_expr(d.adbin, d.adrelid)
    INTO v_time_gen
    FROM pg_attribute a
    JOIN pg_attrdef d
      ON d.adrelid = a.attrelid
     AND d.adnum = a.attnum
    WHERE a.attrelid = v_tbl
      AND a.attname = 'scan_time'
      AND a.attgenerated = 's';

    IF v_time_gen IS NULL OR v_time_gen NOT IN (
        '((scan_timestamp AT TIME ZONE ''Asia/Kolkata''::text))::time(0) without time zone',
        '((scan_timestamp AT TIME ZONE ''Asia/Kolkata''))::time(0) without time zone',
        '(timezone(''Asia/Kolkata''::text, scan_timestamp))::time(0) without time zone',
        '((timezone(''Asia/Kolkata''::text, scan_timestamp))::time(0) without time zone)'
    ) THEN
        RAISE EXCEPTION 'Incompatible scan_time generated expression: %', v_time_gen;
    END IF;

    -- Verify primary key
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        JOIN pg_attribute a
          ON a.attrelid = con.conrelid
         AND a.attnum = ANY(con.conkey)
        WHERE con.conrelid = v_tbl
          AND con.contype = 'p'
          AND array_length(con.conkey, 1) = 1
          AND a.attname = 'id'
    ) THEN
        RAISE EXCEPTION 'Missing PRIMARY KEY on barcode_scans(id).';
    END IF;

    -- Verify unique scan_id
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        JOIN pg_attribute a
          ON a.attrelid = con.conrelid
         AND a.attnum = ANY(con.conkey)
        WHERE con.conrelid = v_tbl
          AND con.contype = 'u'
          AND array_length(con.conkey, 1) = 1
          AND a.attname = 'scan_id'
    ) THEN
        RAISE EXCEPTION 'Missing UNIQUE constraint on barcode_scans(scan_id).';
    END IF;

    -- Verify student foreign key
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        JOIN pg_attribute a_src
          ON a_src.attrelid = con.conrelid
         AND a_src.attnum = con.conkey[1]
        JOIN pg_attribute a_ref
          ON a_ref.attrelid = con.confrelid
         AND a_ref.attnum = con.confkey[1]
        WHERE con.conrelid = v_tbl
          AND con.contype = 'f'
          AND con.convalidated = true
          AND array_length(con.conkey, 1) = 1
          AND array_length(con.confkey, 1) = 1
          AND a_src.attname = 'student_id'
          AND con.confrelid = 'public.students'::regclass
          AND a_ref.attname = 'id'
    ) THEN
        RAISE EXCEPTION 'Missing or unvalidated student foreign key.';
    END IF;

    -- Verify faculty foreign key
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        JOIN pg_attribute a_src
          ON a_src.attrelid = con.conrelid
         AND a_src.attnum = con.conkey[1]
        JOIN pg_attribute a_ref
          ON a_ref.attrelid = con.confrelid
         AND a_ref.attnum = con.confkey[1]
        WHERE con.conrelid = v_tbl
          AND con.contype = 'f'
          AND con.convalidated = true
          AND array_length(con.conkey, 1) = 1
          AND array_length(con.confkey, 1) = 1
          AND a_src.attname = 'approved_by'
          AND con.confrelid = 'public.faculty_profiles'::regclass
          AND a_ref.attname = 'id'
    ) THEN
        RAISE EXCEPTION 'Missing or unvalidated faculty foreign key.';
    END IF;

    -- Verify attendance record foreign key
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        JOIN pg_attribute a_src
          ON a_src.attrelid = con.conrelid
         AND a_src.attnum = con.conkey[1]
        JOIN pg_attribute a_ref
          ON a_ref.attrelid = con.confrelid
         AND a_ref.attnum = con.confkey[1]
        WHERE con.conrelid = v_tbl
          AND con.contype = 'f'
          AND con.convalidated = true
          AND array_length(con.conkey, 1) = 1
          AND array_length(con.confkey, 1) = 1
          AND a_src.attname = 'attendance_record_id'
          AND con.confrelid = 'public.attendance_records'::regclass
          AND a_ref.attname = 'id'
    ) THEN
        RAISE EXCEPTION 'Missing or unvalidated attendance record foreign key.';
    END IF;

    -- Verify approved attendance check constraint
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        WHERE con.conrelid = v_tbl
          AND con.contype = 'c'
          AND con.conname = 'chk_approved_has_attendance'
          AND con.convalidated = true
          AND regexp_replace(btrim(pg_get_constraintdef(con.oid)), '\s+', ' ', 'g') IN (
              'CHECK ((((approval_status)::text <> ''Approved''::text) OR (attendance_record_id IS NOT NULL)))',
              'CHECK (((approval_status)::text <> ''Approved''::text) OR (attendance_record_id IS NOT NULL))',
              'CHECK ((approval_status <> ''Approved''::text) OR (attendance_record_id IS NOT NULL))',
              'CHECK ((approval_status <> ''Approved'') OR (attendance_record_id IS NOT NULL))'
          )
    ) THEN
        RAISE EXCEPTION 'Missing or incompatible chk_approved_has_attendance constraint.';
    END IF;

    -- Verify decoding_status check
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        WHERE con.conrelid = v_tbl
          AND con.contype = 'c'
          AND con.convalidated = true
          AND regexp_replace(btrim(pg_get_constraintdef(con.oid)), '\s+', ' ', 'g') IN (
              'CHECK (((decoding_status)::text = ANY ((ARRAY[''Waiting for camera''::character varying, ''Image received''::character varying, ''Barcode detected''::character varying, ''Student verified''::character varying, ''Invalid barcode''::character varying, ''Duplicate scan''::character varying, ''Processing failed''::character varying])::text[])))',
              'CHECK (((decoding_status)::text = ANY (ARRAY[(''Waiting for camera''::character varying)::text, (''Image received''::character varying)::text, (''Barcode detected''::character varying)::text, (''Student verified''::character varying)::text, (''Invalid barcode''::character varying)::text, (''Duplicate scan''::character varying)::text, (''Processing failed''::character varying)::text])))'
          )
    ) THEN
        RAISE EXCEPTION 'Missing or incompatible decoding_status check constraint.';
    END IF;

    -- Verify approval_status check
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        WHERE con.conrelid = v_tbl
          AND con.contype = 'c'
          AND con.convalidated = true
          AND regexp_replace(btrim(pg_get_constraintdef(con.oid)), '\s+', ' ', 'g') IN (
              'CHECK (((approval_status)::text = ANY ((ARRAY[''Pending''::character varying, ''Approved''::character varying, ''Rejected''::character varying])::text[])))',
              'CHECK (((approval_status)::text = ANY (ARRAY[(''Pending''::character varying)::text, (''Approved''::character varying)::text, (''Rejected''::character varying)::text])))'
          )
    ) THEN
        RAISE EXCEPTION 'Missing or incompatible approval_status check constraint.';
    END IF;

    -- Verify RLS
    IF v_rls_enabled IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'RLS is not enabled on public.barcode_scans.';
    END IF;

    -- Verify faculty SELECT policy
    IF NOT EXISTS (
        SELECT 1
        FROM pg_policies p
        WHERE p.schemaname = 'public'
          AND p.tablename = 'barcode_scans'
          AND p.policyname = 'Faculty can view barcode scans'
          AND p.permissive = 'PERMISSIVE'
          AND p.cmd = 'SELECT'
          AND p.roles = ARRAY['authenticated']::name[]
          AND p.with_check IS NULL
          AND regexp_replace(btrim(COALESCE(p.qual, '')), '\s+', ' ', 'g') IN (
              'is_faculty()',
              'public.is_faculty()'
          )
    ) THEN
        RAISE EXCEPTION 'Faculty barcode scan SELECT policy is missing or incompatible.';
    END IF;

    -- Verify service_role ALL policy
    IF NOT EXISTS (
        SELECT 1
        FROM pg_policies p
        WHERE p.schemaname = 'public'
          AND p.tablename = 'barcode_scans'
          AND p.policyname = 'Strict service_role only write on barcode_scans'
          AND p.permissive = 'PERMISSIVE'
          AND p.cmd = 'ALL'
          AND p.roles = ARRAY['service_role']::name[]
          AND regexp_replace(btrim(COALESCE(p.qual, '')), '\s+', ' ', 'g') IN (
              '(auth.role() = ''service_role''::text)',
              '(auth.role() = ''service_role'')'
          )
          AND regexp_replace(btrim(COALESCE(p.with_check, '')), '\s+', ' ', 'g') IN (
              '(auth.role() = ''service_role''::text)',
              '(auth.role() = ''service_role'')'
          )
    ) THEN
        RAISE EXCEPTION 'Service role barcode scan policy is missing or incompatible.';
    END IF;

    -- Reject every unexpected permissive policy
    FOR v_unexpected IN
        SELECT policyname, cmd, roles
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'barcode_scans'
          AND permissive = 'PERMISSIVE'
          AND policyname NOT IN (
              'Faculty can view barcode scans',
              'Strict service_role only write on barcode_scans'
          )
    LOOP
        RAISE EXCEPTION 'Unexpected permissive barcode_scans policy "%" (cmd: %, roles: %).',
            v_unexpected.policyname,
            v_unexpected.cmd,
            v_unexpected.roles;
    END LOOP;
END $$;

-- ============================================================================
-- 4. ATOMIC FACULTY APPROVAL RPC
-- ============================================================================

-- Verify the required UNIQUE constraint for safe concurrent session creation.
-- This is a verification check; it does not silently create or modify constraints.
DO $$
DECLARE
    v_semester_attnum SMALLINT;
    v_date_attnum SMALLINT;
BEGIN
    SELECT attnum
    INTO v_semester_attnum
    FROM pg_attribute
    WHERE attrelid = 'public.attendance_sessions'::regclass
      AND attname = 'semester_id'
      AND attnum > 0
      AND NOT attisdropped;

    SELECT attnum
    INTO v_date_attnum
    FROM pg_attribute
    WHERE attrelid = 'public.attendance_sessions'::regclass
      AND attname = 'date'
      AND attnum > 0
      AND NOT attisdropped;

    IF v_semester_attnum IS NULL OR v_date_attnum IS NULL THEN
        RAISE EXCEPTION 'attendance_sessions must contain semester_id and date columns.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        WHERE con.conrelid = 'public.attendance_sessions'::regclass
          AND con.contype = 'u'
          AND con.convalidated = true
          AND con.conkey = ARRAY[
              v_semester_attnum,
              v_date_attnum
          ]::SMALLINT[]
    ) THEN
        RAISE EXCEPTION
            'Missing validated UNIQUE constraint on attendance_sessions(semester_id, date).';
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.approve_barcode_scan_atomic(
    p_scan_id VARCHAR(120),
    p_action VARCHAR(20),
    p_faculty_id UUID,
    p_faculty_email VARCHAR(255),
    p_note TEXT,
    p_semester_id UUID,
    p_session_id UUID,
    p_date DATE,
    p_scan_time TIME,
    p_scan_timestamp TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_scan RECORD;
    v_student RECORD;
    v_semester RECORD;
    v_session RECORD;
    v_is_working BOOLEAN;
    v_rpc JSONB;
    v_status_code INT;
    v_record_id_text TEXT;
    v_record_id UUID;
BEGIN
    IF p_action IS NULL OR p_action NOT IN ('approve', 'reject') THEN
        RETURN jsonb_build_object(
            'success', false,
            'http_status', 400,
            'message', 'Invalid action.'
        );
    END IF;

    IF p_faculty_id IS NULL
       OR p_faculty_email IS NULL
       OR btrim(p_faculty_email) = '' THEN
        RETURN jsonb_build_object(
            'success', false,
            'http_status', 400,
            'message', 'Missing faculty identity.'
        );
    END IF;

    -- Lock barcode scan row against concurrent approval/rejection.
    SELECT *
    INTO v_scan
    FROM public.barcode_scans
    WHERE scan_id = p_scan_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'http_status', 404,
            'message', 'Barcode scan record not found.'
        );
    END IF;

    IF v_scan.approval_status <> 'Pending'
       OR v_scan.attendance_record_id IS NOT NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'http_status', 409,
            'approval_status', v_scan.approval_status,
            'message', format(
                'Scan already finalized (approvalStatus=%s).',
                v_scan.approval_status
            )
        );
    END IF;

    -- Rejection does not require approval-only date/time parameters.
    IF p_action = 'reject' THEN
        UPDATE public.barcode_scans
        SET approval_status = 'Rejected',
            approved_by = p_faculty_id,
            approved_by_email = p_faculty_email,
            approved_at = now(),
            approval_note = COALESCE(
                NULLIF(p_note, ''),
                'Rejected by faculty'
            ),
            processing_status = 'Rejected by faculty'
        WHERE id = v_scan.id;

        RETURN jsonb_build_object(
            'success', true,
            'http_status', 200,
            'approval_status', 'Rejected',
            'attendance_recorded', false
        );
    END IF;

    -- Required approval parameters.
    IF p_semester_id IS NULL OR p_session_id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'http_status', 400,
            'message', 'Missing required semester or session identifier.'
        );
    END IF;

    IF p_date IS NULL
       OR p_scan_time IS NULL
       OR p_scan_timestamp IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'http_status', 400,
            'message', 'Missing required date, time, or timestamp.'
        );
    END IF;

    -- IMPORTANT: Compare supplied scan details against the locked database row.
    -- The stored scan values remain the final authority for attendance recording.
    IF p_date IS DISTINCT FROM v_scan.scan_date
       OR p_scan_time IS DISTINCT FROM v_scan.scan_time
       OR p_scan_timestamp IS DISTINCT FROM v_scan.scan_timestamp THEN

        RETURN jsonb_build_object(
            'success', false,
            'http_status', 409,
            'approval_status', 'Pending',
            'attendance_recorded', false,
            'message', 'Submitted scan details do not match stored scan details.'
        );
    END IF;

    -- Verify the scan references a verified student.
    IF v_scan.student_id IS NULL
       OR v_scan.decoding_status <> 'Student verified' THEN
        RETURN jsonb_build_object(
            'success', false,
            'http_status', 400,
            'message', 'Scan does not reference a verified student.'
        );
    END IF;

    SELECT id, roll_number, full_name, hardware_index, is_active
    INTO v_student
    FROM public.students
    WHERE id = v_scan.student_id;

    IF NOT FOUND OR NOT v_student.is_active THEN
        RETURN jsonb_build_object(
            'success', false,
            'http_status', 404,
            'message', 'Student record is inactive or missing.'
        );
    END IF;

    -- Revalidate active semester.
    SELECT id, opening_time, closing_time, is_current, status
    INTO v_semester
    FROM public.semesters
    WHERE id = p_semester_id
      AND is_current = true
      AND status = 'Active';

    IF NOT FOUND THEN
        UPDATE public.barcode_scans
        SET processing_status = 'Approval blocked: Invalid or inactive semester',
            error_message = 'Selected semester is not active or current.'
        WHERE id = v_scan.id;

        RETURN jsonb_build_object(
            'success', false,
            'http_status', 400,
            'approval_status', 'Pending',
            'attendance_recorded', false,
            'message', 'Invalid or inactive semester.'
        );
    END IF;

    -- Validate calendar using stored scan date.
    SELECT is_working
    INTO v_is_working
    FROM public.academic_calendar
    WHERE semester_id = p_semester_id
      AND date = v_scan.scan_date;

    IF NOT FOUND OR v_is_working IS DISTINCT FROM true THEN
        UPDATE public.barcode_scans
        SET processing_status = 'Approval blocked: Non-working day',
            error_message = format(
                'Date %s is missing from academic calendar or marked non-working.',
                v_scan.scan_date
            )
        WHERE id = v_scan.id;

        RETURN jsonb_build_object(
            'success', false,
            'http_status', 400,
            'approval_status', 'Pending',
            'attendance_recorded', false,
            'message', 'Non-working day or missing academic calendar entry.'
        );
    END IF;

    -- Validate attendance window using stored IST scan time.
    IF v_scan.scan_time < v_semester.opening_time
       OR v_scan.scan_time > v_semester.closing_time THEN

        UPDATE public.barcode_scans
        SET processing_status = 'Approval blocked: Outside attendance window',
            error_message = format(
                'Scan time %s is outside %s - %s IST.',
                v_scan.scan_time,
                v_semester.opening_time,
                v_semester.closing_time
            )
        WHERE id = v_scan.id;

        RETURN jsonb_build_object(
            'success', false,
            'http_status', 400,
            'approval_status', 'Pending',
            'attendance_recorded', false,
            'message', 'Outside attendance time window.'
        );
    END IF;

    -- Lock attendance session to prevent concurrent status changes.
    SELECT id, session_status
    INTO v_session
    FROM public.attendance_sessions
    WHERE id = p_session_id
      AND semester_id = p_semester_id
      AND date = v_scan.scan_date
    FOR UPDATE;

    IF NOT FOUND
       OR v_session.session_status IS DISTINCT FROM 'Open' THEN

        UPDATE public.barcode_scans
        SET processing_status = 'Approval blocked: Invalid or closed session',
            error_message = 'Attendance session is missing or not Open.'
        WHERE id = v_scan.id;

        RETURN jsonb_build_object(
            'success', false,
            'http_status', 403,
            'approval_status', 'Pending',
            'attendance_recorded', false,
            'message', 'Invalid or closed attendance session.'
        );
    END IF;

    -- Record attendance using original stored scan details.
    v_rpc := public.record_attendance_atomic(
        v_scan.device_id,
        v_student.id,
        p_semester_id,
        p_session_id,
        v_scan.scan_date,
        v_scan.scan_time,
        v_scan.scan_timestamp,
        1,
        'esp32_cam',
        0,
        4,
        v_student.hardware_index,
        jsonb_build_object(
            'scanId', p_scan_id,
            'rollNumber', v_student.roll_number,
            'imagePath', v_scan.image_path,
            'approvedBy', p_faculty_email,
            'approvedAt', now()
        )
    );

    v_status_code := COALESCE(
        (v_rpc->>'status_code')::int,
        0
    );

    IF COALESCE((v_rpc->>'success')::boolean, false) = false THEN

        -- Only confirmed duplicate attendance is marked Duplicate.
        IF v_status_code = 1 THEN
            UPDATE public.barcode_scans
            SET decoding_status = 'Duplicate scan',
                approval_status = 'Rejected',
                approved_by = p_faculty_id,
                approved_by_email = p_faculty_email,
                approved_at = now(),
                approval_note = COALESCE(
                    NULLIF(p_note, ''),
                    'Duplicate attendance detected'
                ),
                processing_status = 'Duplicate scan (already present)',
                error_message = v_rpc->>'message'
            WHERE id = v_scan.id;

            RETURN jsonb_build_object(
                'success', false,
                'http_status', 409,
                'approval_status', 'Rejected',
                'attendance_recorded', false,
                'message', COALESCE(
                    v_rpc->>'message',
                    'Student attendance already recorded for this date.'
                )
            );
        END IF;

        -- Other failures remain Pending for retry/review.
        UPDATE public.barcode_scans
        SET processing_status = 'Attendance processing failed',
            error_message = COALESCE(
                v_rpc->>'message',
                'record_attendance_atomic() returned an unsuccessful response.'
            )
        WHERE id = v_scan.id;

        RETURN jsonb_build_object(
            'success', false,
            'http_status',
                CASE
                    WHEN v_status_code IN (2, 3) THEN 400
                    ELSE 500
                END,
            'approval_status', 'Pending',
            'attendance_recorded', false,
            'message', COALESCE(
                v_rpc->>'message',
                'Attendance processing failed.'
            )
        );
    END IF;

    -- Verify returned attendance record UUID.
    v_record_id_text := v_rpc->>'record_id';

    IF v_record_id_text IS NULL
       OR v_record_id_text !~*
          '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN

        RAISE EXCEPTION
            'Integrity violation: record_attendance_atomic() succeeded without a valid record_id UUID (%).',
            v_record_id_text;
    END IF;

    v_record_id := v_record_id_text::uuid;

    -- Mark Approved only after attendance is successfully recorded.
    UPDATE public.barcode_scans
    SET approval_status = 'Approved',
        approved_by = p_faculty_id,
        approved_by_email = p_faculty_email,
        approved_at = now(),
        approval_note = COALESCE(
            NULLIF(p_note, ''),
            'Approved by faculty'
        ),
        processing_status = 'Attendance recorded (faculty approved)',
        attendance_record_id = v_record_id,
        error_message = NULL
    WHERE id = v_scan.id;

    RETURN jsonb_build_object(
        'success', true,
        'http_status', 200,
        'approval_status', 'Approved',
        'attendance_recorded', true,
        'attendance_record_id', v_record_id
    );
END;
$$;

-- ============================================================================
-- 5. FUNCTION EXECUTION PRIVILEGES & SECURITY VERIFICATION
-- ============================================================================

REVOKE ALL ON FUNCTION public.approve_barcode_scan_atomic(
    VARCHAR(120),
    VARCHAR(20),
    UUID,
    VARCHAR(255),
    TEXT,
    UUID,
    UUID,
    DATE,
    TIME,
    TIMESTAMPTZ
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.approve_barcode_scan_atomic(
    VARCHAR(120),
    VARCHAR(20),
    UUID,
    VARCHAR(255),
    TEXT,
    UUID,
    UUID,
    DATE,
    TIME,
    TIMESTAMPTZ
) TO service_role;

-- Verify exact signature, overload uniqueness, ownership, SECURITY DEFINER,
-- search_path, and EXECUTE privileges.
DO $$
DECLARE
    v_oid REGPROCEDURE;
    v_overload_count INT;
    v_owner_oid OID;
    v_owner NAME;
    v_secdef BOOLEAN;
    v_config TEXT[];
    v_acl aclitem[];
BEGIN
    SELECT count(*)
    INTO v_overload_count
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'approve_barcode_scan_atomic';

    IF v_overload_count <> 1 THEN
        RAISE EXCEPTION 'Expected exactly one overload of approve_barcode_scan_atomic; found %.',
            v_overload_count;
    END IF;

    v_oid := to_regprocedure(
        'public.approve_barcode_scan_atomic(character varying, character varying, uuid, character varying, text, uuid, uuid, date, time without time zone, timestamp with time zone)'
    );

    IF v_oid IS NULL THEN
        RAISE EXCEPTION 'Exact signature of approve_barcode_scan_atomic() not found.';
    END IF;

    SELECT
        p.proowner,
        pg_get_userbyid(p.proowner),
        p.prosecdef,
        p.proconfig,
        p.proacl
    INTO
        v_owner_oid,
        v_owner,
        v_secdef,
        v_config,
        v_acl
    FROM pg_proc p
    WHERE p.oid = v_oid;

    IF v_owner IS DISTINCT FROM 'postgres' THEN
        RAISE EXCEPTION 'Function owner is "%", expected postgres.', v_owner;
    END IF;

    IF v_secdef IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Function must be SECURITY DEFINER.';
    END IF;

    IF v_config IS NULL OR NOT (
        v_config @> ARRAY['search_path=public, pg_temp']::text[]
        OR v_config @> ARRAY['search_path=public,pg_temp']::text[]
    ) THEN
        RAISE EXCEPTION 'Function search_path (%) must be public, pg_temp.', v_config;
    END IF;

    -- Reject PUBLIC EXECUTE using ACL expansion.
    IF EXISTS (
        SELECT 1
        FROM aclexplode(COALESCE(v_acl, acldefault('f', v_owner_oid)))
        WHERE grantee = 0
          AND privilege_type = 'EXECUTE'
    ) THEN
        RAISE EXCEPTION 'PUBLIC unexpectedly has EXECUTE on approve_barcode_scan_atomic().';
    END IF;

    IF NOT has_function_privilege('service_role', v_oid, 'EXECUTE') THEN
        RAISE EXCEPTION 'service_role must have EXECUTE on approve_barcode_scan_atomic().';
    END IF;

    IF has_function_privilege('anon', v_oid, 'EXECUTE')
       OR has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
        RAISE EXCEPTION 'anon or authenticated unexpectedly has EXECUTE on approve_barcode_scan_atomic().';
    END IF;
END $$;
