import { decodeCode128FromRgba } from "../src/utils/webBarcodeDecoder.ts";

// Code 128 patterns (0..106) for generating genuine synthetic test barcodes
const CODE128_PATTERNS = [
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

function encodeCode128B(text) {
  const codes = [104]; // Start B
  for (let i = 0; i < text.length; i++) {
    codes.push(text.charCodeAt(i) - 32);
  }
  let checksum = codes[0];
  for (let i = 1; i < codes.length; i++) checksum += i * codes[i];
  codes.push(checksum % 103);
  codes.push(106); // Stop
  return codes;
}

function encodeCode128C(digits) {
  const codes = [105]; // Start C
  for (let i = 0; i < digits.length; i += 2) {
    codes.push(parseInt(digits.slice(i, i + 2), 10));
  }
  let checksum = codes[0];
  for (let i = 1; i < codes.length; i++) checksum += i * codes[i];
  codes.push(checksum % 103);
  codes.push(106); // Stop
  return codes;
}

function codesToModules(codes) {
  const modules = [];
  for (const code of codes) {
    const pat = CODE128_PATTERNS[code];
    for (let i = 0; i < pat.length; i++) {
      const isBar = i % 2 === 0;
      for (let m = 0; m < pat[i]; m++) modules.push(isBar ? 1 : 0);
    }
  }
  return modules;
}

function renderBarcodeRgba({
  text,
  codeSet = "B",
  width = 320,
  height = 240,
  moduleWidth = 2.0,
  barHeight = 70,
  fg = 15,
  bg = 245,
  angleDeg = 0,
  gradient = 0,
  blur = false,
  noise = 0,
}) {
  const codes = codeSet === "C" ? encodeCode128C(text) : encodeCode128B(text);
  const modules = codesToModules(codes);
  const totalBarWidth = modules.length * moduleWidth;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const cx = width / 2;
  const cy = height / 2;
  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  // Deterministic pseudo-random for reproducible noise
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const rx = dx * cosA + dy * sinA;
      const ry = -dx * sinA + dy * cosA;

      let val = bg;
      if (Math.abs(ry) <= barHeight / 2) {
        const bx = rx + totalBarWidth / 2;
        const mIdx = bx / moduleWidth;
        if (mIdx >= 0 && mIdx < modules.length) {
          const i0 = Math.floor(mIdx);
          if (blur) {
            const frac = mIdx - i0;
            const m1 = modules[i0];
            const m2 = modules[Math.min(modules.length - 1, i0 + 1)];
            const b = m1 * (1 - frac * 0.4) + m2 * (frac * 0.4);
            val = bg + (fg - bg) * b;
          } else {
            val = modules[i0] ? fg : bg;
          }
        }
      }

      if (gradient !== 0) {
        const gShift = ((x / width) - 0.5) * gradient;
        val += gShift;
      }
      if (noise > 0) {
        val += (rand() - 0.5) * 2 * noise;
      }

      const c = Math.max(0, Math.min(255, Math.round(val)));
      const p = (y * width + x) * 4;
      rgba[p] = c;
      rgba[p + 1] = c;
      rgba[p + 2] = c;
      rgba[p + 3] = 255;
    }
  }
  return { rgba, width, height };
}

const cases = [
  { name: "Standard 320x240 (25EV001, 2px)", opts: { text: "25EV001", width: 320, height: 240, moduleWidth: 2.0 } },
  { name: "Standard 640x480 (25EV057, 2.5px)", opts: { text: "25EV057", width: 640, height: 480, moduleWidth: 2.5 } },
  { name: "Large 1280x720 (25EV063, 4px)", opts: { text: "25EV063", width: 1280, height: 720, moduleWidth: 4.0 } },
  { name: "Code 128 Set C (12345678, 2px)", opts: { text: "12345678", codeSet: "C", width: 320, height: 240, moduleWidth: 2.0 } },
  { name: "Small barcode 1.35px module (25EV012)", opts: { text: "25EV012", width: 320, height: 240, moduleWidth: 1.35, blur: true } },
  { name: "Tiny barcode 1.1px module (25EV015)", opts: { text: "25EV015", width: 320, height: 240, moduleWidth: 1.1, blur: true } },
  { name: "Low contrast (fg=110, bg=160)", opts: { text: "25EV024", width: 320, height: 240, moduleWidth: 2.0, fg: 110, bg: 160 } },
  { name: "Ultra-low contrast (fg=125, bg=145)", opts: { text: "25EV031", width: 320, height: 240, moduleWidth: 2.0, fg: 125, bg: 145 } },
  { name: "Strong uneven shadow (grad=180)", opts: { text: "25EV042", width: 320, height: 240, moduleWidth: 2.0, fg: 40, bg: 200, gradient: 180 } },
  { name: "Inverted (white bars on black)", opts: { text: "25EV019", width: 320, height: 240, moduleWidth: 2.0, fg: 235, bg: 20 } },
  { name: "Short barcode rotated +12 deg", opts: { text: "25EV008", width: 320, height: 240, moduleWidth: 2.0, barHeight: 35, angleDeg: 12 } },
  { name: "Short barcode rotated -15 deg", opts: { text: "25EV055", width: 320, height: 240, moduleWidth: 2.0, barHeight: 35, angleDeg: -15 } },
  { name: "Noisy + blurred OV2640 frame", opts: { text: "25EV033", width: 320, height: 240, moduleWidth: 1.8, blur: true, noise: 10, fg: 35, bg: 215 } },
  { name: "Blank/invalid image (must return null)", opts: { text: "NONE", blank: true, width: 320, height: 240 } },
];

let passed = 0;
let totalMs = 0;

for (const tc of cases) {
  let frame;
  if (tc.opts.blank) {
    const rgba = new Uint8ClampedArray(tc.opts.width * tc.opts.height * 4).fill(200);
    frame = { rgba, width: tc.opts.width, height: tc.opts.height };
  } else {
    frame = renderBarcodeRgba(tc.opts);
  }

  const t0 = performance.now();
  const decoded = decodeCode128FromRgba(frame.rgba, frame.width, frame.height);
  const dt = performance.now() - t0;
  totalMs += dt;

  const expected = tc.opts.blank ? null : tc.opts.text;
  const ok = decoded === expected;
  if (ok) passed++;
  console.log(`${ok ? "[PASS]" : "[FAIL]"} ${tc.name.padEnd(42)} | expected=${String(expected).padEnd(8)} got=${String(decoded).padEnd(8)} | ${dt.toFixed(2)}ms`);
}

console.log(`\nSummary: ${passed}/${cases.length} passed | Total time: ${totalMs.toFixed(2)}ms (avg ${(totalMs / cases.length).toFixed(2)}ms)`);
