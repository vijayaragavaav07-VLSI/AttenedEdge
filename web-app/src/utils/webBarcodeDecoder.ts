// Browser-only Code 128 Barcode Image Decoder
// Runs entirely in the web browser using HTML5 Canvas + BarcodeDetector (if available)
// with a pure-TypeScript Code 128 (Sets A/B/C, Mod-103 verified) scanline decoder fallback.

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

function matchCode128Pattern(runs: number[]): number {
  let total = 0;
  for (let i = 0; i < 6; i++) total += runs[i];
  if (total <= 0) return -1;

  let bestCode = -1;
  let bestVariance = Infinity;
  for (let code = 0; code <= 105; code++) {
    const pattern = CODE128_PATTERNS[code];
    let variance = 0;
    let valid = true;
    for (let i = 0; i < 6; i++) {
      const scaled = (runs[i] * 11) / total;
      const diff = Math.abs(scaled - pattern[i]);
      if (diff > 0.85) {
        valid = false;
        break;
      }
      variance += diff * diff;
    }
    if (valid && variance < bestVariance && variance / 6 < 0.6) {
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

function decodeRunSequence(runs: number[]): string | null {
  for (let startIdx = 0; startIdx + 13 < runs.length; startIdx += 2) {
    const startCode = matchCode128Pattern(runs.slice(startIdx, startIdx + 6));
    if (startCode !== START_A && startCode !== START_B && startCode !== START_C) continue;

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
    const isDark = line[reverse ? len - 1 - i : i] < threshold;
    if (runs.length === 0 && !inDark) {
      if (!isDark) continue;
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

export function decodeCode128FromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): string | null {
  if (rgba.length !== width * height * 4 || width < 40 || height < 10) return null;

  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
  }

  const rowStep = Math.max(1, Math.floor(height / 40));
  const mid = Math.floor(height / 2);
  const candidateRows = [mid];
  for (let offset = rowStep; offset < height / 2; offset += rowStep) {
    if (mid - offset >= 0) candidateRows.push(mid - offset);
    if (mid + offset < height) candidateRows.push(mid + offset);
  }

  for (const y of candidateRows) {
    const rowSlice = gray.subarray(y * width, (y + 1) * width);
    for (const reverse of [false, true]) {
      const runs = scanlineToRuns(rowSlice, reverse);
      if (runs.length >= 20) {
        const decoded = decodeRunSequence(runs);
        if (decoded) return decoded.trim().toUpperCase();
      }
    }
  }
  return null;
}

/**
 * Decodes a Code 128 barcode directly from an HTML5 Canvas element.
 * Shared by both image-URL decoding and live laptop camera video frame capture.
 */
export async function decodeBarcodeFromCanvas(canvas: HTMLCanvasElement): Promise<string | null> {
  const ctx = canvas.getContext("2d");
  if (!ctx || !canvas.width || !canvas.height) return null;

  // 1. Try native browser BarcodeDetector API if supported (Chrome/Edge)
  if (typeof window !== "undefined" && "BarcodeDetector" in window) {
    try {
      const detector = new (window as any).BarcodeDetector({ formats: ["code_128"] });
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
