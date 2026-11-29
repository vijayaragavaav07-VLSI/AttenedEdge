# AttendEdge — Smart Attendance Management System

AttendEdge is a production-oriented Smart Attendance Management System for Electronics Engineering. It bridges optical QR readers, Digilent Basys 3 FPGA hardware with a 9-state Verilog FSM, Supabase PostgreSQL, and an intuitive web management dashboard.

---

## Key Features

1. **All 8 Semesters Supported**
   - Independent configuration for Semester 1 through Semester 8.
   - Status tracking: `Upcoming`, `Active`, `Completed`.
   - Modifying one semester never overwrites another semester.

2. **Full Academic Working-Day Calendar**
   - Generates every date between semester start and end dates.
   - Distinct statuses: `Working Day`, `Non-Working Day`, `Holiday`, `Special Working Day`.
   - Bulk weekday pattern configuration (e.g. Mon–Fri working, Sat–Sun off).
   - Individual date overrides with mandatory faculty reason.
   - Immutable audit history logging all modifications.

3. **Immediate Semester 4 Setup Workflow**
   - Active configuration ready for kickoff tomorrow.
   - Configurable dates, attendance target (75%), and hardware scanning window.

4. **63-Student Roster & 64-Bit FPGA Register Bus**
   - 63 student records (`25EV001` to `25EV063`) mapped strictly to hardware indices `0` to `62`.
   - Real-time 63 × 1-bit Flip-Flop Register Array visualization.
   - Demographic filters: Boys, Girls, Hostellers, Day Scholars, and cross-combinations.

5. **Hardware Attendance Verification Pipeline**
   - Optical capture via ESP32-CAM.
   - Hardware validation via Digilent Basys 3 FPGA (9-state Verilog FSM).
   - Hardware time comparator window: 08:00 AM – 08:35 AM IST.
   - Duplicate scan protection (`CHECK_DUP`).
   - Rejection on non-working days or holidays.

6. **Reporting & Analytics**
   - Daily Attendance, Weekly Reports, Monthly Performance, Semester Analytics.
   - Export CSV & Generate PDF reports using jsPDF & AutoTable.
   - FPGA diagnostics with Web Serial UART support at 115200 baud.

7. **Supabase Cloud Backend**
   - PostgreSQL schema with Row Level Security (RLS).
   - Supabase Edge Functions for secure hardware ingestion.
   - Seamless offline demo sandbox fallback when cloud credentials are not yet entered.

---

## Project Structure
```
AttendEdge/
├── reference/
│   ├── html-prototype/          # Original saved HTML prototype
│   └── hardware-reference/      # Hardware references
├── web-app/                     # React + Vite + TypeScript frontend
│   ├── src/
│   │   ├── components/          # Reusable UI components (Sidebar, Header, Modal, Toasts)
│   │   ├── pages/               # All 9 functional pages + Login
│   │   ├── services/            # Supabase, Semester, Calendar, Student, Attendance, PDF
│   │   ├── styles/              # Complete prototype design stylesheet
│   │   └── types/               # TypeScript interfaces
│   └── tests/                   # Verification test suite
├── supabase/
│   ├── migrations/              # SQL schema, RLS policies, and seed data
│   ├── functions/               # Edge functions (record-attendance, manage-calendar)
│   └── config.toml              # Supabase CLI configuration
├── hardware/
│   ├── basys3/                  # Verilog RTL (Top, FSM Controller, UART RX/TX, XDC)
│   └── esp32-cam/               # Arduino C++ optical scanner firmware
├── docs/                        # Architecture, setup guides, and hardware documentation
├── netlify.toml                 # Netlify deployment configuration
├── .env.example                 # Environment variables template
└── README.md
```

---

## Quick Start: Verification Test Suite
Run the verification test suite in PowerShell:
```powershell
powershell -ExecutionPolicy Bypass -File .\web-app\tests\test_runner.ps1
```
Result: **28 / 28 Tests Passed (100%)**.

---

## Quick Start: Run Web Application
Launch the React application:
```bash
cd web-app
npm install
npm run dev
```
Navigate to `http://localhost:5173`.
