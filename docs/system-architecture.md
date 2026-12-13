# AttendEdge — System Architecture

## 1. End-to-End Attendance & Live Video Pipeline

```mermaid
flowchart TD
    subgraph Sources["Image & Video Sources"]
        ESP["AI-Thinker ESP32-CAM<br/>(GC2145 / OV2640, Local Wi-Fi)"]
        LAP["Laptop Webcam<br/>(Browser MediaDevices API)"]
        UPL["Uploaded Barcode Image<br/>(FileReader / Canvas)"]
    end

    GW["Camera Gateway (Node.js + Express)<br/>Port 8787 + Cloudflare HTTPS Tunnel<br/>Auth + CORS + Rate Limit"]

    WEB["AttendEdge Web Application<br/>(React + Vite + TypeScript)<br/>Esp32CamScanner / BarcodeScanningPage"]

    DEC["Code 128 Barcode Decoder<br/>(BarcodeDetector + Sub-pixel TS Decoder)<br/>Mod-103 Checksum + Cooldown"]

    VER["Student Verification & Time-Window Check<br/>(63-Student Roster 25EV001..25EV063, IST Window)"]

    SB["Supabase Backend<br/>(PostgreSQL + RLS + Edge Functions)"]

    REC["Attendance Record<br/>(attendance_records + barcode_scans)"]

    ESP -->|"Local HTTP: :80 (/health, /capture), :81 (/stream)"| WEB
    ESP -->|"Local HTTP: :80 (/health, /capture), :81 (/stream)"| GW
    GW -->|"HTTPS (MJPEG /stream, JPEG /capture, JSON /health)"| WEB
    LAP -->|"WebRTC Video Frame -> Canvas"| WEB
    UPL -->|"Image DataURL -> Canvas"| WEB

    WEB --> DEC
    DEC --> VER
    VER -->|"HTTPS REST / Edge Functions"| SB
    SB --> REC
```

## 2. Communication Protocols & Ports

| Link | Protocol | Port | Purpose |
| --- | --- | --- | --- |
| ESP32-CAM API Server | HTTP/1.1 | `80` | `GET /health` (JSON), `GET /capture` (JPEG) |
| ESP32-CAM Stream Server | HTTP/1.1 (`multipart/x-mixed-replace`) | `81` | `GET /stream` (MJPEG live video) |
| Camera Gateway (Local) | HTTP/1.1 (Express) | `8787` | Authenticated proxy `/health`, `/capture`, `/stream` |
| Cloudflare Quick Tunnel | HTTPS (`*.trycloudflare.com`) | `443` | TLS termination for Vercel HTTPS frontend |
| Web App ↔ Supabase | HTTPS REST & Edge Functions | `443` | Auth, roster, calendar, attendance, heartbeats |

## 3. Alternative Sources & Shared Pipeline
All three camera sources in [BarcodeScanningPage.tsx](file:///c:/AttenedEdge/web-app/src/pages/BarcodeScanningPage.tsx) converge into `processCapturedBarcode(...)`:
- **ESP32-CAM Live Scanner** ([Esp32CamScanner.tsx](file:///c:/AttenedEdge/web-app/src/components/Esp32CamScanner.tsx))
- **Laptop Camera** (`navigator.mediaDevices.getUserMedia`)
- **Image Upload** (`<input type="file">`)

This guarantees identical roster verification, time-window validation (`08:00`–`08:35` IST by default, configurable in Settings), duplicate protection, and Supabase persistence regardless of which camera captured the frame.
