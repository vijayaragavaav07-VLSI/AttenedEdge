# AttendEdge — Software Architecture (Camera Gateway)

## 1. Overview
The **AttendEdge Camera Gateway** (`C:\AttenedEdge\camera-gateway`) is a standalone **Node.js + Express** service (`server.js`) that bridges the deployed HTTPS AttendEdge web application (`https://attened-edge.vercel.app`) to the local HTTP ESP32-CAM (`http://<CAMERA_IP>`).

## 2. Why the Gateway Is Needed
Browsers block **Mixed Content**: an `https://` page (Vercel) cannot directly request `http://10.54.82.254/...` camera endpoints. Running the gateway locally and exposing it via a **Cloudflare Quick Tunnel** (`cloudflared tunnel --url http://localhost:8787`) provides a valid HTTPS origin without modifying ESP32-CAM firmware.

## 3. Security & Request Handling
- **No Arbitrary-URL Proxy**: Upstream targets are strictly constructed from `CAMERA_IP` (`http://<CAMERA_IP>:80/health`, `http://<CAMERA_IP>:80/capture`, `http://<CAMERA_IP>:81/stream`).
- **Origin Validation (CORS)**: Validates incoming `Origin` headers against `ALLOWED_ORIGINS` (default: `https://attened-edge.vercel.app,http://localhost:5173`). Disallowed origins receive `403 Forbidden`.
- **Authentication (`requireGatewayAuth`)**:
  - Uses constant-time comparison (`crypto.timingSafeEqual`) against `GATEWAY_TOKEN`.
  - Supports `Authorization: Bearer <token>`, `X-Gateway-Token: <token>`, and temporary prototype `?token=<token>` query parameter (required for `<img src="...">` MJPEG streams).
  - Never logs tokens or query strings.
- **Rate Limiting**: `express-rate-limit` protects `/health` and `/capture` (`RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`).
- **Timeouts & Offline Handling**: `AbortController` timeouts (`HEALTH_TIMEOUT_MS`, `CAPTURE_TIMEOUT_MS`) return safe `502`/`504` JSON responses when the ESP32-CAM is offline.
- **Unbuffered MJPEG Streaming**: `/stream` pipes `http.get` (`upstreamRes.pipe(res)`) chunk-by-chunk with `X-Accel-Buffering: no`, and destroys the upstream socket immediately on `req.on("close")` / `res.on("close")`.

## 4. Environment Variables (Placeholders Only)
See [camera-gateway/.env.example](file:///c:/AttenedEdge/camera-gateway/.env.example):
- `CAMERA_IP=10.54.82.254`
- `CAMERA_HTTP_PORT=80`
- `CAMERA_STREAM_PORT=81`
- `GATEWAY_PORT=8787`
- `GATEWAY_TOKEN=<strong-random-hex-token>`
- `ALLOWED_ORIGINS=https://attened-edge.vercel.app,http://localhost:5173`

## 5. Local Commands & Troubleshooting
```powershell
cd C:\AttenedEdge\camera-gateway
npm install
npm test      # Runs 6 automated mock-camera route & security tests
npm start     # Starts gateway on http://127.0.0.1:8787
```
- **401 Unauthorized**: Verify `GATEWAY_TOKEN` in `camera-gateway/.env` matches `VITE_ESP32_GATEWAY_TOKEN` (or Camera Config).
- **403 Origin not allowed**: Ensure the exact browser origin (no trailing slash) is in `ALLOWED_ORIGINS`.
- **502 Offline**: Confirm the ESP32-CAM is powered on and reachable at `CAMERA_IP` from the laptop running the gateway.
