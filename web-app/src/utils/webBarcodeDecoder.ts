// Browser-only Code 128 Barcode Image Decoder
// Runs entirely in the web browser using HTML5 Canvas + BarcodeDetector (if available)
// with a fast, tiered pure-TypeScript Code 128 (Sets A/B/C, Mod-103 verified) scanline decoder.

const CODE128_PATTERNS: number[][] = [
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

let cachedBarcodeDetector: any = undefined;

function getBarcodeDetector(): any | null {
  if (cachedBarcodeDetector !== undefined) return cachedBarcodeDetector;
  if (typeof window !== "undefined" && "BarcodeDetector" in window) {
    try {
      cachedBarcodeDetector = new (window as any).BarcodeDetector({ formats: ["code_128"] });
      return cachedBarcodeDetector;
    } catch {
      cachedBarcodeDetector = null;
      return null;
    }
  }
  cachedBarcodeDetector = null;
  return null;
}

function matchCode128Pattern(runs: number[], offset: number): number {
  let total = 0;
  for (let i = 0; i < 6; i++) total += runs[offset + i];
  if (total <= 0) return -1;

  const invTotal11 = 11 / total;
  let bestCode = -1;
  let bestVariance = Infinity;
  for (let code = 0; code <= 105; code++) {
    const pattern = CODE128_PATTERNS[code];
    let variance = 0;
    let valid = true;
    for (let i = 0; i < 6; i++) {
      const scaled = runs[offset + i] * invTotal11;
      const diff = Math.abs(scaled - pattern[i]);
      if (diff > 0.9) {
        valid = false;
        break;
      }
      variance += diff * diff;
    }
    if (valid && variance < bestVariance && variance / 6 < 0.65) {
      bestVariance = variance;
      bestCode = code;
    }
  }
  return bestCode;
}

function isStopPattern(runs: number[], offset: number): boolean {
  let total = 0;
  for (let i = 0; i < 7; i++) total += runs[offset + i];
  if (total <= 0) return false;
  const invTotal13 = 13 / total;
  const stop = CODE128_PATTERNS[STOP_CODE];
  for (let i = 0; i < 7; i++) {
    const scaled = runs[offset + i] * invTotal13;
    if (Math.abs(scaled - stop[i]) > 0.9) return false;
  }
  return true;
}

function decodeRunSequence(runs: number[]): string | null {
  for (let startIdx = 0; startIdx + 13 < runs.length; startIdx += 2) {
    const startCode = matchCode128Pattern(runs, startIdx);
    if (startCode !== START_A && startCode !== START_B && startCode !== START_C) continue;

    const codes: number[] = [startCode];
    let pos = startIdx + 6;
    let foundStop = false;

    while (pos + 6 < runs.length) {
      if (pos + 7 <= runs.length && isStopPattern(runs, pos)) {
        foundStop = true;
        break;
      }
      const nextCode = matchCode128Pattern(runs, pos);
      if (nextCode < 0 || nextCode > 105) break;
      codes.push(nextCode);
      pos += 6;
    }

    if (!foundStop || codes.length < 3) continue;

    const checkDigit = codes[codes.length - 1];
    const dataCodes = codes.slice(0, -1);
    let checksum = dataCodes[0];
    for (let i = 1; i < dataCodes.length; i++) checksum += i * dataCodes[i];
    if (checksum % 103 !== checkDigit) continue;

    let codeSet: "A" | "B" | "C" = startCode === START_A ? "A" : startCode === START_B ? "B" : "C";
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
      if (code === 99) { codeSet = "C"; continue; }
      if (code === 100 && codeSet === "A") { codeSet = "B"; continue; }
      if (code === 101 && codeSet === "B") { codeSet = "A"; continue; }
      if (code === 98) { shiftNext = true; continue; }
      if (code >= 96) continue;

      const activeSet = shiftNext ? (codeSet === "A" ? "B" : "A") : codeSet;
      shiftNext = false;
      output += activeSet === "A"
        ? (code < 64 ? String.fromCharCode(code + 32) : String.fromCharCode(code - 64))
        : String.fromCharCode(code + 32);
    }

    if (output.length > 0) return output;
  }
  return null;
}

/**
 * Sub-pixel run-length extraction using linear interpolation at threshold crossings.
 * Supports both normal (dark-on-light) and inverted (light-on-dark) polarity,
 * plus optional local adaptive thresholding for uneven lighting.
 */
function scanlineToRunsSubpixel(
  line: Float32Array,
  len: number,
  reverse: boolean,
  invert: boolean,
  adaptive: boolean
): number[] {
  if (len < 40) return [];

  let minVal = 255;
  let maxVal = 0;
  for (let i = 0; i < len; i++) {
    const v = line[i];
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  // Allow low-contrast frames (diff >= 12) while rejecting blank/flat rows
  if (maxVal - minVal < 12) return [];

  const globalThreshold = (minVal + maxVal) * 0.5;
  let prefix: Float32Array | null = null;
  const winRadius = Math.max(10, Math.min(32, Math.floor(len / 18)));

  if (adaptive) {
    prefix = new Float32Array(len + 1);
    for (let i = 0; i < len; i++) {
      prefix[i + 1] = prefix[i] + line[i];
    }
  }

  const getVal = (idx: number): number => {
    const raw = line[reverse ? len - 1 - idx : idx];
    return invert ? 255 - raw : raw;
  };

  const getThresh = (idx: number): number => {
    if (!prefix) return invert ? 255 - globalThreshold : globalThreshold;
    const rawIdx = reverse ? len - 1 - idx : idx;
    const lo = Math.max(0, rawIdx - winRadius);
    const hi = Math.min(len - 1, rawIdx + winRadius);
    const localMean = (prefix[hi + 1] - prefix[lo]) / (hi - lo + 1);
    return invert ? 255 - localMean : localMean;
  };

  const runs: number[] = [];
  let inDark = false;
  let prevEdge = 0;
  let prevDiff = getVal(0) - getThresh(0);

  for (let i = 1; i < len; i++) {
    const diff = getVal(i) - getThresh(i);
    const isDark = diff < 0;

    if (runs.length === 0 && !inDark) {
      if (isDark) {
        const denom = prevDiff - diff;
        const frac = Math.abs(denom) > 1e-4 ? prevDiff / denom : 0.5;
        prevEdge = (i - 1) + Math.max(0, Math.min(1, frac));
        inDark = true;
      }
    } else if (isDark !== inDark) {
      const denom = prevDiff - diff;
      const frac = Math.abs(denom) > 1e-4 ? prevDiff / denom : 0.5;
      const edge = (i - 1) + Math.max(0, Math.min(1, frac));
      const runLen = edge - prevEdge;
      if (runLen > 0.25) {
        runs.push(runLen);
        prevEdge = edge;
        inDark = isDark;
      }
    }
    prevDiff = diff;
  }

  if (inDark && len - prevEdge > 0.25) {
    runs.push(len - prevEdge);
  }
  return runs;
}

function tryDecodeLine(
  line: Float32Array,
  len: number,
  invert: boolean,
  adaptive: boolean
): string | null {
  for (const reverse of [false, true]) {
    const runs = scanlineToRunsSubpixel(line, len, reverse, invert, adaptive);
    if (runs.length >= 20) {
      const decoded = decodeRunSequence(runs);
      if (decoded) return decoded.trim().toUpperCase();
    }
  }
  return null;
}

function extractHorizontalRow(
  rgba: Uint8ClampedArray,
  width: number,
  y: number,
  out: Float32Array
): void {
  const rowStart = y * width * 4;
  for (let x = 0, p = rowStart; x < width; x++, p += 4) {
    out[x] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }
}

function extractAngledLine(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  angleDeg: number,
  out: Float32Array
): number {
  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const halfSpan = Math.floor(Math.hypot(width, height) * 0.5);

  let count = 0;
  for (let s = -halfSpan; s <= halfSpan && count < out.length; s++) {
    const x = Math.round(cx + s * cosA);
    const y = Math.round(cy + s * sinA);
    if (x < 0 || x >= width || y < 0 || y >= height) continue;
    const p = (y * width + x) * 4;
    out[count++] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }
  return count;
}

export function decodeCode128FromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): string | null {
  if (rgba.length !== width * height * 4 || width < 40 || height < 10) return null;

  const rowBuf = new Float32Array(width);
  const rowStep = Math.max(1, Math.floor(height / 32));
  const mid = Math.floor(height / 2);
  const candidateRows = [mid];
  for (let offset = rowStep; offset < height / 2; offset += rowStep) {
    if (mid - offset >= 0) candidateRows.push(mid - offset);
    if (mid + offset < height) candidateRows.push(mid + offset);
  }

  // Tier 1: Fast center-out horizontal scanlines (normal polarity, global threshold, sub-pixel edges)
  for (const y of candidateRows) {
    extractHorizontalRow(rgba, width, y, rowBuf);
    const hit = tryDecodeLine(rowBuf, width, false, false);
    if (hit) return hit;
  }

  // Tier 2: Selective adaptive thresholding + inverted polarity on horizontal scanlines
  for (let idx = 0; idx < candidateRows.length; idx += 2) {
    extractHorizontalRow(rgba, width, candidateRows[idx], rowBuf);
    const adaptiveHit = tryDecodeLine(rowBuf, width, false, true);
    if (adaptiveHit) return adaptiveHit;
    const invertedHit = tryDecodeLine(rowBuf, width, true, true);
    if (invertedHit) return invertedHit;
  }

  // Tier 3: Angled scanlines across center ROI for rotated barcodes (+-5, +-10, +-15, +-20, 90 deg)
  const maxDiag = Math.ceil(Math.hypot(width, height)) + 2;
  const diagBuf = new Float32Array(maxDiag);
  const angles = [-10, 10, -5, 5, -15, 15, -20, 20, 90];
  const yOffsets = [0, -Math.floor(height * 0.15), Math.floor(height * 0.15)];
  const cx = width * 0.5;

  for (const angle of angles) {
    for (const dy of yOffsets) {
      const cy = height * 0.5 + dy;
      const len = extractAngledLine(rgba, width, height, cx, cy, angle, diagBuf);
      if (len < 40) continue;
      const hit = tryDecodeLine(diagBuf, len, false, false)
        || tryDecodeLine(diagBuf, len, false, true)
        || tryDecodeLine(diagBuf, len, true, true);
      if (hit) return hit;
    }
  }

  return null;
}

/**
 * Decodes a Code 128 barcode directly from an HTML5 Canvas element.
 * Shared by both image-URL decoding and live camera video frame capture.
 */
export async function decodeBarcodeFromCanvas(canvas: HTMLCanvasElement): Promise<string | null> {
  const ctx = canvas.getContext("2d");
  if (!ctx || !canvas.width || !canvas.height) return null;

  // 1. Try cached native browser BarcodeDetector API if supported (Chrome/Edge)
  const detector = getBarcodeDetector();
  if (detector) {
    try {
      const results = await detector.detect(canvas);
      const text = results?.[0]?.rawValue?.trim();
      if (text) return text.toUpperCase();
    } catch {
      // Fall through to pure-TS Code 128 decoder
    }
  }

  // 2. Pure-TS Code 128 scanline decoder from RGBA pixel data
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return decodeCode128FromRgba(imageData.data, canvas.width, canvas.height);
}

/**
 * Loads an image URL in the browser and decodes its Code 128 barcode.
 * Uses native BarcodeDetector (if available) and pure-TS Code 128 scanline decoding.
 */
export async function decodeBarcodeFromImageUrl(imageUrl: string): Promise<string | null> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Failed to load barcode image for decoding."));
    el.src = imageUrl;
  });

  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (!width || !height) return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, width, height);
  return decodeBarcodeFromCanvas(canvas);
}
