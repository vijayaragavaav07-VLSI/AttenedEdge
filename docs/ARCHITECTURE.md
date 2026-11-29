# AttendEdge System Architecture

## 1. High-Level System Architecture
AttendEdge is a physical-to-cloud Smart Attendance Management System engineered for Electronics Engineering education.

```
+-----------------------------------------------------------------------------------+
| PHYSICAL ATTENDANCE CAPTURE PIPELINE                                              |
|                                                                                   |
|  [Student QR ID Card] (25EV001..25EV063)                                          |
|         |                                                                         |
|         v (Optical capture)                                                       |
|  [AI-Thinker ESP32-CAM]                                                           |
|         |                                                                         |
|         v (1-Byte Student Index: 0..62 via UART @ 115200 8N1)                    |
|  [Digilent Basys 3 FPGA] (Artix-7 XC7A35T)                                        |
|         |                                                                         |
|         +---> [Attendance_Controller.v]                                           |
|         |       9-State Verilog FSM                                               |
|         |       * CHECK_TIME: 08:00 - 08:35 comparator                            |
|         |       * VERIFY: Valid index check (< 63)                                |
|         |       * CHECK_DUP: Bit test in 64-bit flip-flop bus                     |
|         |       * RECORD: Flip-flop register bit update (0 -> 1)                  |
|         |                                                                         |
|         v (1-Byte Hardware Status Code reply)                                     |
|  [ESP32-CAM Optical Scanner]                                                      |
|         |                                                                         |
|         v (HTTPS REST JSON + Device Key authentication)                           |
+---------|-------------------------------------------------------------------------+
          |
          v
+-----------------------------------------------------------------------------------+
| BACKEND & DATABASE TIER (SUPABASE)                                                |
|                                                                                   |
|  [Supabase Edge Function: /record-attendance]                                     |
|    - Device Identity & Secret Verification                                        |
|    - Server Time Validation (Asia/Kolkata timezone: 08:00 to 08:35)               |
|    - Academic Calendar Verification (Validates Working Day / Holiday status)      |
|    - Duplicate Check in PostgreSQL (Atomic constraint)                            |
|    - Session Management & Realtime Notification Trigger                           |
|                                                                                   |
|  [Supabase PostgreSQL Database]                                                   |
|    - semesters (Semesters 1 through 8 support)                                    |
|    - academic_calendar (Individual date records & overrides)                      |
|    - semester_calendar_audit (Immutable schedule change trail)                    |
|    - students (63 student roster with persistent hardware index 0..62)            |
|    - attendance_sessions & attendance_records                                     |
|    - hardware_devices & hardware_events                                           |
|    - Row Level Security (RLS) policies                                            |
+-----------------------------------------------------------------------------------+
          |
          v
+-----------------------------------------------------------------------------------+
| WEB APPLICATION TIER (ATTENDEDGE DASHBOARD)                                       |
|                                                                                   |
|  - Modern Single-Page Application (React + Vite + TypeScript)                     |
|  - Full Academic Working-Day Calendar with monthly navigation & overrides         |
|  - Bulk Calendar Management & Pattern Generator                                   |
|  - Daily Attendance with 63 x 1-bit Flip-Flop Register Array visualization       |
|  - Student Management (Roster CRUD, CSV Import/Export)                            |
|  - Weekly Reports, Monthly Performance, Semester Analytics (Semesters 1-8)        |
|  - PDF Report Generation (jsPDF + AutoTable) & CSV Exports                        |
|  - Hardware Diagnostics (Web Serial UART for live FPGA testing)                   |
|  - Faculty Authentication & Security                                              |
+-----------------------------------------------------------------------------------+
```

## 2. 64-Bit Register Bus Allocation
The Digilent Basys 3 FPGA allocates a 64-bit flip-flop register file:
- **Bit 0**: Student `25EV001`
- **Bit 1**: Student `25EV002`
- ...
- **Bit 62**: Student `25EV063`
- **Bit 63**: Reserved / Parity bit

This hardware index is strictly stable and persistent in PostgreSQL. Editing student details or sorting tables does not alter their hardware index.
