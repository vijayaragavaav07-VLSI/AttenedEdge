
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from "npm:@zxing/library@0.21.3";

import jpeg from "npm:jpeg-js@0.4.4";
import { PNG } from "npm:pngjs@7.0.0";

// ============================================================
// ATTENDEDGE - CODE 128 BARCODE DECODER
// ============================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const DECODER_SECRET = Deno.env.get("BARCODE_DECODER_SECRET")!;

const BUCKET = "attendance-barcode-images";
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_PIXELS = 2_000_000;

const supabase = createClient(
  SUPABASE_URL,
  SERVICE_ROLE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  },
);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-decoder-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function response(
  status: number,
  body: Record<string, unknown>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders,
  });
}

// ============================================================
// AUTHENTICATION
// ============================================================

function safeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aa = encoder.encode(a);
  const bb = encoder.encode(b);

  let difference = aa.length ^ bb.length;
  const length = Math.max(aa.length, bb.length);

  for (let i = 0; i < length; i++) {
    difference |=
      (aa[i % Math.max(aa.length, 1)] ?? 0) ^
      (bb[i % Math.max(bb.length, 1)] ?? 0);
  }

  return difference === 0;
}

// ============================================================
// IMAGE DECODING
// ============================================================

interface ImageData {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

function decodeBMP(bytes: Uint8Array): ImageData {
  const view = new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  );

  if (
    bytes.length < 54 ||
    bytes[0] !== 0x42 ||
    bytes[1] !== 0x4d
  ) {
    throw new Error("Invalid BMP image.");
  }

  const pixelOffset = view.getUint32(10, true);
  const headerSize = view.getUint32(14, true);
  const width = view.getInt32(18, true);
  const signedHeight = view.getInt32(22, true);
  const planes = view.getUint16(26, true);
  const bitsPerPixel = view.getUint16(28, true);
  const compression = view.getUint32(30, true);

  if (
    headerSize < 40 ||
    width <= 0 ||
    signedHeight === 0 ||
    planes !== 1 ||
    ![24, 32].includes(bitsPerPixel) ||
    compression !== 0
  ) {
    throw new Error("Unsupported BMP format.");
  }

  const height = Math.abs(signedHeight);
  const pixelCount = width * height;

  if (
    !Number.isSafeInteger(pixelCount) ||
    pixelCount > MAX_PIXELS
  ) {
    throw new Error("Image dimensions exceed the allowed limit.");
  }

  const bytesPerPixel = bitsPerPixel / 8;
  const rowStride =
    Math.floor((width * bytesPerPixel + 3) / 4) * 4;

  if (
    pixelOffset + rowStride * height > bytes.length
  ) {
    throw new Error("BMP image data is incomplete.");
  }

  const rgba = new Uint8ClampedArray(pixelCount * 4);
  const bottomUp = signedHeight > 0;

  for (let y = 0; y < height; y++) {
    const sourceY = bottomUp ? height - 1 - y : y;

    for (let x = 0; x < width; x++) {
      const source =
        pixelOffset +
        sourceY * rowStride +
        x * bytesPerPixel;

      const target = (y * width + x) * 4;

      rgba[target] = bytes[source + 2];
      rgba[target + 1] = bytes[source + 1];
      rgba[target + 2] = bytes[source];
      rgba[target + 3] = 255;
    }
  }

  return { width, height, rgba };
}

function decodeImage(bytes: Uint8Array): ImageData {
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new Error("Image exceeds the 6 MB size limit.");
  }

  if (bytes.length < 8) {
    throw new Error("Image file is too small.");
  }

  let result: ImageData;

  // JPEG
  if (
    bytes[0] === 0xff &&
    bytes[1] === 0xd8
  ) {
    const decoded = jpeg.decode(bytes, {
      useTArray: true,
      formatAsRGBA: true,
    });

    result = {
      width: decoded.width,
      height: decoded.height,
      rgba: new Uint8ClampedArray(decoded.data),
    };
  }
  // PNG
  else if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const decoded = PNG.sync.read(bytes);

    result = {
      width: decoded.width,
      height: decoded.height,
      rgba: new Uint8ClampedArray(decoded.data),
    };
  }
  // BMP
  else if (
    bytes[0] === 0x42 &&
    bytes[1] === 0x4d
  ) {
    result = decodeBMP(bytes);
  } else {
    throw new Error("Unsupported image type. Use JPEG, PNG or BMP.");
  }

  const pixelCount = result.width * result.height;

  if (
    result.width <= 0 ||
    result.height <= 0 ||
    !Number.isSafeInteger(pixelCount) ||
    pixelCount > MAX_PIXELS ||
    result.rgba.length !== pixelCount * 4
  ) {
    throw new Error("Invalid or oversized image dimensions.");
  }

  return result;
}

// ============================================================
// CODE 128 DECODER
// One grayscale conversion and one decode attempt.
// No image rotation or repeated resizing.
// ============================================================

function tryDecode(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): string {
  const grayscale = new Uint8ClampedArray(width * height);

  for (let i = 0; i < width * height; i++) {
    const p = i * 4;

    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];

    grayscale[i] =
      (306 * r + 601 * g + 117 * b + 512) >> 10;
  }

  const source = new RGBLuminanceSource(
    grayscale,
    width,
    height,
  );

  const bitmap = new BinaryBitmap(
    new HybridBinarizer(source),
  );

  const hints = new Map();

  hints.set(
    DecodeHintType.POSSIBLE_FORMATS,
    [BarcodeFormat.CODE_128],
  );

  hints.set(DecodeHintType.TRY_HARDER, true);

  const reader = new MultiFormatReader();
  reader.setHints(hints);

  try {
    return reader.decode(bitmap).getText().trim();
  } finally {
    reader.reset();
  }
}

// ============================================================
// ROLL NUMBER VALIDATION
// ============================================================

function isValidRollNumber(value: string): boolean {
  return /^25EV(?:00[1-9]|0[1-5][0-9]|06[0-3])$/.test(value);
}

// ============================================================
// MAIN EDGE FUNCTION
// ============================================================

Deno.serve(async (req: Request): Promise<Response> => {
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
    if (
      !SUPABASE_URL ||
      !SERVICE_ROLE_KEY ||
      !DECODER_SECRET
    ) {
      console.error("Required decoder environment variables are missing.");

      return response(500, {
        success: false,
        message: "Decoder configuration is incomplete.",
      });
    }

    // Verify decoder secret.
    const suppliedSecret =
      req.headers.get("x-decoder-secret") ?? "";

    if (!safeEqual(suppliedSecret, DECODER_SECRET)) {
      return response(401, {
        success: false,
        message: "Unauthorized decoder request.",
      });
    }

    // Read request.
    let body: { scanId?: string };

    try {
      body = await req.json();
    } catch {
      return response(400, {
        success: false,
        message: "Invalid JSON request body.",
      });
    }

    const scanId = body.scanId?.trim();

    if (!scanId || scanId.length > 120) {
      return response(400, {
        success: false,
        message: "A valid scanId is required.",
      });
    }

    // Find scan record.
    const { data: scan, error: scanError } = await supabase
      .from("barcode_scans")
      .select(
        "id, scan_id, image_path, device_id, decoding_status, processing_status, approval_status, student_id",
      )
      .eq("scan_id", scanId)
      .maybeSingle();

    if (scanError) {
      console.error("Scan lookup failed:", scanError.message);

      return response(500, {
        success: false,
        message: "Could not retrieve barcode scan.",
      });
    }

    if (!scan) {
      return response(404, {
        success: false,
        message: "Barcode scan record not found.",
      });
    }

    // Idempotency: never overwrite a completed or approved scan.
    if (scan.decoding_status === "Student verified") {
      return response(200, {
        success: true,
        scanId,
        decoding_status: "Student verified",
        processing_status: scan.processing_status,
        message: "This scan has already been verified.",
      });
    }

    if (
      scan.approval_status !== "Pending" ||
      scan.decoding_status !== "Image received"
    ) {
      return response(409, {
        success: false,
        scanId,
        decoding_status: scan.decoding_status,
        message: "This scan is not waiting for decoding.",
      });
    }

    // Download original image from private storage.
    const { data: imageFile, error: downloadError } =
      await supabase.storage
        .from(BUCKET)
        .download(scan.image_path);

    if (downloadError || !imageFile) {
      console.error(
        "Image download failed:",
        downloadError?.message,
      );

      return response(500, {
        success: false,
        message: "Could not download barcode image.",
      });
    }

    if (imageFile.size > MAX_IMAGE_BYTES) {
      return response(422, {
        success: false,
        message: "Image exceeds the 6 MB limit.",
      });
    }

    const imageBytes = new Uint8Array(
      await imageFile.arrayBuffer(),
    );

    // Decode image.
    const image = decodeImage(imageBytes);

    console.log(
      `Image loaded: ${image.width}x${image.height}`,
    );

    // Genuine Code 128 decoding.
    let decodedText: string;

    try {
      decodedText = tryDecode(
        image.rgba,
        image.width,
        image.height,
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.name === "NotFoundException"
      ) {
        await supabase
          .from("barcode_scans")
          .update({
            decoding_status: "Invalid barcode",
            processing_status: "Barcode could not be decoded",
            error_message: "No readable Code 128 barcode was detected.",
            raw_metadata: {
              image_width: image.width,
              image_height: image.height,
              decoder: "ZXing Code 128",
            },
          })
          .eq("id", scan.id)
          .eq("decoding_status", "Image received");

        return response(422, {
          success: false,
          scanId,
          decoding_status: "Invalid barcode",
          message: "No readable Code 128 barcode was detected.",
          retryable: false,
        });
      }

      throw error;
    }

    console.log("Barcode decoded successfully.");

    // Validate roll number format.
    if (!isValidRollNumber(decodedText)) {
      await supabase
        .from("barcode_scans")
        .update({
          decoding_status: "Invalid barcode",
          processing_status: "Invalid roll number",
          error_message: "Decoded value is not a valid AttendEdge roll number.",
          raw_metadata: {
            decoded_value: decodedText,
            decoder: "ZXing Code 128",
          },
        })
        .eq("id", scan.id)
        .eq("decoding_status", "Image received");

      return response(422, {
        success: false,
        scanId,
        decoding_status: "Invalid barcode",
        message: "The decoded barcode does not contain a valid roll number.",
      });
    }

    // Verify student against the real database.
    const { data: student, error: studentError } = await supabase
      .from("students")
      .select("id, roll_number, full_name, is_active")
      .eq("roll_number", decodedText)
      .maybeSingle();

    if (studentError) {
      console.error("Student lookup failed:", studentError.message);

      return response(500, {
        success: false,
        message: "Student verification failed.",
      });
    }

    if (!student || !student.is_active) {
      await supabase
        .from("barcode_scans")
        .update({
          decoding_status: "Invalid barcode",
          processing_status: "Unknown or inactive student",
          error_message: "No active student matches the decoded roll number.",
          raw_metadata: {
            decoded_roll_number: decodedText,
            decoder: "ZXing Code 128",
          },
        })
        .eq("id", scan.id)
        .eq("decoding_status", "Image received");

      return response(404, {
        success: false,
        scanId,
        decoding_status: "Invalid barcode",
        message: "Student not found or inactive.",
      });
    }

    // Update barcode scan.
    // Attendance is NOT recorded here.
    const { data: updatedScan, error: updateError } =
      await supabase
        .from("barcode_scans")
        .update({
          student_id: student.id,
          roll_number: student.roll_number,
          student_name: student.full_name,
          decoding_status: "Student verified",
          processing_status: "Awaiting faculty approval",
          error_message: null,
          raw_metadata: {
            decoded_roll_number: decodedText,
            barcode_format: "Code 128",
            image_width: image.width,
            image_height: image.height,
            decoder: "ZXing Code 128",
            verified: true,
          },
        })
        .eq("id", scan.id)
        .eq("decoding_status", "Image received")
        .eq("approval_status", "Pending")
        .select("id")
        .maybeSingle();

    if (updateError) {
      console.error("Scan update failed:", updateError.message);

      return response(500, {
        success: false,
        message: "Could not save verified student information.",
      });
    }

    if (!updatedScan) {
      return response(409, {
        success: false,
        message: "Scan was changed by another request. Please check its current status.",
      });
    }

    console.log(
      `Student verified for scan ${scanId}.`,
    );

    return response(200, {
      success: true,
      scanId,
      roll_number: student.roll_number,
      student_name: student.full_name,
      decoding_status: "Student verified",
      processing_status: "Awaiting faculty approval",
      attendance_recorded: false,
      message: "Barcode decoded and student verified successfully.",
    });

  } catch (error) {
    console.error(
      "Barcode decoder error:",
      error instanceof Error ? error.message : String(error),
    );

    return response(500, {
      success: false,
      message: "Barcode decoder encountered an internal error.",
    });
  }
});
