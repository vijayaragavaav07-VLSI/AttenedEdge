
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BARCODE_DECODER_SECRET = Deno.env.get("BARCODE_DECODER_SECRET");

const BUCKET = "attendance-barcode-images";
const MAX_FILE_SIZE = 6 * 1024 * 1024;

const DECODER_URL =
  "https://irqeymyorokrogkcsreb.supabase.co/functions/v1/decode-barcode-scan";

const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-device-id, x-device-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  },
);

function response(
  status: number,
  body: Record<string, unknown>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);

  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;

  let result = 0;

  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }

  return result === 0;
}

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return response(405, {
      success: false,
      message: "Only POST requests are allowed.",
    });
  }

  try {
    // --------------------------------------------------
    // 1. DEVICE AUTHENTICATION
    // --------------------------------------------------

    const deviceId = req.headers.get("x-device-id")?.trim();
    const deviceKey = req.headers.get("x-device-key");

    if (!deviceId || !deviceKey) {
      return response(401, {
        success: false,
        message: "Missing device credentials.",
      });
    }

    if (deviceId.length > 100 || deviceKey.length > 512) {
      return response(401, {
        success: false,
        message: "Invalid device credentials.",
      });
    }

    const { data: device, error: deviceError } = await supabase
      .from("hardware_devices")
      .select("device_id, device_type, api_key_hash, status")
      .eq("device_id", deviceId)
      .maybeSingle();

    if (deviceError) {
      console.error("Device lookup failed:", deviceError.message);

      return response(500, {
        success: false,
        message: "Device authentication service failed.",
      });
    }

    if (!device || device.device_type !== "ESP32-CAM") {
      return response(401, {
        success: false,
        message: "Unknown or unauthorized ESP32-CAM device.",
      });
    }

    if (
      device.status === "Disconnected" ||
      device.status === "Error"
    ) {
      return response(403, {
        success: false,
        message: "Device is not allowed to upload scans.",
      });
    }

    const suppliedHash = await sha256Hex(
      new TextEncoder().encode(deviceKey),
    );

    if (!safeEqual(suppliedHash, device.api_key_hash)) {
      return response(401, {
        success: false,
        message: "Invalid device key.",
      });
    }

    // --------------------------------------------------
    // 2. READ MULTIPART IMAGE REQUEST
    // --------------------------------------------------

    const form = await req.formData();

    const formDeviceId = form.get("deviceId");
    const scanIdValue = form.get("scanId");
    const imageFile = form.get("image");

    if (
      typeof formDeviceId !== "string" ||
      formDeviceId.trim() !== deviceId
    ) {
      return response(400, {
        success: false,
        message: "Device ID does not match authenticated device.",
      });
    }

    if (
      typeof scanIdValue !== "string" ||
      !/^[A-Za-z0-9_-]{1,120}$/.test(scanIdValue)
    ) {
      return response(400, {
        success: false,
        message: "Invalid scanId. Use 1-120 letters, numbers, _ or -.",
      });
    }

    if (!(imageFile instanceof File)) {
      return response(400, {
        success: false,
        message: "Missing image file. Use multipart field 'image'.",
      });
    }

    const scanId = scanIdValue;

    if (imageFile.size <= 0 || imageFile.size > MAX_FILE_SIZE) {
      return response(413, {
        success: false,
        message: "Image must be greater than 0 bytes and no larger than 6 MB.",
      });
    }

    const extension = ALLOWED_TYPES[imageFile.type];

    if (!extension) {
      return response(415, {
        success: false,
        message: "Unsupported image type. Use JPEG or PNG.",
      });
    }

    const imageBytes = new Uint8Array(
      await imageFile.arrayBuffer(),
    );

    if (imageBytes.length !== imageFile.size) {
      return response(400, {
        success: false,
        message: "Image data length validation failed.",
      });
    }

    // --------------------------------------------------
    // 3. IMAGE SIGNATURE VALIDATION
    // --------------------------------------------------

    const isJpeg =
      imageBytes.length >= 3 &&
      imageBytes[0] === 0xff &&
      imageBytes[1] === 0xd8 &&
      imageBytes[2] === 0xff;

    const isPng =
      imageBytes.length >= 8 &&
      imageBytes[0] === 0x89 &&
      imageBytes[1] === 0x50 &&
      imageBytes[2] === 0x4e &&
      imageBytes[3] === 0x47 &&
      imageBytes[4] === 0x0d &&
      imageBytes[5] === 0x0a &&
      imageBytes[6] === 0x1a &&
      imageBytes[7] === 0x0a;

    const validSignature =
      (imageFile.type === "image/jpeg" && isJpeg) ||
      (imageFile.type === "image/png" && isPng);

    if (!validSignature) {
      return response(415, {
        success: false,
        message: "Image content does not match its declared file type.",
      });
    }

    // --------------------------------------------------
    // 4. IMAGE HASH AND IDEMPOTENCY
    // --------------------------------------------------

    const payloadHash = await sha256Hex(imageBytes);

    const { data: existingScan, error: existingError } = await supabase
      .from("barcode_scans")
      .select(
        "scan_id, payload_hash, image_path, approval_status, processing_status",
      )
      .eq("scan_id", scanId)
      .maybeSingle();

    if (existingError) {
      console.error("Scan lookup failed:", existingError.message);

      return response(500, {
        success: false,
        message: "Could not verify scan uniqueness.",
      });
    }

    if (existingScan) {
      if (
        existingScan.payload_hash === payloadHash &&
        existingScan.image_path
      ) {
        return response(200, {
          success: true,
          duplicate_request: true,
          scan_id: existingScan.scan_id,
          approval_status: existingScan.approval_status,
          processing_status: existingScan.processing_status,
          message: "This scan has already been uploaded.",
        });
      }

      return response(409, {
        success: false,
        message: "This scanId already exists with different image data.",
      });
    }

    // --------------------------------------------------
    // 5. UPLOAD TO PRIVATE STORAGE
    // --------------------------------------------------

    const timestamp = new Date();
    const dateFolder = timestamp.toISOString().slice(0, 10);

    const imagePath =
      `${deviceId}/${dateFolder}/${scanId}.${extension}`;

    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(imagePath, imageBytes, {
        contentType: imageFile.type,
        cacheControl: "3600",
        upsert: false,
      });

    if (uploadError) {
      console.error("Storage upload failed:", uploadError.message);

      return response(500, {
        success: false,
        message: "Image upload to private storage failed.",
      });
    }

    // --------------------------------------------------
    // 6. INSERT PENDING SCAN METADATA
    // --------------------------------------------------

    const { data: insertedScan, error: insertError } = await supabase
      .from("barcode_scans")
      .insert({
        scan_id: scanId,
        payload_hash: payloadHash,
        image_path: imagePath,
        barcode_format: "Code 128",
        decoding_status: "Image received",
        device_id: deviceId,
        processing_status: "Awaiting barcode decoding",
        approval_status: "Pending",
        raw_metadata: {
          source: "ESP32-CAM",
          content_type: imageFile.type,
          image_size_bytes: imageBytes.length,
          original_filename: imageFile.name.slice(0, 255),
          upload_timestamp: timestamp.toISOString(),
        },
      })
      .select(
        "scan_id, image_path, scan_timestamp, approval_status, decoding_status, processing_status",
      )
      .single();

    if (insertError || !insertedScan) {
      console.error(
        "Scan metadata insert failed:",
        insertError?.message,
      );

      // Remove uploaded image if metadata insertion failed.
      const { error: cleanupError } = await supabase.storage
        .from(BUCKET)
        .remove([imagePath]);

      if (cleanupError) {
        console.error(
          "Storage cleanup failed:",
          cleanupError.message,
        );
      }

      if (insertError?.code === "23505") {
        return response(409, {
          success: false,
          message: "A scan with this scanId was submitted concurrently.",
        });
      }

      return response(500, {
        success: false,
        message: "Image was uploaded but scan metadata could not be saved.",
      });
    }

    // --------------------------------------------------
    // 7. UPDATE DEVICE HEARTBEAT
    // --------------------------------------------------

    const { error: heartbeatError } = await supabase
      .from("hardware_devices")
      .update({
        status: "Connected",
        last_heartbeat: new Date().toISOString(),
      })
      .eq("device_id", deviceId);

    if (heartbeatError) {
      console.error(
        "Device heartbeat update failed:",
        heartbeatError.message,
      );
    }

    // --------------------------------------------------
    // 8. AUTOMATIC BARCODE DECODING
    // --------------------------------------------------

    let decoderTriggered = false;

    if (!BARCODE_DECODER_SECRET) {
      console.error(
        "BARCODE_DECODER_SECRET is not configured.",
      );
    } else {
      try {
        const decoderResponse = await fetch(DECODER_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-decoder-secret": BARCODE_DECODER_SECRET,
          },
          body: JSON.stringify({
            scanId: insertedScan.scan_id,
          }),
        });

        if (decoderResponse.ok) {
          decoderTriggered = true;
        } else {
          console.error(
            "Decoder invocation returned HTTP status:",
            decoderResponse.status,
          );
        }
      } catch (decoderError) {
        console.error(
          "Decoder invocation failed:",
          decoderError instanceof Error
            ? decoderError.message
            : "Unknown error",
        );
      }
    }

    // --------------------------------------------------
    // 9. RETRIEVE LATEST SCAN STATUS
    // --------------------------------------------------

    let finalDecodingStatus = insertedScan.decoding_status;
    let finalProcessingStatus = insertedScan.processing_status;

    const { data: latestScan, error: latestScanError } = await supabase
      .from("barcode_scans")
      .select("decoding_status, processing_status")
      .eq("scan_id", insertedScan.scan_id)
      .maybeSingle();

    if (latestScanError) {
      console.error(
        "Latest scan status lookup failed:",
        latestScanError.message,
      );
    } else if (latestScan) {
      finalDecodingStatus = latestScan.decoding_status;
      finalProcessingStatus = latestScan.processing_status;
    }

    // --------------------------------------------------
    // 10. SUCCESS RESPONSE
    // --------------------------------------------------

    return response(201, {
      success: true,
      scan_id: insertedScan.scan_id,
      image_path: insertedScan.image_path,
      scan_timestamp: insertedScan.scan_timestamp,
      decoding_status: finalDecodingStatus,
      processing_status: finalProcessingStatus,
      approval_status: insertedScan.approval_status,
      decoder_triggered: decoderTriggered,
      attendance_recorded: false,
      message: decoderTriggered
        ? "Barcode image uploaded successfully. Automatic decoding was triggered. Faculty approval is still required."
        : "Barcode image uploaded successfully, but automatic decoding could not be triggered. The image is safely stored.",
    });
  } catch (error) {
    console.error("Unexpected upload error:", error);

    return response(500, {
      success: false,
      message: "Unexpected server error while uploading barcode image.",
    });
  }
});
