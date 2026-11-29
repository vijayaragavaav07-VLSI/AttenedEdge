# Semester 4 Immediate Setup & Configuration Guide

## 1. Context
Semester 4 is starting tomorrow. AttendEdge has been upgraded to provide complete academic calendar configuration for Semester 4, replacing all previously hardcoded Semester 3 assumptions.

## 2. Step-by-Step Configuration Workflow

### Step 1: Open Settings in AttendEdge
1. Navigate to **Settings** in the AttendEdge sidebar.
2. Under **Semester Selection & Scope**, click the **Sem 4** button.

### Step 2: Configure Academic Scope
Verify or enter the faculty parameters for Semester 4:
- **Department**: `Electronics Engineering`
- **Class / Section**: `Section A`
- **Academic Year**: `2026-27`
- **Semester Status**: Set to `Active` (marks Semester 4 as current active term)
- **Semester Start Date**: Enter tomorrow's date (e.g. `2026-11-29`)
- **Semester End Date**: Enter semester completion date (e.g. `2027-04-30`)
- **Attendance Target**: `75%`

### Step 3: Configure Weekly Working Pattern
In the **Weekly Working Pattern** section:
- Check **Monday**, **Tuesday**, **Wednesday**, **Thursday**, **Friday** as Working Days.
- Keep **Saturday** and **Sunday** checked or unchecked based on your institution's weekend rules.

### Step 4: Configure Attendance Scanning Window
- **Attendance Opens (IST)**: `08:00`
- **Attendance Closes (IST)**: `08:35` (Verilog in_window comparator check)

### Step 5: Save Settings & Generate Initial Calendar
Click **Save Settings & Apply Calendar**.
- This persists the Semester 4 record in the Supabase `semesters` table.
- Generates all calendar dates between the start and end date in `academic_calendar`.
- Automatically assigns initial Working Day vs Non-working Day flags.

### Step 6: Review & Apply Individual Overrides
1. Go to **Weekly Reports** or **Settings**.
2. Select any date in the semester (e.g. an institutional holiday like Republic Day or Pongal).
3. Select **Non-Working Day** or **Holiday**.
4. Enter the faculty reason (e.g. `Institutional holiday`).
5. Click **Save Changes**.
6. The schedule modification is saved and logged to the immutable `semester_calendar_audit` table.

### Step 7: Verify Hardware Attendance
Tomorrow at 08:00 AM:
1. Ensure the ESP32-CAM scanner is powered and connected to campus Wi-Fi.
2. Ensure the Basys 3 FPGA is powered with `attendedge_Top.bit` loaded.
3. Students presenting barcodes/QRs will have their flip-flop registers updated from 0 to 1 and immediately reflected in AttendEdge Daily Attendance.
