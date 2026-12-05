// Pure TypeScript utilities for RGB565 -> 24-bit BMP conversion,
// grayscale luminance extraction, and genuine Code 128 (Sets A/B/C) barcode decoding.
// Compatible with both Deno (Supabase Edge Functions) and Node.js (test runner).

// Official Code 128 bar/space module widths for symbols 0..106.
// Symbols 0..105 have 6 elements (bar, space, bar, space, bar, space) summing to 11.
// Symbol 106 (STOP) has 7 elements summing to 13.
export const CODE128_PATTERNS: number[][] = [
  [2,1,2,2,2,2], [2,2,2,1,2,2], [2,2,2,2,2,1], [1,2,1,2,2,3], [1,2,1,3,2,2],
  [1,3,1,2,2,2], [1,2,2,2,1,3], [1,2,2,3,1,2], [1,3,2,2,1,2], [2,2,1,2,1,3],
  [2,2,1,3,1,2], [2,3,1,2,1,2], [1,1,2,2,3,2], [1,2,2,1,3,2], [1,2,2,2,3,1],
  [1,1,3,2,2,2], [1,2,3,1,2,2], [1,2,3,2,2,1], [2,2,3,2,1,1], [2,2,1,1,3,2],
  [2,2,1,2,3,1], [2,1,3,2,1,2], [2,2,3,1,1,2], [3,1,2,1,3,1], [3,1,1,2,2,2],
  [3,2,1,1,2,2], [3,2,1,2,2,1], [3,1,2,2,1,2], [3,2,2,1,1,2], [3,2,2,2,1,1],
  [2,1,2,1,2,3], [2,1,2,3,2,1], [2,3,2,1,2,1], [1,1,1,3,2,3], [1,3,1,1,2,3],
  [1,3,1,3,2,1], [1,1,2,3,1,3], [1,3,2,1,1,3], [1,3,2,3,1,1], [2,1,1,3,1,3],
  [2,3,1,1,1,3], [2,3,1,3,1,1], [1,1,2,1,3,3], [1,1,2,3,3,1], [1,3,2,1,3,1],
  [1,1,3,1,2,3], [1,1,3,3,2,1], [1,3,3,1,2,1], [3,1,3,1,2,1], [2,1,1,3,3,1],
  [2,3,1,1,3,1], [2,1,3,1,1,3], [2,1,3,3,1,1], [2,1,3,1,3,1], [3,1,1,1,2,3],
  [3,1,1,3,2,1], [3,3,1,1,2,1], [3,1,2,1,1,3], [3,1,2,3,1,1], [3,3,2,1,1,1],
  [3,1,4,1,1,1], [2,2,1,4,1,1], [4,3,1,1,1,1], [1,1,1,2,2,4], [1,1,1,4,2,2],
  [1,2,1,1,2,4], [1,2,1,4,2,1], [1,4,1,1,2,2], [1,4,1,2,2,1], [1,1,2,2,1,4],
  [1,1,2,4,1,2], [1,2,2,1,1,4], [1,2,2,4,1,1], [1,4,2,1,1,2], [1,4,2,2,1,1],
  [2,4,1,2,1,1], [2,2,1,1,1,4], [4,1,3,1,1,1], [2,4,1,1,1,2], [1,3,4,1,1,1],
  [1,1,1,2,4,2], [1,2,1,1,4,2], [1,2,1,2,4,1], [1,1,4,2,1,2], [1,2,4,1,1,2],
  [1,2,4,2,1,1], [4,1,1,2,1,2], [4,2,1,1,1,2], [4,2,1,2,1,1], [2,1,2,1,4,1],
  [2,1,4,1,2,1], [4,1,2,1,2,1], [1,1,1,1,4,3], [1,1,1,3,4,1], [1,3,1,1,4,1],
  [1,1,4,1,1,3], [1,1,4,3,1,1], [4,1,1,1,1,3], [4,1,1,3,1,1], [1,1,3,1,4,1],
  [1,1,4,1,3,1], [3,1,1,1,4,1], [4,1,1,1,3,1], [2,1,1,4,1,2], [2,1,1,2,1,4],
  [2,1,1,2,3,2], [2,3,3,1,1,1,2],
];

const START_A = 103;
const START_B = 104;
const START_C = 105;
const STOP_CODE = 106;

export interface Rgb565ConversionResult {
  bmpBytes: Uint8Array;
  grayscale: Uint8Array;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Converts raw RGB565 pixel bytes (default OV2640 big-endian) into:
 * - A lossless 24-bit Windows BMP file (for storage & browser preview)
 * - An 8-bit grayscale luminance buffer (for Code 128 barcode decoding)
 * - An RGBA buffer (for ZXing RGBLuminanceSource)
 */
export function convertRgb565ToBmpAndGrayscale(
  rgb565: Uint8Array,
  width: number,
  height: number,
  endianness: "be" | "le" = "be"
): Rgb565ConversionResult {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid image dimensions: ${width}x${height}`);
  }
  const expectedLength = width * height * 2;
  if (rgb565.length !== expectedLength) {
    throw new Error(
      `RGB565 buffer length mismatch: expected ${expectedLength} bytes for ${width}x${height}, got ${rgb565.length}`
    );
  }

  const rowStride = Math.ceil((width * 3) / 4) * 4;
  const pixelArraySize = rowStride * height;
  const fileSize = 54 + pixelArraySize;
  const bmpBytes = new Uint8Array(fileSize);
  const view = new DataView(bmpBytes.buffer);

  // BMP File Header (14 bytes)
  bmpBytes[0] = 0x42; // 'B'
  bmpBytes[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true); // Pixel data offset

  // DIB Header (BITMAPINFOHEADER, 40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // Positive = bottom-up
  view.setUint16(26, 1, true); // Planes
  view.setUint16(28, 24, true); // Bits per pixel (24-bit RGB)
  view.setUint32(30, 0, true); // BI_RGB (uncompressed)
  view.setUint32(34, pixelArraySize, true);
  view.setInt32(38, 2835, true); // 72 DPI
  view.setInt32(42, 2835, true);

  const grayscale = new Uint8Array(width * height);
  const rgba = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    const bmpRowOffset = 54 + (height - 1 - y) * rowStride;
    for (let x = 0; x < width; x++) {
      const srcIdx = (y * width + x) * 2;
      const pixel =
        endianness === "le"
          ? rgb565[srcIdx] | (rgb565[srcIdx + 1] << 8)
          : (rgb565[srcIdx] << 8) | rgb565[srcIdx + 1];

      const r5 = (pixel >> 11) & 0x1f;
      const g6 = (pixel >> 5) & 0x3f;
      const b5 = pixel & 0x1f;

      const r = (r5 << 3) | (r5 >> 2);
      const g = (g6 << 2) | (g6 >> 4);
      const b = (b5 << 3) | (b5 >> 2);

      // BMP stores BGR
      const dstIdx = bmpRowOffset + x * 3;
      bmpBytes[dstIdx] = b;
      bmpBytes[dstIdx + 1] = g;
      bmpBytes[dstIdx + 2] = r;

      const grayIdx = y * width + x;
      grayscale[grayIdx] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);

      const rgbaIdx = grayIdx * 4;
      rgba[rgbaIdx] = r;
      rgba[rgbaIdx + 1] = g;
      rgba[rgbaIdx + 2] = b;
      rgba[rgbaIdx + 3] = 255;
    }
  }

  return { bmpBytes, grayscale, rgba, width, height };
}

/**
 * Matches a 6-element run-length slice against Code 128 patterns 0..105.
 */
function matchCode128Pattern(runs: number[]): number {
  let total = 0;
  for (let i = 0; i < 6; i++) total += runs[i];
  if (total <= 0) return -1;

  let bestCode = -1;
  let bestVariance = Infinity;
  const maxVariance = 0.55;
  const maxIndividualVariance = 0.8;

  for (let code = 0; code <= 105; code++) {
    const pattern = CODE128_PATTERNS[code];
    let variance = 0;
    let valid = true;
    for (let i = 0; i < 6; i++) {
      const scaled = (runs[i] * 11) / total;
      const diff = Math.abs(scaled - pattern[i]);
      if (diff > maxIndividualVariance) {
        valid = false;
        break;
      }
      variance += diff * diff;
    }
    if (valid && variance < bestVariance && variance / 6 < maxVariance) {
      bestVariance = variance;
      bestCode = code;
    }
  }
  return bestCode;
}

function isStopPattern(runs: number[]): boolean {
  let total = 0;
  for (let i = 0; i < 7; i++) total += runs[i];
  if (total <= 0) return false;
  const stop = CODE128_PATTERNS[STOP_CODE];
  for (let i = 0; i < 7; i++) {
    const scaled = (runs[i] * 13) / total;
    if (Math.abs(scaled - stop[i]) > 0.85) return false;
  }
  return true;
}

/**
 * Decodes a sequence of run-lengths (starting on a dark bar) as Code 128.
 */
function decodeRunSequence(runs: number[]): string | null {
  for (let startIdx = 0; startIdx + 13 < runs.length; startIdx += 2) {
    const startCode = matchCode128Pattern(runs.slice(startIdx, startIdx + 6));
    if (startCode !== START_A && startCode !== START_B && startCode !== START_C) {
      continue;
    }

    const codes: number[] = [startCode];
    let pos = startIdx + 6;
    let foundStop = false;

    while (pos + 6 < runs.length) {
      if (pos + 7 <= runs.length && isStopPattern(runs.slice(pos, pos + 7))) {
        foundStop = true;
        break;
      }
      const nextCode = matchCode128Pattern(runs.slice(pos, pos + 6));
      if (nextCode < 0 || nextCode > 105) break;
      codes.push(nextCode);
      pos += 6;
    }

    if (!foundStop || codes.length < 3) continue;

    // Verify Mod-103 checksum (last code before STOP is checksum)
    const checkDigit = codes[codes.length - 1];
    const dataCodes = codes.slice(0, -1);
    let checksum = dataCodes[0];
    for (let i = 1; i < dataCodes.length; i++) {
      checksum += i * dataCodes[i];
    }
    if (checksum % 103 !== checkDigit) continue;

    // Translate Code 128 symbols to ASCII string
    let codeSet: "A" | "B" | "C" =
      startCode === START_A ? "A" : startCode === START_B ? "B" : "C";
    let output = "";
    let shiftNext = false;

    for (let i = 1; i < dataCodes.length; i++) {
      const code = dataCodes[i];
      if (codeSet === "C") {
        if (code === 100) codeSet = "B";
        else if (code === 101) codeSet = "A";
        else if (code < 100) output += code.toString().padStart(2, "0");
        continue;
      }

      if (code === 99) {
        codeSet = "C";
        continue;
      }
      if (code === 100 && codeSet === "A") {
        codeSet = "B";
        continue;
      }
      if (code === 101 && codeSet === "B") {
        codeSet = "A";
        continue;
      }
      if (code === 98) {
        shiftNext = true;
        continue;
      }
      if (code >= 96) continue; // FNC1-4

      const activeSet = shiftNext ? (codeSet === "A" ? "B" : "A") : codeSet;
      shiftNext = false;

      if (activeSet === "A") {
        output += code < 64 ? String.fromCharCode(code + 32) : String.fromCharCode(code - 64);
      } else {
        output += String.fromCharCode(code + 32);
      }
    }

    if (output.length > 0) return output;
  }

  return null;
}

/**
 * Computes Otsu threshold for a 1D grayscale scanline and extracts alternating dark/light run lengths.
 */
function scanlineToRuns(line: Uint8Array, reverse: boolean): number[] {
  const len = line.length;
  let minVal = 255;
  let maxVal = 0;
  for (let i = 0; i < len; i++) {
    if (line[i] < minVal) minVal = line[i];
    if (line[i] > maxVal) maxVal = line[i];
  }
  if (maxVal - minVal < 25) return [];

  const threshold = Math.round((minVal + maxVal) / 2);
  const runs: number[] = [];
  let inDark = false;
  let currentRun = 0;

  for (let i = 0; i < len; i++) {
    const val = line[reverse ? len - 1 - i : i];
    const isDark = val < threshold;
    if (runs.length === 0 && !inDark) {
      if (!isDark) continue; // Wait for first dark bar
      inDark = true;
      currentRun = 1;
    } else if (isDark === inDark) {
      currentRun++;
    } else {
      runs.push(currentRun);
      inDark = isDark;
      currentRun = 1;
    }
  }
  if (currentRun > 0 && runs.length > 0) runs.push(currentRun);
  return runs;
}

/**
 * Genuine Code 128 decoder operating across multiple horizontal scanlines (forward & reversed).
 */
export function decodeCode128FromGrayscale(
  grayscale: Uint8Array,
  width: number,
  height: number
): string | null {
  if (grayscale.length !== width * height || width < 40 || height < 10) {
    return null;
  }

  const rowStep = Math.max(1, Math.floor(height / 32));
  const candidateRows: number[] = [];
  // Prioritize middle rows where barcode typically sits, then sweep outward
  const mid = Math.floor(height / 2);
  candidateRows.push(mid);
  for (let offset = rowStep; offset < height / 2; offset += rowStep) {
    if (mid - offset >= 0) candidateRows.push(mid - offset);
    if (mid + offset < height) candidateRows.push(mid + offset);
  }

  for (const y of candidateRows) {
    const rowSlice = grayscale.subarray(y * width, (y + 1) * width);
    for (const reverse of [false, true]) {
      const runs = scanlineToRuns(rowSlice, reverse);
      if (runs.length >= 20) {
        const decoded = decodeRunSequence(runs);
        if (decoded) return decoded;
      }
    }
  }

  return null;
}

/**
 * Encodes a string into Code 128B (used in unit tests to generate genuine RGB565 test barcodes).
 */
export function encodeCode128B(text: string): number[] {
  const symbols: number[] = [START_B];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i) - 32;
    if (code < 0 || code > 95) {
      throw new Error(`Unsupported character for Code 128B: ${text[i]}`);
    }
    symbols.push(code);
  }
  let checksum = symbols[0];
  for (let i = 1; i < symbols.length; i++) {
    checksum += i * symbols[i];
  }
  symbols.push(checksum % 103);
  symbols.push(STOP_CODE);

  const modules: number[] = [];
  for (const sym of symbols) {
    const pat = CODE128_PATTERNS[sym];
    for (let i = 0; i < pat.length; i++) {
      const isBar = i % 2 === 0 ? 1 : 0;
      for (let w = 0; w < pat[i]; w++) modules.push(isBar);
    }
  }
  return modules;
}
