// AttendEdge Supabase Edge Function: ingest-barcode-scan
// Authenticated ESP32-CAM image ingestion, RGB565 -> 24-bit BMP conversion,
// genuine Code 128 barcode decoding, private Storage upload, and student verification.
// IMPORTANT: Image ingestion NEVER calls record_attendance_atomic().
// Attendance is recorded ONLY upon explicit faculty approval via approve-barcode-scan.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  BinaryBitmap,
  Code128Reader,
  HybridBinarizer,
  RGBLuminanceSource,
} from "https://esm.sh/@zxing/library@0.21.3";
import {
  convertRgb565ToBmpAndGrayscale,
  decodeCode128FromGrayscale,
} from "./barcodeUtils.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-device-key, x-device-id",
};

interface IngestRequest {
  deviceId: string;
  scanId: string;
  width: number;
  height: number;
  pixelFormat: string;
  endianness?: "be" | "le";
  imageBase64: string;
  captureTimestamp?: string; // Logged only in raw_metadata; NEVER trusted for scan_date/scan_time
}

function decodeBase64(b64: string): Uint8Array {
  const cleaned = b64.replace(/^data:[^;]+;base64,/, "").trim();
  const bin = atob(cleaned);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const hashBuf = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function computePayloadHash(
  deviceId: string,
  width: number,
  height: number,
  pixelFormat: string,
  rawBytes: Uint8Array
): Promise<string> {
  const meta = new TextEncoder().encode(`${deviceId}|${width}|${height}|${pixelFormat}|`);
  const combined = new Uint8Array(meta.length + rawBytes.length);
  combined.set(meta, 0);
  combined.set(rawBytes, meta.length);
  return await sha256Hex(combined);
}

function getTrustedIstNow() {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    iso: now.toISOString(),
    dateStr: `${get("year")}-${get("month")}-${get("day")}`,
  };
}

function decodeWithZxing(rgba: Uint8ClampedArray, width: number, height: number): string | null {
  try {
    const luminance = new RGBLuminanceSource(rgba, width, height);
    const bitmap = new BinaryBitmap(new HybridBinarizer(luminance));
    const reader = new Code128Reader();
    const result = reader.decode(bitmap);
    return result?.getText()?.trim() || null;
  } catch {
    return null;
  }
}

function formatIdempotentResponse(existingScan: any) {
  return new Response(
    JSON.stringify({
      success: true,
      idempotentReplay: true,
      scanId: existingScan.scan_id,
      rollNumber: existingScan.roll_number,
      studentName: existingScan.student_name,
      decodingStatus: existingScan.decoding_status,
      processingStatus: existingScan.processing_status,
      approvalStatus: existingScan.approval_status,
      attendanceRecorded: Boolean(existingScan.attendance_record_id),
      scanTimestamp: existingScan.scan_timestamp,
      imagePath: existingScan.image_path,
    }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

async function resolveScanIdConflict(
  supabase: any,
  scanId: string,
  deviceId: string,
  payloadHash: string
): Promise<Response | null> {
  // Brief retry window in case a concurrent request uploaded to Storage and is finishing DB insert
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: existingScan } = await supabase
      .from("barcode_scans")
      .select("*")
      .eq("scan_id", scanId)
      .maybeSingle();

    if (existingScan) {
      if (existingScan.payload_hash !== payloadHash || existingScan.device_id !== deviceId) {
        return new Response(
          JSON.stringify({
            success: false,
            scanId,
            error: "scanId conflict: existing scanId belongs to a different payload or device.",
          }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      return formatIdempotentResponse(existingScan);
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  return null;
}

function isStorageConflictError(err: any): boolean {
  const msg = String(err?.message || "").toLowerCase();
  const status = Number(err?.statusCode || err?.status || 0);
  return status === 409 || msg.includes("already exists") || msg.includes("duplicate");
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const body: IngestRequest = await req.json();
    const {
      deviceId,
      scanId,
      width,
      height,
      pixelFormat = "RGB565",
      endianness = "be",
      imageBase64,
      captureTimestamp,
    } = body;
    const deviceKeyHeader = req.headers.get("x-device-key") || "";

    // 1. Authenticate hardware device (SHA-256 x-device-key)
    if (!deviceId || typeof deviceId !== "string" || !scanId || typeof scanId !== "string") {
      return new Response(
        JSON.stringify({ success: false, message: "Missing required deviceId or scanId." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!deviceKeyHeader) {
      return new Response(
        JSON.stringify({ success: false, message: "Missing x-device-key header." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: device, error: devErr } = await supabase
      .from("hardware_devices")
      .select("*")
      .eq("device_id", deviceId)
      .single();

    if (devErr || !device || device.status === "Disconnected" || device.status === "Error") {
      return new Response(
        JSON.stringify({ success: false, message: "Unauthorized or inactive hardware device." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const computedHash = await sha256Hex(new TextEncoder().encode(deviceKeyHeader));
    if (computedHash !== device.api_key_hash) {
      return new Response(
        JSON.stringify({ success: false, message: "Invalid device authentication credentials." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    await supabase
      .from("hardware_devices")
      .update({ last_heartbeat: new Date().toISOString(), status: "Connected" })
      .eq("id", device.id);

    // 2. Validate and convert RGB565 image bytes (never treat RGB565 as JPEG)
    if (!imageBase64 || pixelFormat.toUpperCase() !== "RGB565") {
      return new Response(
        JSON.stringify({
          success: false,
          scanId,
          decodingStatus: "Processing failed",
          message: `Unsupported or missing image payload (pixelFormat=${pixelFormat}). Expected RGB565.`,
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let rawBytes: Uint8Array;
    let converted: ReturnType<typeof convertRgb565ToBmpAndGrayscale>;
    try {
      rawBytes = decodeBase64(imageBase64);
      converted = convertRgb565ToBmpAndGrayscale(rawBytes, width, height, endianness);
    } catch (imgErr: any) {
      return new Response(
        JSON.stringify({
          success: false,
          scanId,
          decodingStatus: "Processing failed",
          error: imgErr.message,
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const payloadHash = await computePayloadHash(deviceId, width, height, "RGB565", rawBytes);

    // 3. Fast-path idempotency check (with payloadHash verification)
    const { data: existingScan } = await supabase
      .from("barcode_scans")
      .select("*")
      .eq("scan_id", scanId)
      .maybeSingle();

    if (existingScan) {
      if (existingScan.payload_hash !== payloadHash || existingScan.device_id !== deviceId) {
        return new Response(
          JSON.stringify({
            success: false,
            scanId,
            error: "scanId conflict: existing scanId belongs to a different payload or device.",
          }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      return formatIdempotentResponse(existingScan);
    }

    const ist = getTrustedIstNow();
    const safeScanId = scanId.replace(/[^a-zA-Z0-9_-]/g, "_");
    const imagePath = `${ist.dateStr}/${deviceId}/${safeScanId}.bmp`;

    // 4. Upload converted 24-bit BMP image to private Storage bucket (handle concurrent conflicts)
    const { error: uploadErr } = await supabase.storage
      .from("attendance-barcode-images")
      .upload(imagePath, converted.bmpBytes, {
        contentType: "image/bmp",
        upsert: false,
      });

    if (uploadErr) {
      if (isStorageConflictError(uploadErr)) {
        const conflictResp = await resolveScanIdConflict(supabase, scanId, deviceId, payloadHash);
        if (conflictResp) return conflictResp;
        return new Response(
          JSON.stringify({
            success: false,
            scanId,
            decodingStatus: "Processing failed",
            error: "Concurrent upload or orphaned storage conflict detected; please retry.",
          }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          success: false,
          scanId,
          decodingStatus: "Processing failed",
          error: `Storage upload failed: ${uploadErr.message}`,
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 5. Genuine Code 128 Barcode Decoding (ZXing + Code 128 scanline fallback)
    const decodedText =
      decodeWithZxing(converted.rgba, width, height) ||
      decodeCode128FromGrayscale(converted.grayscale, width, height);

    const rawMetadata = {
      width,
      height,
      pixelFormat: "RGB565",
      storedFormat: "image/bmp",
      clientCaptureTimestamp: captureTimestamp || null,
    };

    let scanRow: Record<string, any>;
    let httpStatus = 200;

    if (!decodedText) {
      scanRow = {
        scan_id: scanId,
        payload_hash: payloadHash,
        image_path: imagePath,
        scan_timestamp: ist.iso,
        barcode_format: "Code 128",
        decoding_status: "Invalid barcode",
        device_id: deviceId,
        processing_status: "Unreadable or missing Code 128 barcode",
        approval_status: "Rejected",
        error_message: "No valid Code 128 barcode detected in frame.",
        raw_metadata: rawMetadata,
      };
      httpStatus = 422;
    } else {
      const rollNumber = decodedText.trim().toUpperCase();
      const { data: student } = await supabase
        .from("students")
        .select("id, roll_number, full_name, is_active")
        .eq("roll_number", rollNumber)
        .maybeSingle();

      if (!student || !student.is_active) {
        scanRow = {
          scan_id: scanId,
          payload_hash: payloadHash,
          roll_number: rollNumber,
          image_path: imagePath,
          scan_timestamp: ist.iso,
          barcode_format: "Code 128",
          decoding_status: "Invalid barcode",
          device_id: deviceId,
          processing_status: "Unknown or inactive student roll number",
          approval_status: "Rejected",
          error_message: `Roll number '${rollNumber}' not found in active roster.`,
          raw_metadata: rawMetadata,
        };
        httpStatus = 404;
      } else {
        // Student verified — await explicit faculty approval; NEVER call record_attendance_atomic() here
        scanRow = {
          scan_id: scanId,
          payload_hash: payloadHash,
          student_id: student.id,
          roll_number: student.roll_number,
          student_name: student.full_name,
          image_path: imagePath,
          scan_timestamp: ist.iso,
          barcode_format: "Code 128",
          decoding_status: "Student verified",
          device_id: deviceId,
          processing_status: "Pending faculty approval",
          approval_status: "Pending",
          raw_metadata: rawMetadata,
        };
        httpStatus = 200;
      }
    }

    // 6. Insert scan record (handle concurrent 23505 unique_violation cleanly; clean up orphaned Storage object on non-23505 error)
    const { error: insertErr } = await supabase.from("barcode_scans").insert(scanRow);
    if (insertErr) {
      if (insertErr.code === "23505") {
        const conflictResp = await resolveScanIdConflict(supabase, scanId, deviceId, payloadHash);
        if (conflictResp) return conflictResp;
      }
      // Clean up orphaned Storage object so failed inserts can be safely retried
      await supabase.storage.from("attendance-barcode-images").remove([imagePath]);
      return new Response(
        JSON.stringify({
          success: false,
          scanId,
          decodingStatus: "Processing failed",
          error: `Database insert failed: ${insertErr.message}`,
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        success: httpStatus === 200,
        scanId,
        rollNumber: scanRow.roll_number || null,
        studentName: scanRow.student_name || null,
        verificationStatus: scanRow.decoding_status,
        processingStatus: scanRow.processing_status,
        approvalStatus: scanRow.approval_status,
        attendanceRecorded: false,
        scanTimestamp: ist.iso,
        imagePath,
        error: scanRow.error_message || null,
      }),
      { status: httpStatus, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        decodingStatus: "Processing failed",
        error: err?.message || "Unexpected server error",
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
