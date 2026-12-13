# AttendEdge Supabase Backend (`supabase`)

- `migrations/` — PostgreSQL schema, Row Level Security (`public.is_faculty()`), 63-student seed data, `barcode_scans`, and `hardware_devices`.
- `functions/` — Deno Edge Functions (`record-attendance`, `esp32-heartbeat`, `ingest-barcode-scan`, `decode-barcode-scan`, `approve-barcode-scan`, `manage-calendar`).
- `config.toml` — Supabase CLI project configuration.

See [docs/database-schema.md](file:///c:/AttenedEdge/docs/database-schema.md) and [docs/SUPABASE_SETUP.md](file:///c:/AttenedEdge/docs/SUPABASE_SETUP.md).
