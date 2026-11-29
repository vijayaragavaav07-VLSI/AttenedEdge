# Supabase Setup & Migration Guide

## 1. Create a Free Supabase Project
1. Log in to [https://supabase.com](https://supabase.com) and click **New Project**.
2. Name the project `AttendEdge`.
3. Choose your database region (recommended: `ap-south-1` Mumbai / Asia for lowest latency to India).
4. Save the generated database password securely.

## 2. Execute SQL Migrations
In the Supabase Dashboard, navigate to the **SQL Editor** and run the migration files in order:
1. `supabase/migrations/20261128000001_initial_schema.sql`
   - Creates `semesters`, `students`, `academic_calendar`, `attendance_records`, `attendance_sessions`, `hardware_devices`, and audit tables.
2. `supabase/migrations/20261128000002_rls_policies.sql`
   - Enables Row Level Security (RLS) on all tables and creates strict access policies.
3. `supabase/migrations/20261128000003_seed_data.sql`
   - Seeds Semesters 1 to 8, Semester 4 active configuration, and the initial 63-student roster mapped to FPGA hardware indices 0..62.

## 3. Configure Supabase Authentication
1. Go to **Authentication** -> **Users**.
2. Click **Add User** -> **Create User**.
3. Enter the faculty email: `faculty@rmkcet.ac.in` and set a secure password.
4. Link this user in the `faculty_profiles` table by running:
   ```sql
   INSERT INTO public.faculty_profiles (id, email, full_name, department, role)
   VALUES ('<USER_UUID_FROM_AUTH>', 'faculty@rmkcet.ac.in', 'Faculty VLSI', 'Electronics Engineering', 'faculty');
   ```

## 4. Deploy Supabase Edge Functions (Hardware Ingestion)
Using the Supabase CLI:
```bash
supabase functions deploy record-attendance --no-verify-jwt
supabase functions deploy manage-calendar
```

## 5. Configure Frontend Environment Variables
In `web-app/.env`:
```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-public-key>
```
When these variables are configured, the AttendEdge web application automatically connects directly to Supabase and enables real-time updates.
