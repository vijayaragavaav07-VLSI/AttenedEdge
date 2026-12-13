# AttendEdge — Web Application Documentation

## 1. Frontend Architecture
- **Framework**: React 18 + TypeScript + Vite (`web-app/`).
- **Routing**: `react-router-dom` v6 ([App.tsx](file:///c:/AttenedEdge/web-app/src/App.tsx)).
- **Pages**:
  - `OverviewPage` — Dashboard summary, dynamic IST greeting, attendance metrics.
  - `BarcodeScanningPage` — Unified scanning hub supporting **ESP32-CAM Live Scanner**, **Laptop Camera**, and **Image Upload**.
  - `DailyAttendancePage` — 63-student attendance register and 63-bit flip-flop visualization.
  - `StudentsPage` — 63-student roster (`25EV001`–`25EV063`) with demographic filters and CRUD.
  - `WeeklyReportsPage`, `MonthlyPerformancePage`, `SemesterAnalyticsPage`, `PdfReportsPage` (jsPDF + AutoTable).
  - `DeviceStatusPage` — Live ESP32-CAM `/health` and Supabase heartbeat diagnostics.
  - `SettingsPage` — Semesters 1–8 configuration, attendance time window (`Asia/Kolkata`), and working-day calendar overrides.

## 2. Barcode Scanning & Code 128 Decoder ([webBarcodeDecoder.ts](file:///c:/AttenedEdge/web-app/src/utils/webBarcodeDecoder.ts))
- **Tier 0**: Uses cached native browser `BarcodeDetector` (`formats: ["code_128"]`) when available in Chrome/Edge.
- **Tier 1**: Center-out lazy grayscale row extraction with sub-pixel edge-crossing interpolation (`scanlineToRunsSubpixel`) and Mod-103 checksum verification (Code Sets A/B/C).
- **Tier 2**: Selective sliding-window local adaptive thresholding and inverted polarity (`white-on-black`) when Tier 1 does not match.
- **Tier 3**: Angled scanlines (`±5°`, `±10°`, `±15°`, `±20°`, `90°`) across the center ROI for tilted ID cards.

## 3. Camera Sources
1. **ESP32-CAM Live Scanner** ([Esp32CamScanner.tsx](file:///c:/AttenedEdge/web-app/src/components/Esp32CamScanner.tsx), [esp32CamService.ts](file:///c:/AttenedEdge/web-app/src/services/esp32CamService.ts)):
   - Renders MJPEG `/stream` directly in a native `<img>` without `crossOrigin="anonymous"` to prevent stream aborts.
   - Separates `/health` status from live stream status (`Connecting`, `Connected`, `Reconnecting`, `Stream Error`, `HTTPS Blocked`).
   - Supports configurable IP, duplicate cooldown (`cooldownMs`), direct local HTTP, `/api/esp32-proxy`, or external HTTPS Camera Gateway (`proxyBaseUrl` + `gatewayToken`).
2. **Laptop Camera**: `navigator.mediaDevices.getUserMedia` with offscreen canvas reuse and `isLaptopScanningRef` overlap lock.
3. **Image Upload**: `FileReader` + `decodeBarcodeFromImageUrl`.

## 4. Deployment Configuration
- **Vercel**: Set Root Directory to `web-app`, Build Command `npm run build`, Output Directory `dist`. Configure `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and optionally `VITE_ESP32_CAM_PROXY_URL`, `VITE_ESP32_GATEWAY_TOKEN`, `VITE_ESP32_CAM_USE_PROXY`.
- **Netlify**: Configured via [netlify.toml](file:///c:/AttenedEdge/netlify.toml) (`base = "web-app"`, `publish = "dist"`).
