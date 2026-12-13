# AttendEdge — Installation Guide

## Prerequisites
- **Node.js** v18+ (tested on Node v26.13.1 / npm 11.20.0)
- **Arduino IDE** 2.x with `esp32` board package (for flashing ESP32-CAM)
- **cloudflared** (optional, required only for HTTPS tunnel to Vercel)

## 1. Web Application (Local Development)
```powershell
cd C:\AttenedEdge\web-app
npm install
npm run dev
```
Open `http://localhost:5173`.

## 2. Camera Gateway (For HTTPS / Vercel Deployment)
```powershell
cd C:\AttenedEdge\camera-gateway
npm install
copy .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Paste the generated hex token into `GATEWAY_TOKEN` inside `camera-gateway/.env`, then start:
```powershell
npm start
```
In a second terminal:
```powershell
cloudflared tunnel --url http://localhost:8787
```

## 3. ESP32-CAM Firmware
1. Open [gc2145_esp32cam.ino](file:///c:/AttenedEdge/hardware/esp32-cam/firmware/gc2145_esp32cam/gc2145_esp32cam.ino) (for GC2145 PID `0x2145`) or [espcam_final_code.ino](file:///c:/AttenedEdge/espcam_final_code/espcam_final_code.ino) (for OV2640 + Supabase heartbeat) in Arduino IDE.
2. Set your Wi-Fi SSID/password and select board **AI Thinker ESP32-CAM**.
3. Connect `IO0` to `GND`, upload via CP2102, disconnect `IO0`, press `RST`, and note the IP printed in Serial Monitor (`115200` baud).
