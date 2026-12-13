# AttendEdge — Database Schema & Backend

## 1. Supabase PostgreSQL Tables
Defined across `supabase/migrations/`:

| Table | Purpose |
| --- | --- |
| `semesters` | Independent configuration for Semesters 1–8 (`opening_time`, `closing_time`, `target_percentage`, `status`). |
| `academic_calendar` | Per-date working/non-working/holiday status for each semester. |
| `semester_calendar_audit` | Immutable audit trail for manual calendar overrides and faculty reasons. |
| `students` | 63-student roster (`25EV001`..`25EV063`) with stable `hardware_index` (`0`..`62`) and demographic flags. |
| `attendance_sessions` | Daily attendance session metadata. |
| `attendance_records` | Atomic attendance entries per student/date (`flip_flop_bit`, `hardware_source`, `fsm_status_code`). |
| `barcode_scans` | Uploaded/decoded barcode scan audit records linked to private storage (`attendance-barcode-images`). |
| `hardware_devices` | Registered ESP32-CAM / FPGA devices with SHA-256 `api_key_hash` and `last_heartbeat_at`. |
| `hardware_events` | Hardware telemetry and event logs. |

## 2. Row Level Security (RLS) & Auth
- Faculty authentication via **Supabase Auth**.
- `public.is_faculty()` enforces that only authenticated faculty can modify student profiles, calendar overrides, or approve barcode scans.
- `service_role` keys are **never** exposed in frontend code or ESP32 firmware.

## 3. Supabase Edge Functions (`supabase/functions/`)
- `record-attendance` — Validates device key, `Asia/Kolkata` time window, working-day calendar, and atomic duplicate check.
- `esp32-heartbeat` — Receives 10-second ESP32-CAM heartbeats using `x-device-id` and `x-device-key`.
- `ingest-barcode-scan`, `decode-barcode-scan`, `approve-barcode-scan` — Two-step barcode image ingestion and faculty approval pipeline.
- `manage-calendar` — Server-side calendar management.
