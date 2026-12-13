# AttendEdge — Troubleshooting Guide

| Symptom | Likely Cause | Solution |
| --- | --- | --- |
| **Live video blank + `STREAM CLIENT DISCONNECTED` in Serial Monitor** | `crossOrigin="anonymous"` on `<img>` or HTTPS Mixed Content block | Fixed in `Esp32CamScanner.tsx`; on HTTPS Vercel, enable **Route via HTTPS Proxy** with Camera Gateway + Cloudflare Tunnel. |
| **Health shows Connected, Capture fails** | Wi-Fi subnet mismatch or camera IP changed via DHCP | Check Arduino Serial Monitor (`115200` baud) for current IP and update **Camera IP / URL**. |
| **Gateway returns `401 Unauthorized`** | Missing or mismatched `GATEWAY_TOKEN` | Verify `GATEWAY_TOKEN` in `camera-gateway/.env` matches `VITE_ESP32_GATEWAY_TOKEN` / Camera Config. |
| **Gateway returns `403 Origin not allowed`** | Browser origin not listed in `ALLOWED_ORIGINS` | Add exact origin (e.g., `https://attened-edge.vercel.app`) without trailing slash to `ALLOWED_ORIGINS`. |
| **Gateway returns `502` Offline** | ESP32-CAM powered off, browned out, or wrong `CAMERA_IP` | Check 5V 1A+ power supply and verify `http://<CAMERA_IP>/health` directly in Chrome. |
| **Code 128 barcode not detected** | Glare, motion blur, or extreme tilt (>20°) | Hold card steady in diffuse light within 15–25 cm; ensure quiet zones on both sides of the barcode are visible. |
