# AttendEdge — Smart Attendance Management System

**AttendEdge** is an end-to-end Smart Attendance Management System built for Electronics Engineering education, integrating an **AI-Thinker ESP32-CAM** optical barcode scanner, a **Node.js HTTPS Camera Gateway**, an in-browser **Code 128** decoder, a **React + TypeScript** faculty dashboard, and a **Supabase PostgreSQL + Edge Functions** backend.

---

## 1. Project Overview
AttendEdge automates daily student attendance for a 63-student cohort (`25EV001`–`25EV063`) across Semesters 1–8. Faculty can capture student Code 128 ID cards via a live **ESP32-CAM MJPEG stream**, a **Laptop Webcam**, or **Image Upload**, validate attendance against the academic working-day calendar and `Asia/Kolkata` time window, and generate daily, weekly, monthly, and semester PDF/CSV reports.

## 2. Problem Statement
Manual attendance roll-calls consume lecture time, are susceptible to proxy entries, and lack real-time integration with semester calendars, working-day overrides, and audit trails.

## 3. Proposed Solution
AttendEdge replaces manual roll-call with a low-cost optical barcode pipeline:
- **Local Wi-Fi Mode**: The web app connects directly to the ESP32-CAM (`/health`, `/capture`, `:81/stream`).
- **Cloud HTTPS Mode (Vercel)**: A local Express **Camera Gateway** (`camera-gateway/`) exposed via **Cloudflare Tunnel** bridges the HTTPS frontend to the local HTTP ESP32-CAM without firmware changes.
- **Browser-Side Decoding**: `webBarcodeDecoder.ts` decodes Code 128 (Sets A/B/C, Mod-103 checksum) directly in the browser, enforces per-student cooldown, and persists verified attendance in Supabase.

## 4. Project Objectives
1. Deliver fast, reliable Code 128 barcode scanning from ESP32-CAM, webcam, and uploaded images.
2. Enforce academic calendar rules (Working Day, Non-Working Day, Holiday, Special Working Day) and configurable `Asia/Kolkata` time windows.
3. Maintain strict data security via Supabase Auth, Row Level Security (`public.is_faculty()`), and gateway token/origin checks.
4. Provide comprehensive analytics and PDF/CSV reporting for faculty and academic evaluators.

## 5. Key Features
- **Multi-Source Barcode Scanner**: ESP32-CAM live MJPEG stream, Laptop Webcam, and Image Upload sharing one verification pipeline.
- **Tiered Code 128 Decoder**: Cached native `BarcodeDetector` + sub-pixel TypeScript fallback supporting low-contrast, uneven lighting, inverted polarity, and `±20°` / `90°` tilted barcodes.
- **All 8 Semesters & Working-Day Calendar**: Independent semester configurations, weekday patterns, manual overrides with faculty reason, and immutable audit history.
- **63-Student Roster & 63-Bit Register Visualization**: Maps `25EV001`–`25EV063` to stable indices `0`–`62` with demographic filters.
- **HTTPS Camera Gateway**: Token-authenticated, CORS-restricted, rate-limited Express bridge for Vercel deployments.
- **Reports & Exports**: Daily, Weekly, Monthly, and Semester analytics with CSV export and jsPDF AutoTable PDF generation.

## 6. System Architecture

```mermaid
flowchart TD
    subgraph Sources["Image & Video Sources"]
        ESP["AI-Thinker ESP32-CAM<br/>(GC2145 / OV2640, Local Wi-Fi)"]
        LAP["Laptop Webcam<br/>(MediaDevices API)"]
        UPL["Image Upload<br/>(FileReader / Canvas)"]
    end

    GW["Camera Gateway (Node.js + Express)<br/>Port 8787 + Cloudflare HTTPS Tunnel<br/>Token Auth + CORS + Rate Limit"]

    WEB["AttendEdge Web Application<br/>(React + Vite + TypeScript)"]

    DEC["Code 128 Barcode Decoder<br/>(BarcodeDetector + Sub-pixel TS Decoder)"]

    VER["Student Verification & IST Window Check<br/>(Roster 25EV001..25EV063 + Cooldown)"]

    SB["Supabase Backend<br/>(PostgreSQL + RLS + Edge Functions)"]

    REC["Attendance Record<br/>(attendance_records + barcode_scans)"]

    ESP -->|"Local HTTP: :80 (/health, /capture), :81 (/stream)"| WEB
    ESP -->|"Local HTTP: :80 (/health, /capture), :81 (/stream)"| GW
    GW -->|"HTTPS (MJPEG /stream, JPEG /capture, JSON /health)"| WEB
    LAP -->|"WebRTC Video Frame"| WEB
    UPL -->|"Image DataURL"| WEB

    WEB --> DEC
    DEC --> VER
    VER -->|"HTTPS REST / Edge Functions"| SB
    SB --> REC
```

### Attendance Verification Workflow

```mermaid
sequenceDiagram
    participant Card as Student ID (Code 128)
    participant Cam as ESP32-CAM / Webcam
    participant Web as Web App Decoder
    participant DB as Supabase PostgreSQL

    Card->>Cam: Present barcode
    Cam->>Web: Frame (MJPEG :81/stream or /capture)
    Web->>Web: Decode Code 128 + Mod-103 + Cooldown
    Web->>DB: Verify active student & IST time window
    alt Valid & Not Duplicate
        DB-->>Web: Attendance Recorded
    else Outside Window / Duplicate / Unknown
        DB-->>Web: Rejected / Pending Status
    end
```

## 7. Hardware Components
- **AI-Thinker ESP32-CAM** (ESP32-S with PSRAM)
- **Camera Sensor**: **GC2145** (`PID: 0x2145`, RGB565 → software JPEG via `fmt2jpg`) in [gc2145_esp32cam.ino](file:///c:/AttenedEdge/hardware/esp32-cam/firmware/gc2145_esp32cam/gc2145_esp32cam.ino); also supports **OV2640** in [espcam_final_code.ino](file:///c:/AttenedEdge/espcam_final_code/espcam_final_code.ino).
- **CP2102 USB-to-TTL Programmer** & **5V (1A–2A)** regulated power supply.
- **Digilent Basys 3 FPGA (Artix-7)** & **ESP32 DevKit** (referenced in hardware register mapping / legacy RTL pipeline).

## 8. Software Technologies
- **Frontend**: React 18, TypeScript, Vite 6, React Router 6, Lucide Icons, jsPDF + AutoTable
- **Gateway**: Node.js, Express 4, `cors`, `express-rate-limit`, `dotenv`, Cloudflare Tunnel (`cloudflared`)
- **Backend / Database**: Supabase PostgreSQL, Row Level Security (RLS), Deno Edge Functions
- **Embedded**: Arduino C++ (`esp_camera`, `esp_http_server`, `img_converters`)

## 9. Folder Structure
```text
AttenedEdge/
├── README.md                          # Project overview & HOD demonstration guide
├── .env.example                       # Root environment template (placeholders only)
├── .gitignore
├── netlify.toml                       # Netlify build config (base = "web-app")
│
├── docs/                              # Architecture, hardware, software, API & test docs
│   ├── project-overview.md
│   ├── system-architecture.md
│   ├── hardware-architecture.md
│   ├── software-architecture.md
│   ├── web-application.md
│   ├── database-schema.md
│   ├── api-documentation.md
│   ├── installation-guide.md
│   ├── troubleshooting.md
│   ├── testing-report.md
│   ├── ARCHITECTURE.md
│   ├── SEMESTER_4_SETUP_GUIDE.md
│   └── SUPABASE_SETUP.md
│
├── hardware/                          # Organized ESP32-CAM firmware & hardware docs
│   ├── README.md
│   └── esp32-cam/
│       ├── README.md
│       └── firmware/gc2145_esp32cam/gc2145_esp32cam.ino
│
├── espcam_final_code/                 # v1.3.0 firmware (with 10s Supabase heartbeat)
├── camera-gateway/                    # Standalone Node.js/Express HTTPS gateway
│   ├── server.js
│   ├── package.json
│   ├── .env.example
│   ├── start-gateway.bat
│   ├── test.mjs
│   └── README.md
│
├── web-app/                           # React + TypeScript + Vite frontend & tests
│   ├── src/
│   ├── api/esp32-proxy.ts             # Vercel serverless bridge
│   ├── tests/                         # Verification suite & Code 128 benchmark
│   └── README.md
│
├── supabase/                          # PostgreSQL migrations, RLS & Edge Functions
│   ├── migrations/
│   ├── functions/
│   └── README.md
│
├── reference/                         # Saved HTML prototype reference
├── research/                          # Architecture & flow diagrams
└── archive/                           # Preserved duplicate/sample files
```

## 10. Installation Requirements
- **Node.js** v18+ & **npm**
- **Arduino IDE** 2.x with ESP32 board support
- **cloudflared** (only when tunneling local camera gateway to Vercel HTTPS)

## 11. Setup & Run Instructions
1. **Hardware Configuration**: Flash [gc2145_esp32cam.ino](file:///c:/AttenedEdge/hardware/esp32-cam/firmware/gc2145_esp32cam/gc2145_esp32cam.ino) or [espcam_final_code.ino](file:///c:/AttenedEdge/espcam_final_code/espcam_final_code.ino). Open Serial Monitor at `115200` baud to retrieve the camera's DHCP IP address.
2. **Web Application Setup**:
   ```powershell
   cd web-app
   npm install
   npm run dev
   ```
   Open `http://localhost:5173`.
3. **Camera Gateway Setup (for HTTPS / Vercel)**:
   ```powershell
   cd camera-gateway
   npm install
   copy .env.example .env
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   Set `GATEWAY_TOKEN` in `camera-gateway/.env`, run `npm start`, then run `cloudflared tunnel --url http://localhost:8787`.

## 12. API Documentation
- **ESP32-CAM**: `GET /health` (Port `80`), `GET /capture` (Port `80`), `GET /stream` (Port `81`).
- **Camera Gateway**: `GET /health`, `GET /capture`, `GET /stream` (Port `8787`, requires `GATEWAY_TOKEN` & allowed `Origin`).
- Full details: [docs/api-documentation.md](file:///c:/AttenedEdge/docs/api-documentation.md).

## 13. Testing & Validation
- **Camera Gateway (`camera-gateway/test.mjs`)**: **6 / 6 passed** (`401`, `403`, `/health`, `/capture`, unbuffered `/stream` + disconnect cleanup, `502` offline).
- **Code 128 Benchmark (`web-app/tests/barcode_benchmark.mjs`)**: **14 / 14 passed** (`2.91ms` avg vs `6.68ms` original).
- **Web App Build (`npm run build`)**: **Passed** (`tsc && vite build`, exit code 0).
- **Web App Suite (`web-app/tests/runner.js`)**: **107 / 110 passed** (all 11 ESP32-CAM/Gateway tests and Code 128 tests passed; 3 pre-existing failures unrelated to camera/gateway).
- Full breakdown: [docs/testing-report.md](file:///c:/AttenedEdge/docs/testing-report.md).

## 14. Deployment Information
- **Frontend**: Deployed on **Vercel** (Root Directory: `web-app`) with optional Netlify config ([netlify.toml](file:///c:/AttenedEdge/netlify.toml)).
- **Vercel Env Vars**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and for remote camera access: `VITE_ESP32_CAM_PROXY_URL`, `VITE_ESP32_GATEWAY_TOKEN`, `VITE_ESP32_CAM_USE_PROXY`.

## 15. Current Development Status
- **Implemented & Automated-Tested**: Web dashboard, Semesters 1–8 calendar, 63-student roster, tiered Code 128 decoder, ESP32-CAM MJPEG `<img>` integration, Camera Gateway (`server.js`), Supabase migrations/Edge Functions.
- **Requires Live Hardware / Network Session**: End-to-end live physical ESP32-CAM + Cloudflare Quick Tunnel + deployed Vercel verification.

## 16. Known Limitations
- Cloudflare Quick Tunnel URLs change on every `cloudflared` restart.
- Prototype `?token=` query parameter on `/stream` is visible in browser URLs/logs; replace with Supabase JWT or Cloudflare Access for production.
- Extreme barcode tilt (`> ±20°` and not near `90°`) or severe motion blur can still fail decoding.

## 17. Future Improvements
- Named persistent Cloudflare Tunnel with Cloudflare Access Zero Trust or Supabase JWT validation in `camera-gateway`.
- Web Worker offloading for high-resolution webcam frame decoding.

## 18. Contributors
- **Vijayaragavaa V** — Project Author & Developer (Electronics Engineering, AttendEdge)
