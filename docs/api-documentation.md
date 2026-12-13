# AttendEdge — API Documentation

## 1. ESP32-CAM Firmware HTTP API (Local Wi-Fi)

| Method & Path | Port | Auth | Response |
| --- | --- | --- | --- |
| `GET /health` | `80` | None (LAN) | `200 OK` JSON (`status`, `deviceId`, `camera`, `format`, `ip`) |
| `GET /capture` | `80` | None (LAN) | `200 OK` `image/jpeg` single frame |
| `GET /stream` | `81` | None (LAN) | `200 OK` `multipart/x-mixed-replace;boundary=frame` MJPEG stream |

## 2. Camera Gateway HTTP/HTTPS API (`camera-gateway/server.js`, Port `8787`)

All routes require `GATEWAY_TOKEN` via `Authorization: Bearer <token>`, `X-Gateway-Token: <token>`, or `?token=<token>` (prototype `<img>` support) and validate `Origin` against `ALLOWED_ORIGINS`.

| Method & Path | Upstream | Responses |
| --- | --- | --- |
| `GET /health` | `http://<CAMERA_IP>:80/health` | `200` JSON (`gatewayOnline: true`), `401` Unauthorized, `403` Origin Blocked, `502`/`504` Camera Offline/Timeout |
| `GET /capture` | `http://<CAMERA_IP>:80/capture` | `200` `image/jpeg`, `401`, `403`, `502`/`504` |
| `GET /stream` | `http://<CAMERA_IP>:81/stream` | `200` `multipart/x-mixed-replace` unbuffered stream, `401`, `403`, `502`/`504` |

## 3. Vercel Serverless Bridge (`web-app/api/esp32-proxy.ts`)
- `GET /api/esp32-proxy?endpoint=health|capture|stream`
- Uses `ESP32_CAM_TARGET_URL` environment variable on Vercel.
