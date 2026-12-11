-- AttendEdge Migration 006: Genuine ESP32-CAM Heartbeat Baseline
-- Removes stale hardcoded 'Connected' status when no genuine heartbeat has been received.
-- Preserves all existing tables, data, and RLS policies.

UPDATE public.hardware_devices
SET status = 'Never Connected',
    updated_at = now()
WHERE last_heartbeat IS NULL
  AND status = 'Connected';
