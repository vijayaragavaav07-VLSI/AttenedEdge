# AttendEdge — Testing & Validation Report

> **Policy:** Only tests actually executed and observed in this environment are marked as passed. Physical hardware tests requiring live ESP32-CAM / webcam / Vercel production network are marked as **Requires Physical Hardware / Live Verification**.

## 1. Automated Verification Results (Executed Locally)

| Category | Test Suite / Command | Result | Notes |
| --- | --- | --- | --- |
| **Camera Gateway Routes & Security** | `cd camera-gateway && npm test` (`test.mjs`) | **6 / 6 Passed** | Verified `401` unauth, `403` bad origin, `GET /health`, `GET /capture` (`image/jpeg`), `GET /stream` unbuffered MJPEG + disconnect cleanup, `502` offline error against local mock camera servers. |
| **Code 128 Decoder Benchmark** | `node web-app/tests/barcode_benchmark.mjs` | **14 / 14 Passed** | Improved from `8/14` (`6.68ms` avg) to `14/14` (`2.91ms` avg): Set B/C, `1.1px–1.35px` small barcodes, ultra-low contrast, uneven shadow, inverted polarity, `±12°/±15°` tilt, noisy OV2640-style frames, and blank rejection. |
| **Web App TypeScript & Build** | `cd web-app && npm run build` (`tsc && vite build`) | **Passed (Exit 0)** | Zero TypeScript or Vite bundling errors. |
| **Web App Verification Suite** | `cd web-app && npm test` (`tests/runner.js`) | **107 / 110 Passed (97%)** | All Test 11 (Mobile Nav), Test 12 (IST Greeting/UI), Test 14 (ESP32-CAM/Gateway/Heartbeat, 11/11) passed. 3 pre-existing failures in `App.tsx`, `Migration 005`, and `approve-barcode-scan` regex checks are unrelated to camera/gateway changes. |

## 2. Physical Hardware & Live Deployment Checklist (Manual Verification)

| Test Category | Status | How to Verify |
| --- | --- | --- |
| **ESP32-CAM Boot & Sensor PID** | *Requires Physical Hardware* | Check Serial Monitor (`115200` baud) for `CAMERA SENSOR PID: 0x2145` (GC2145) or `0x2642` (OV2640) and DHCP IP. |
| **Direct Camera `/health`, `/capture`, `:81/stream`** | *Reported working by user on `10.54.82.254`* | Open `http://<CAMERA_IP>/health`, `/capture`, and `:81/stream` in Chrome on same Wi-Fi. |
| **Live ESP32-CAM + Laptop Webcam + File Upload in UI** | *Requires Local Browser + Hardware* | Run `npm run dev` in `web-app/`, open `/barcode`, test all 3 sources. |
| **Cloudflare Tunnel + Vercel Production** | *Requires Live Tunnel & Vercel Redeploy* | Start `camera-gateway` + `cloudflared`, set `VITE_ESP32_CAM_PROXY_URL` & `VITE_ESP32_GATEWAY_TOKEN` on Vercel, test `https://attened-edge.vercel.app`. |
