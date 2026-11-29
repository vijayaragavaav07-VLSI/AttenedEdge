-- AttendEdge Seed Data Migration
-- Migration 003: Seed Data
-- Initializes Semesters 1-8, Semester 4 Active Configuration,
-- 63-Student Roster with Hardware Indices 0..62, Weekday Rules, Calendar & Hardware Devices.

-- 1. Insert Semesters 1 through 8
INSERT INTO public.semesters (
    id, semester_number, academic_year, department, class_section,
    start_date, end_date, attendance_target, opening_time, closing_time, status, is_current
) VALUES
('11111111-1111-1111-1111-111111111111', 1, '2025-26', 'Electronics Engineering', 'Section A', '2025-08-01', '2025-12-15', 75.00, '08:00:00', '08:35:00', 'Completed', false),
('22222222-2222-2222-2222-222222222222', 2, '2025-26', 'Electronics Engineering', 'Section A', '2026-01-05', '2026-05-20', 75.00, '08:00:00', '08:35:00', 'Completed', false),
('33333333-3333-3333-3333-333333333333', 3, '2026-27', 'Electronics Engineering', 'Section A', '2026-08-03', '2026-11-27', 75.00, '08:00:00', '08:35:00', 'Completed', false),
('44444444-4444-4444-4444-444444444444', 4, '2026-27', 'Electronics Engineering', 'Section A', '2026-11-29', '2027-04-30', 75.00, '08:00:00', '08:35:00', 'Active', true),
('55555555-5555-5555-5555-555555555555', 5, '2027-28', 'Electronics Engineering', 'Section A', '2027-08-02', '2027-12-15', 75.00, '08:00:00', '08:35:00', 'Upcoming', false),
('66666666-6666-6666-6666-666666666666', 6, '2027-28', 'Electronics Engineering', 'Section A', '2028-01-05', '2028-05-20', 75.00, '08:00:00', '08:35:00', 'Upcoming', false),
('77777777-7777-7777-7777-777777777777', 7, '2028-29', 'Electronics Engineering', 'Section A', '2028-08-01', '2028-12-15', 75.00, '08:00:00', '08:35:00', 'Upcoming', false),
('88888888-8888-8888-8888-888888888888', 8, '2028-29', 'Electronics Engineering', 'Section A', '2029-01-05', '2029-05-20', 75.00, '08:00:00', '08:35:00', 'Upcoming', false)
ON CONFLICT (semester_number, academic_year, department, class_section) DO UPDATE
SET status = EXCLUDED.status, is_current = EXCLUDED.is_current, updated_at = now();

-- 2. Semester Weekday Rules for Semester 4 (0=Sun, 1=Mon, ..., 6=Sat)
INSERT INTO public.semester_weekday_rules (semester_id, day_of_week, is_working, label) VALUES
('44444444-4444-4444-4444-444444444444', 0, false, 'Non-working (Sunday)'),
('44444444-4444-4444-4444-444444444444', 1, true,  'Working Day'),
('44444444-4444-4444-4444-444444444444', 2, true,  'Working Day'),
('44444444-4444-4444-4444-444444444444', 3, true,  'Working Day'),
('44444444-4444-4444-4444-444444444444', 4, true,  'Working Day'),
('44444444-4444-4444-4444-444444444444', 5, true,  'Working Day'),
('44444444-4444-4444-4444-444444444444', 6, false, 'Non-working (Saturday)')
ON CONFLICT (semester_id, day_of_week) DO NOTHING;

-- 3. Hardware Devices
INSERT INTO public.hardware_devices (
    device_id, device_name, device_type, api_key_hash, status, firmware_version, protocol_version
) VALUES
-- api_key_hash values are SHA-256 hashes of the seed plaintext device keys:
-- BASYS3-VLSI-01 key: 'hash_fpga_artix7_hw'  → SHA-256 below
-- ESP32CAM-GATE-01 key: 'hash_esp32_cam_gate' → SHA-256 below
-- Replace these with SHA-256 hashes of your production secrets before deployment.
('BASYS3-VLSI-01', 'Basys 3 Artix-7 FPGA (Lab 4)', 'Basys3-FPGA', '9d278eb733e489427690e804218f549d57a96ecaaa44a97588b3a183d39363f3', 'Connected', 'v1.4.0', 'UART-8N1-115200'),
('ESP32CAM-GATE-01', 'ESP32-CAM QR Scanner (Entry Gate)', 'ESP32-CAM', 'b316a8a33a0875a14bcfa6416bfde783b798df994f2ae3c0d040e5725fae1e8a', 'Connected', 'v1.2.2', 'HTTPS-REST-JSON')
ON CONFLICT (device_id) DO UPDATE SET status = EXCLUDED.status;

-- 4. 63-Student Roster with Hardware Indices 0 to 62
INSERT INTO public.students (
    roll_number, hardware_index, full_name, email, department,
    class_section, current_semester, gender, residence_type
) VALUES
('25EV001', 0, 'Anika Verma', 'anika.verma.01@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV002', 1, 'Rohan Nair', 'rohan.nair.02@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV003', 2, 'Meera Iyer', 'meera.iyer.03@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV004', 3, 'Kabir Menon', 'kabir.menon.04@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Hosteller'),
('25EV005', 4, 'Isha Kulkarni', 'isha.kulkarni.05@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV006', 5, 'Dev Bose', 'dev.bose.06@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV007', 6, 'Tara Rao', 'tara.rao.07@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV008', 7, 'Neel Verma', 'neel.verma.08@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV009', 8, 'Zoya Nair', 'zoya.nair.09@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV010', 9, 'Anika Iyer', 'anika.iyer.10@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV011', 10, 'Rohan Menon', 'rohan.menon.11@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV012', 11, 'Meera Kulkarni', 'meera.kulkarni.12@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV013', 12, 'Kabir Bose', 'kabir.bose.13@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Hosteller'),
('25EV014', 13, 'Isha Rao', 'isha.rao.14@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV015', 14, 'Dev Verma', 'dev.verma.15@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV016', 15, 'Tara Nair', 'tara.nair.16@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV017', 16, 'Neel Iyer', 'neel.iyer.17@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Hosteller'),
('25EV018', 17, 'Zoya Menon', 'zoya.menon.18@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV019', 18, 'Anika Kulkarni', 'anika.kulkarni.19@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV020', 19, 'Rohan Bose', 'rohan.bose.20@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV021', 20, 'Meera Rao', 'meera.rao.21@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV022', 21, 'Kabir Verma', 'kabir.verma.22@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV023', 22, 'Isha Nair', 'isha.nair.23@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV024', 23, 'Dev Iyer', 'dev.iyer.24@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Hosteller'),
('25EV025', 24, 'Tara Menon', 'tara.menon.25@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV026', 25, 'Neel Kulkarni', 'neel.kulkarni.26@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV027', 26, 'Zoya Bose', 'zoya.bose.27@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV028', 27, 'Anika Rao', 'anika.rao.28@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV029', 28, 'Rohan Verma', 'rohan.verma.29@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV030', 29, 'Meera Nair', 'meera.nair.30@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV031', 30, 'Kabir Iyer', 'kabir.iyer.31@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Hosteller'),
('25EV032', 31, 'Isha Menon', 'isha.menon.32@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV033', 32, 'Dev Kulkarni', 'dev.kulkarni.33@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV034', 33, 'Tara Bose', 'tara.bose.34@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV035', 34, 'Neel Rao', 'neel.rao.35@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV036', 35, 'Zoya Verma', 'zoya.verma.36@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV037', 36, 'Anika Nair', 'anika.nair.37@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV038', 37, 'Rohan Iyer', 'rohan.iyer.38@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV039', 38, 'Meera Menon', 'meera.menon.39@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV040', 39, 'Kabir Kulkarni', 'kabir.kulkarni.40@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Hosteller'),
('25EV041', 40, 'Isha Bose', 'isha.bose.41@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV042', 41, 'Dev Rao', 'dev.rao.42@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV043', 42, 'Tara Verma', 'tara.verma.43@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV044', 43, 'Neel Nair', 'neel.nair.44@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Hosteller'),
('25EV045', 44, 'Zoya Iyer', 'zoya.iyer.45@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV046', 45, 'Anika Menon', 'anika.menon.46@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV047', 46, 'Rohan Kulkarni', 'rohan.kulkarni.47@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV048', 47, 'Meera Bose', 'meera.bose.48@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV049', 48, 'Kabir Rao', 'kabir.rao.49@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV050', 49, 'Isha Verma', 'isha.verma.50@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV051', 50, 'Dev Nair', 'dev.nair.51@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Hosteller'),
('25EV052', 51, 'Tara Iyer', 'tara.iyer.52@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV053', 52, 'Neel Menon', 'neel.menon.53@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV054', 53, 'Zoya Kulkarni', 'zoya.kulkarni.54@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV055', 54, 'Anika Bose', 'anika.bose.55@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV056', 55, 'Rohan Rao', 'rohan.rao.56@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV057', 56, 'Meera Verma', 'meera.verma.57@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Hosteller'),
('25EV058', 57, 'Kabir Nair', 'kabir.nair.58@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Day Scholar'),
('25EV059', 58, 'Isha Iyer', 'isha.iyer.59@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV060', 59, 'Dev Menon', 'dev.menon.60@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Hosteller'),
('25EV061', 60, 'Tara Kulkarni', 'tara.kulkarni.61@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar'),
('25EV062', 61, 'Neel Bose', 'neel.bose.62@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Boy', 'Hosteller'),
('25EV063', 62, 'Zoya Rao', 'zoya.rao.63@rmkcet.ac.in', 'Electronics Engineering', 'Section A', 4, 'Girl', 'Day Scholar')
ON CONFLICT (roll_number) DO UPDATE
SET hardware_index = EXCLUDED.hardware_index,
    full_name = EXCLUDED.full_name,
    email = EXCLUDED.email,
    residence_type = EXCLUDED.residence_type,
    gender = EXCLUDED.gender;
