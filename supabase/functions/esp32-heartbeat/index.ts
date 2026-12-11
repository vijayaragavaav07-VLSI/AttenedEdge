// AttendEdge Supabase Edge Function: esp32-heartbeat
// Receives outbound HTTPS heartbeats from ESP32-CAM devices every 10 seconds,
// validates device-specific token (x-device-key) against hardware_devices.api_key_hash,
// and updates last_heartbeat using trusted server time.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-device-key, x-device-id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface HeartbeatRequest {
  deviceId?: string;
  ip?: string;
  firmwareVersion?: string;
  rssi?: number;
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ success: false, message: "Method not allowed. Use POST." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !supabaseServiceKey) {
      return jsonResponse(
        { success: false, message: "Server configuration error: missing Supabase credentials." },
        500
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    let body: HeartbeatRequest = {};
    try {
      const rawText = await req.text();
      if (rawText.trim()) {
        body = JSON.parse(rawText);
      }
    } catch {
      return jsonResponse({ success: false, message: "Invalid JSON payload." }, 400);
    }

    const deviceId = (req.headers.get("x-device-id") || body.deviceId || "").trim();
    const deviceKey = (req.headers.get("x-device-key") || "").trim();

    if (!deviceId) {
      return jsonResponse({ success: false, message: "Missing deviceId (x-device-id header or body.deviceId)." }, 400);
    }

    if (!deviceKey) {
      return jsonResponse({ success: false, message: "Missing device token (x-device-key header)." }, 401);
    }

    const { data: device, error: lookupErr } = await supabase
      .from("hardware_devices")
      .select("id, device_id, api_key_hash, status")
      .eq("device_id", deviceId)
      .maybeSingle();

    if (lookupErr) {
      return jsonResponse(
        { success: false, message: `Database lookup error: ${lookupErr.message}` },
        500
      );
    }

    if (!device) {
      return jsonResponse({ success: false, message: `Unknown hardware device: ${deviceId}` }, 401);
    }

    if (!device.api_key_hash) {
      return jsonResponse({ success: false, message: "Device has no configured API key hash." }, 401);
    }

    const computedHash = await sha256Hex(deviceKey);
    if (!constantTimeEqual(computedHash, device.api_key_hash.toLowerCase())) {
      return jsonResponse({ success: false, message: "Invalid device authentication token." }, 401);
    }

    if (device.status === "Error") {
      return jsonResponse(
        { success: false, message: `Device ${deviceId} is administratively disabled (Error state).` },
        403
      );
    }

    const serverNowIso = new Date().toISOString();
    const clientIpHeader = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const reportedIp = typeof body.ip === "string" && body.ip.trim() ? body.ip.trim() : clientIpHeader || null;

    const updatePayload: Record<string, unknown> = {
      last_heartbeat: serverNowIso,
      status: "Connected",
      error_message: null,
      updated_at: serverNowIso,
    };

    if (reportedIp) {
      updatePayload.last_ip = reportedIp.slice(0, 50);
    }
    if (typeof body.firmwareVersion === "string" && body.firmwareVersion.trim()) {
      updatePayload.firmware_version = body.firmwareVersion.trim().slice(0, 50);
    }

    const { error: updateErr } = await supabase
      .from("hardware_devices")
      .update(updatePayload)
      .eq("device_id", deviceId);

    if (updateErr) {
      return jsonResponse(
        { success: false, message: `Failed to update device heartbeat: ${updateErr.message}` },
        500
      );
    }

    return jsonResponse({
      success: true,
      deviceId,
      lastHeartbeat: serverNowIso,
      serverTime: serverNowIso,
    });
  } catch (err: any) {
    return jsonResponse(
      { success: false, message: err?.message || "Unexpected heartbeat receiver error." },
      500
    );
  }
});
