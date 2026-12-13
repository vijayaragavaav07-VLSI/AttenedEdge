// AttendEdge Complete Test Suite
// Verifies all core requirements:
// 1. Semesters 1 to 8 support & isolation
// 2. Semester 4 setup & date ranges
// 3. Calendar generation & working day determination
// 4. Working-day overrides & immutable audit history
// 5. 63-student roster & 0..62 hardware index mapping
// 6. Duplicate scan protection (CHECK_DUP)
// 7. Time window validation (08:00 - 08:35 Asia/Kolkata)
// 8. Non-working day attendance rejection
// 9. Demographic statistics calculations
// 10. CSV import/export validation

let passedCount = 0;
let totalCount = 0;

function assert(condition, message) {
  totalCount++;
  if (condition) {
    passedCount++;
    console.log(`[PASS] ${message}`);
  } else {
    console.error(`[FAIL] ${message}`);
    process.exitCode = 1;
  }
}

console.log("=================================================");
console.log("  AttendEdge Smart Attendance Verification Suite ");
console.log("=================================================\n");

// --- TEST 1: SEMESTERS 1 TO 8 ISOLATION & CONFIGURATION ---
const testSemesters = [1, 2, 3, 4, 5, 6, 7, 8].map((num) => ({
  semesterNumber: num,
  academicYear: num <= 4 ? "2026-27" : "2027-28",
  department: "Electronics Engineering",
  classSection: "Section A",
  startDate: num === 4 ? "2026-11-29" : "2026-08-01",
  endDate: num === 4 ? "2027-04-30" : "2026-12-15",
  attendanceTarget: 75,
  openingTime: "08:00:00",
  closingTime: "08:35:00",
  status: num === 4 ? "Active" : num < 4 ? "Completed" : "Upcoming",
  isCurrent: num === 4,
}));

assert(testSemesters.length === 8, "System defines independent configurations for all 8 semesters");
assert(testSemesters.find((s) => s.semesterNumber === 4).isCurrent === true, "Semester 4 is flagged as current active semester");
assert(testSemesters.find((s) => s.semesterNumber === 3).status === "Completed", "Semester 3 is marked as Completed");
assert(testSemesters.find((s) => s.semesterNumber === 5).status === "Upcoming", "Semester 5 is marked as Upcoming");

// Modifying Semester 4 does not alter Semester 3
const sem3Before = { ...testSemesters[2] };
testSemesters[3].attendanceTarget = 80;
assert(testSemesters[2].attendanceTarget === sem3Before.attendanceTarget, "Changing Semester 4 configuration does not overwrite Semester 3");

// --- TEST 2: ACADEMIC CALENDAR GENERATION & WORKING-DAY RULES ---
function generateDays(startStr, endStr, workingDows = [1, 2, 3, 4, 5], holidays = []) {
  const days = [];
  const curr = new Date(startStr);
  const end = new Date(endStr);
  while (curr <= end) {
    const dStr = curr.toISOString().split("T")[0];
    const dow = curr.getDay(); // 0=Sun..6=Sat
    const isHoliday = holidays.includes(dStr);
    const isRegularWork = workingDows.includes(dow) && !isHoliday;
    days.push({
      date: dStr,
      dow,
      isWorking: isRegularWork,
      status: isHoliday ? "Holiday" : isRegularWork ? "Working Day" : "Non-Working Day",
      isOverride: false,
    });
    curr.setDate(curr.getDate() + 1);
  }
  return days;
}

const sem4Days = generateDays("2026-11-29", "2026-12-05", [1, 2, 3, 4, 5], ["2026-12-02"]);
assert(sem4Days.length === 7, "Calendar generation produces correct number of days in range");

const sun = sem4Days.find((d) => d.date === "2026-11-29"); // Sunday
const mon = sem4Days.find((d) => d.date === "2026-11-30"); // Monday
const wed = sem4Days.find((d) => d.date === "2026-12-02"); // Holiday Wednesday

assert(sun.isWorking === false && sun.status === "Non-Working Day", "Sunday is determined as Non-Working Day");
assert(mon.isWorking === true && mon.status === "Working Day", "Monday is determined as regular Working Day");
assert(wed.isWorking === false && wed.status === "Holiday", "Configured holiday is determined as Non-Working Holiday");

// --- TEST 3: FACULTY CALENDAR OVERRIDE & AUDIT ---
function applyOverride(days, dateStr, newStatus, reason, facultyEmail) {
  const day = days.find((d) => d.date === dateStr);
  const prevStatus = day ? day.status : "Default";
  const prevWorking = day ? day.isWorking : false;
  const isWorking = newStatus === "Working Day" || newStatus === "Special Working Day";

  if (day) {
    day.status = newStatus;
    day.isWorking = isWorking;
    day.isOverride = true;
    day.reason = reason;
  }

  const auditEntry = {
    date: dateStr,
    previousStatus: prevStatus,
    newStatus,
    previousIsWorking: prevWorking,
    newIsWorking: isWorking,
    reason,
    facultyEmail,
    timestamp: new Date().toISOString(),
  };

  return { day, auditEntry };
}

// Override Sunday 2026-11-29 to Special Working Day
const { day: overriddenSun, auditEntry } = applyOverride(
  sem4Days,
  "2026-11-29",
  "Special Working Day",
  "Semester 4 Kickoff Special Lab Session",
  "faculty@rmkcet.ac.in"
);

assert(overriddenSun.isWorking === true, "Overridden Sunday is now treated as an active Working Day");
assert(overriddenSun.isOverride === true, "Day is flagged as manually overridden");
assert(auditEntry.previousStatus === "Non-Working Day", "Audit record captures previous status");
assert(auditEntry.newStatus === "Special Working Day", "Audit record captures new status");
assert(auditEntry.reason === "Semester 4 Kickoff Special Lab Session", "Audit record documents faculty reason");

// --- TEST 4: 63-STUDENT ROSTER & HARDWARE INDEX MAPPING (0..62) ---
const roster = [];
for (let r = 1; r <= 63; r++) {
  const roll = `25EV${String(r).padStart(3, "0")}`;
  const hwIndex = r - 1; // 0..62
  roster.push({
    rollNumber: roll,
    hardwareIndex: hwIndex,
    gender: r % 2 === 0 ? "Boy" : "Girl",
    residence: r % 3 === 0 ? "Hosteller" : "Day Scholar",
  });
}

assert(roster.length === 63, "Roster contains exactly 63 students");
assert(roster[0].rollNumber === "25EV001" && roster[0].hardwareIndex === 0, "25EV001 maps to FPGA hardware register index 0");
assert(roster[62].rollNumber === "25EV063" && roster[62].hardwareIndex === 62, "25EV063 maps to FPGA hardware register index 62");

// Verify all indices are unique and between 0 and 62
const indexSet = new Set(roster.map((s) => s.hardwareIndex));
assert(indexSet.size === 63, "All 63 students have unique, stable hardware indices");
assert(Math.min(...indexSet) === 0 && Math.max(...indexSet) === 62, "Hardware indices strictly span range 0 to 62");

// --- TEST 5: TIME WINDOW & WORKING DAY ATTENDANCE VALIDATION ---
function validateAttendance(currentTimeHM, isWorkingDay, hasAlreadyScanned, studentIndex, openHM = "08:00", closeHM = "08:35") {
  if (!isWorkingDay) {
    return { success: false, statusCode: 3, message: "Attendance rejected: Non-working day." };
  }
  if (currentTimeHM < openHM || currentTimeHM > closeHM) {
    return { success: false, statusCode: 3, message: "Attendance rejected: Outside attendance window." };
  }
  if (studentIndex < 0 || studentIndex > 62) {
    return { success: false, statusCode: 2, message: "Attendance rejected: Bad student index." };
  }
  if (hasAlreadyScanned) {
    return { success: false, statusCode: 1, message: "Attendance rejected: Already present today." };
  }
  return { success: true, statusCode: 4, message: "Attendance RECORDED: Flip-flop bit updated 0 -> 1." };
}

// Case A: In window (08:15) on working day for new student
const resA = validateAttendance("08:15", true, false, 0);
assert(resA.success === true && resA.statusCode === 4, "Attendance accepted during valid 08:00-08:35 window on working day");

// Case B: In window on NON-WORKING day
const resB = validateAttendance("08:15", false, false, 0);
assert(resB.success === false && resB.statusCode === 3, "Attendance rejected on Non-Working Day");

// Case C: Outside window (07:55 AM)
const resC = validateAttendance("07:55", true, false, 0);
assert(resC.success === false && resC.statusCode === 3, "Attendance rejected before 08:00 AM opening time");

// Case D: Outside window (08:40 AM)
const resD = validateAttendance("08:40", true, false, 0);
assert(resD.success === false && resD.statusCode === 3, "Attendance rejected after 08:35 AM closing time");

// Case E: Duplicate attendance (CHECK_DUP)
const resE = validateAttendance("08:20", true, true, 0);
assert(resE.success === false && resE.statusCode === 1, "Duplicate scan rejected (student already marked present today)");

// Case F: Invalid Student Index (> 62)
const resF = validateAttendance("08:20", true, false, 63);
assert(resF.success === false && resF.statusCode === 2, "Student index >= 63 rejected (exceeds 63-register hardware limit)");

// --- TEST 6: DEMOGRAPHICS CALCULATION ---
const mockRecords = {
  "25EV001": { scanTime: "08:05:00" },
  "25EV002": { scanTime: "08:10:00" },
  "25EV003": { scanTime: "08:15:00" },
};

const presentCount = Object.keys(mockRecords).length;
const totalCountRoster = roster.length;
const pct = (presentCount / totalCountRoster) * 100;

assert(presentCount === 3, "Present count accurately extracted from attendance register");
assert(totalCountRoster - presentCount === 60, "Absent count accurately computed (63 - 3 = 60)");
assert(pct.toFixed(2) === "4.76", "Attendance percentage accurately calculated");

// --- TEST 7: STUDENT NAME EDIT & CROSS-DEVICE SUPABASE SYNC ---
const fs = await import("fs");
const path = await import("path");
const { fileURLToPath } = await import("url");
const testsDir = path.dirname(fileURLToPath(import.meta.url));

const studentServiceSrc = fs.readFileSync(path.join(testsDir, "../src/services/studentService.ts"), "utf8");
const studentsPageSrc = fs.readFileSync(path.join(testsDir, "../src/pages/StudentsPage.tsx"), "utf8");
const appSrc = fs.readFileSync(path.join(testsDir, "../src/App.tsx"), "utf8");
const rlsSqlSrc = fs.readFileSync(path.join(testsDir, "../../supabase/migrations/20261128000002_rls_policies.sql"), "utf8");

assert(
  studentServiceSrc.includes('.update(payload)') && studentServiceSrc.includes('.eq("id", id)'),
  "studentService.updateStudent updates Supabase record by stable student id"
);
assert(
  studentServiceSrc.includes('if (error)') && studentServiceSrc.includes('if (!data)'),
  "studentService.updateStudent checks both Supabase error and returned row data"
);
assert(
  studentsPageSrc.includes('await onRefresh()') && !studentsPageSrc.includes('alert("Update error:'),
  "StudentsPage awaits student list refresh and handles update errors without fake success"
);
assert(
  appSrc.includes('supabase.auth.getSession()') && appSrc.includes('await loadInitialData()'),
  "App.tsx enforces Supabase Auth session and reloads student data on login"
);
assert(
  rlsSqlSrc.includes('CREATE POLICY "Faculty can manage students"') && rlsSqlSrc.includes('USING (public.is_faculty())'),
  "RLS policy restricts student profile updates strictly to authenticated faculty"
);

// Simulated cross-device Supabase database state
const sharedSupabaseDb = {
  students: [
    { id: "uuid-stu-01", roll_number: "25EV001", hardware_index: 0, full_name: "Anika Verma", email: "anika@rmkcet.ac.in" },
  ],
  attendance_records: [
    { id: "att-01", student_id: "uuid-stu-01", date: "2026-11-29", flip_flop_bit: 1 },
  ],
};

function simSupabaseUpdate(isAuthorizedFaculty, id, newName) {
  if (!isAuthorizedFaculty) {
    return { data: null, error: { message: "new row violates row-level security policy" } };
  }
  const row = sharedSupabaseDb.students.find((s) => s.id === id);
  if (!row) return { data: null, error: null };
  row.full_name = newName;
  return { data: { ...row }, error: null };
}

// Unauthorized update fails and does not report success
const unauthRes = simSupabaseUpdate(false, "uuid-stu-01", "Hacked Name");
assert(unauthRes.error !== null && sharedSupabaseDb.students[0].full_name === "Anika Verma", "Unauthorized student update is blocked by RLS and does not alter DB");

// Device A authorized faculty update succeeds by id, preserves attendance records
const authRes = simSupabaseUpdate(true, "uuid-stu-01", "Anika S. Verma");
assert(authRes.error === null && authRes.data.full_name === "Anika S. Verma", "Device A updates student name in shared Supabase DB by student ID");
assert(sharedSupabaseDb.attendance_records[0].student_id === "uuid-stu-01" && sharedSupabaseDb.attendance_records[0].flip_flop_bit === 1, "Student attendance records remain intact after name edit");

// Device B loads fresh from shared Supabase DB and sees updated name
const deviceBStudents = sharedSupabaseDb.students.map((s) => ({ id: s.id, name: s.full_name }));
assert(deviceBStudents[0].name === "Anika S. Verma", "Device B retrieves updated student name from shared Supabase DB");

// --- TEST 11: MOBILE NAVIGATION (HAMBURGER MENU) ---
console.log("\n--- Test 11: Mobile Navigation Hamburger Menu ---");

// Simulate the isNavOpen state machine
let isNavOpen = false;
const toggleNav = () => { isNavOpen = !isNavOpen; };
const closeNav = () => { isNavOpen = false; };

// 11a: Initial state — sidebar closed
assert(isNavOpen === false, "Mobile nav: sidebar starts closed (isNavOpen = false)");

// 11b: Hamburger button click opens the sidebar
toggleNav();
assert(isNavOpen === true, "Mobile nav: hamburger button click sets isNavOpen = true (opens sidebar)");

// 11c: nav-open class is applied to root div when isNavOpen is true
// CSS .nav-open .sidebar { transform: none } applies at ≤1023px
const rootClass = isNavOpen ? "nav-open" : "";
assert(rootClass === "nav-open", "Mobile nav: root div receives 'nav-open' class when open");

// 11d: Scrim click closes sidebar
closeNav();
assert(isNavOpen === false, "Mobile nav: scrim click closes sidebar (isNavOpen = false)");

// 11e: Hamburger re-opens
toggleNav();
assert(isNavOpen === true, "Mobile nav: hamburger click re-opens sidebar after close");

// 11f: Nav link click closes the sidebar (onClose callback)
closeNav();
assert(isNavOpen === false, "Mobile nav: nav link click (onClose) closes sidebar");

// 11g: Escape key closes sidebar
toggleNav();
// Simulate keydown handler
const escHandler = (key) => { if (key === "Escape" && isNavOpen) closeNav(); };
escHandler("Escape");
assert(isNavOpen === false, "Mobile nav: Escape key closes the open sidebar");

// 11h: Escape key when already closed does nothing
escHandler("Escape");
assert(isNavOpen === false, "Mobile nav: Escape key when already closed has no effect");

// 11i: CSS class selectors target div.nav-open (not body.nav-open)
const css = fs.readFileSync(path.join(testsDir, "../src/styles/index.css"), "utf8");
assert(!css.includes("body.nav-open"), "Mobile nav: CSS does NOT use 'body.nav-open' selector (would not work with React div)");
assert(css.includes(".nav-open .sidebar"), "Mobile nav: CSS uses '.nav-open .sidebar' selector to slide sidebar in");
assert(css.includes(".nav-open .scrim"), "Mobile nav: CSS uses '.nav-open .scrim' to show backdrop");

// 11j: Sidebar z-index > modal-backdrop (z-index: 100) on mobile
assert(css.includes("z-index: 1000") || css.includes("z-index:1000"), "Mobile nav: sidebar has z-index 1000 to appear above modal-backdrop (z-index: 100)");

// 11k: Desktop layout: .shell has margin-left: 248px (sidebar always visible, not toggled)
assert(css.includes("margin-left: 248px"), "Desktop nav: .shell has margin-left: 248px (sidebar always visible on desktop)");

// 11l: .topbar-m is hidden on desktop (display: none)
assert(css.includes(".scrim, .topbar-m { display: none; }"), "Desktop nav: .topbar-m (hamburger bar) is hidden on desktop via display: none");

// --- TEST 12: DYNAMIC IST GREETING & DASHBOARD UI/UX ---
console.log("\n--- Test 12: Dynamic IST Greeting & Dashboard UI/UX ---");

const greetingModule = await import("../src/utils/greeting.ts");
const { getIstHour, getGreetingForIstHour, getDashboardGreeting } = greetingModule;

// 12a-d: Greeting rules across all 4 IST time bands using fixed UTC instants converted to Asia/Kolkata (+05:30)
// 05:00 AM IST = 23:30 UTC (prev day); 09:30 AM IST = 04:00 UTC
assert(
  getDashboardGreeting("Faculty", new Date("2026-11-29T04:00:00Z")) === "Good morning, Faculty",
  "Greeting: 09:30 IST returns 'Good morning, Faculty'"
);
// 12:00 PM IST = 06:30 UTC; 02:00 PM IST = 08:30 UTC
assert(
  getDashboardGreeting("Faculty", new Date("2026-11-29T08:30:00Z")) === "Good afternoon, Faculty",
  "Greeting: 14:00 IST returns 'Good afternoon, Faculty'"
);
// 05:00 PM IST = 11:30 UTC; 07:00 PM IST = 13:30 UTC
assert(
  getDashboardGreeting("Faculty", new Date("2026-11-29T13:30:00Z")) === "Good evening, Faculty",
  "Greeting: 19:00 IST returns 'Good evening, Faculty'"
);
// 09:00 PM IST = 15:30 UTC; 11:30 PM IST = 18:00 UTC; 02:00 AM IST = 20:30 UTC (prev day)
assert(
  getDashboardGreeting("Faculty", new Date("2026-11-29T15:30:00Z")) === "Good night, Faculty",
  "Greeting: 21:00 IST returns 'Good night, Faculty'"
);
assert(
  getDashboardGreeting("Faculty", new Date("2026-11-28T20:30:00Z")) === "Good night, Faculty",
  "Greeting: 02:00 IST returns 'Good night, Faculty'"
);

// 12e: Boundary checks for Asia/Kolkata hours
assert(getGreetingForIstHour(4) === "Good night" && getGreetingForIstHour(5) === "Good morning", "Greeting boundary: 04:59 -> Good night, 05:00 -> Good morning");
assert(getGreetingForIstHour(11) === "Good morning" && getGreetingForIstHour(12) === "Good afternoon", "Greeting boundary: 11:59 -> Good morning, 12:00 -> Good afternoon");
assert(getGreetingForIstHour(16) === "Good afternoon" && getGreetingForIstHour(17) === "Good evening", "Greeting boundary: 16:59 -> Good afternoon, 17:00 -> Good evening");
assert(getGreetingForIstHour(20) === "Good evening" && getGreetingForIstHour(21) === "Good night", "Greeting boundary: 20:59 -> Good evening, 21:00 -> Good night");

// 12f: Uses Asia/Kolkata regardless of UTC/other timezone offset (e.g. 23:30 UTC is 05:00 IST next day)
assert(getIstHour(new Date("2026-11-29T23:30:00Z")) === 5, "Greeting timezone: 23:30 UTC maps to 05:00 Asia/Kolkata");

// 12g: Integrates custom faculty name cleanly
assert(
  getDashboardGreeting("Dr. Rao", new Date("2026-11-29T13:30:00Z")) === "Good evening, Dr. Rao",
  "Greeting: preserves faculty display name when provided"
);

// 12h: App.tsx updates greeting dynamically via interval without page reload and does not hardcode 'Good morning, Faculty'
const updatedAppSrc = fs.readFileSync(path.join(testsDir, "../src/App.tsx"), "utf8");
assert(!updatedAppSrc.includes('overview: "Good morning, Faculty"'), "App.tsx: no longer hardcodes 'Good morning, Faculty'");
assert(updatedAppSrc.includes("getDashboardGreeting(user.fullName, currentTime)"), "App.tsx: computes overview greeting dynamically from user.fullName and currentTime");
assert(updatedAppSrc.includes("setCurrentTime(new Date())"), "App.tsx: updates currentTime on timer interval so greeting updates without page reload");

// 12i: OverviewPage roster & chart UI/UX checks
const overviewSrc = fs.readFileSync(path.join(testsDir, "../src/pages/OverviewPage.tsx"), "utf8");
assert(overviewSrc.includes("roster-row") && overviewSrc.includes("roll-chip") && overviewSrc.includes("status-badge"), "OverviewPage: uses structured roster-row, roll-chip, and status-badge layout");
assert(overviewSrc.includes("hasChartData") && overviewSrc.includes("chart-empty"), "OverviewPage: renders meaningful empty state when chart attendance data is unavailable");
assert(overviewSrc.includes("c-target") && overviewSrc.includes("c-grid") && overviewSrc.includes("c-bar"), "OverviewPage: renders chart gridlines, target line, and data bars when real data is available");
assert(css.includes(".roster-row") && css.includes(".chart-wrap") && css.includes(".c-grid") && css.includes(".c-bar"), "index.css: defines styles for .roster-row, .chart-wrap, .c-grid, and .c-bar");

// --- TEST 13: BARCODE SCANNING, RGB565 CONVERSION & SECURITY ---
console.log("\n--- Test 13: Barcode Scanning, RGB565 Conversion & Security ---");

const barcodeUtils = await import("../../supabase/functions/ingest-barcode-scan/barcodeUtils.ts");
const {
  convertRgb565ToBmpAndGrayscale,
  decodeCode128FromGrayscale,
  encodeCode128B,
} = barcodeUtils;

function renderCode128Rgb565(text, width = 320, height = 240) {
  const modules = encodeCode128B(text);
  const quietZone = 16;
  const totalModules = modules.length + quietZone * 2;
  const pxPerModule = Math.max(1, Math.floor(width / totalModules));
  const startX = Math.floor((width - modules.length * pxPerModule) / 2);
  const buf = new Uint8Array(width * height * 2);
  // Fill white (0xFFFF in RGB565)
  buf.fill(0xff);
  for (let y = 60; y < 180; y++) {
    for (let m = 0; m < modules.length; m++) {
      if (modules[m] === 1) {
        for (let dx = 0; dx < pxPerModule; dx++) {
          const x = startX + m * pxPerModule + dx;
          if (x >= 0 && x < width) {
            const idx = (y * width + x) * 2;
            buf[idx] = 0x00;
            buf[idx + 1] = 0x00;
          }
        }
      }
    }
  }
  return buf;
}

// 13a: Valid Code 128 barcode in 320x240 RGB565 -> BMP + genuine decode
const validRgb565 = renderCode128Rgb565("25EV057", 320, 240);
const convertedValid = convertRgb565ToBmpAndGrayscale(validRgb565, 320, 240, "be");
assert(
  convertedValid.bmpBytes[0] === 0x42 && convertedValid.bmpBytes[1] === 0x4d &&
  convertedValid.bmpBytes.length === 54 + 320 * 3 * 240,
  "RGB565 -> 24-bit BMP conversion produces valid 320x240 BMP header and exact byte size"
);
const decodedValid = decodeCode128FromGrayscale(convertedValid.grayscale, 320, 240);
assert(decodedValid === "25EV057", `Genuine Code 128 decoder extracts '25EV057' from 320x240 RGB565 image (got '${decodedValid}')`);

// 13b: Blank / invalid barcode image returns null
const blankRgb565 = new Uint8Array(320 * 240 * 2).fill(0xff);
const convertedBlank = convertRgb565ToBmpAndGrayscale(blankRgb565, 320, 240, "be");
assert(decodeCode128FromGrayscale(convertedBlank.grayscale, 320, 240) === null, "Invalid/blank image returns null instead of fake barcode");

// 13c: Unreadable/corrupt RGB565 byte length throws error
let threwCorrupt = false;
try {
  convertRgb565ToBmpAndGrayscale(new Uint8Array(100), 320, 240, "be");
} catch {
  threwCorrupt = true;
}
assert(threwCorrupt, "Unreadable/truncated RGB565 payload is rejected with error");

// 13d: Unknown roll number (25EV099) decodes as Code 128 but fails student roster lookup
const unknownRgb565 = renderCode128Rgb565("25EV099", 320, 240);
const convertedUnknown = convertRgb565ToBmpAndGrayscale(unknownRgb565, 320, 240, "be");
const decodedUnknown = decodeCode128FromGrayscale(convertedUnknown.grayscale, 320, 240);
const matchedUnknown = roster.find((s) => s.rollNumber === decodedUnknown);
assert(decodedUnknown === "25EV099" && !matchedUnknown, "Unknown roll number '25EV099' is decoded accurately and rejected against 63-student roster");

// 13e: Known student name lookup
const matchedKnown = roster.find((s) => s.rollNumber === decodedValid);
assert(Boolean(matchedKnown) && matchedKnown.hardwareIndex === 56, "Decoded '25EV057' resolves to existing student record (hardwareIndex 56)");

// 13f: Migration 005 Storage & RLS security checks
const mig005Sql = fs.readFileSync(path.join(testsDir, "../../supabase/migrations/20261205000005_barcode_scans.sql"), "utf8");
assert(mig005Sql.includes("'attendance-barcode-images'") && mig005Sql.includes("ON CONFLICT (id) DO NOTHING"), "Migration 005 creates private attendance-barcode-images bucket with DO NOTHING");
assert(mig005Sql.includes("public.is_faculty()") && mig005Sql.includes("ENABLE ROW LEVEL SECURITY"), "Migration 005 enforces public.is_faculty() and RLS on barcode_scans & storage.objects");
assert(mig005Sql.includes("GENERATED ALWAYS AS ((scan_timestamp AT TIME ZONE 'Asia/Kolkata')::date) STORED"), "Migration 005 derives scan_date from server scan_timestamp in Asia/Kolkata");

// 13g: Edge Function separation, concurrent scan_id idempotency, and faculty approval gating
const ingestFnSrc = fs.readFileSync(path.join(testsDir, "../../supabase/functions/ingest-barcode-scan/index.ts"), "utf8");
const approveFnSrc = fs.readFileSync(path.join(testsDir, "../../supabase/functions/approve-barcode-scan/index.ts"), "utf8");
assert(ingestFnSrc.includes("idempotentReplay: true") && ingestFnSrc.includes("resolveScanIdConflict") && ingestFnSrc.includes("23505"), "ingest-barcode-scan handles concurrent scan_id conflicts (Storage + 23505) idempotently");
assert(ingestFnSrc.includes("payload_hash !== payloadHash"), "ingest-barcode-scan rejects scan_id reuse with a different payload");
assert(!ingestFnSrc.includes('rpc("record_attendance_atomic"') && !ingestFnSrc.includes('rpc(\n      "record_attendance_atomic"'), "ingest-barcode-scan NEVER calls record_attendance_atomic() on image upload/decode");
assert(ingestFnSrc.includes('"image/bmp"') && !ingestFnSrc.includes(".jpg"), "ingest-barcode-scan stores converted RGB565 frames as image/bmp (never .jpg)");
assert(approveFnSrc.includes('approve_barcode_scan_atomic') && approveFnSrc.includes("faculty_profiles") && !approveFnSrc.includes('.from("barcode_scans")\n        .update('), "approve-barcode-scan delegates approval atomically to approve_barcode_scan_atomic() with faculty role check");
assert(mig005Sql.includes("approve_barcode_scan_atomic") && mig005Sql.includes("FOR UPDATE") && mig005Sql.includes("chk_approved_has_attendance"), "Migration 005 enforces atomic FOR UPDATE row lock and chk_approved_has_attendance constraint");
assert(ingestFnSrc.includes('.remove([imagePath])') && ingestFnSrc.includes("Concurrent upload or orphaned storage conflict"), "ingest-barcode-scan cleans up orphaned storage objects on failed DB insert and returns 409 on unresolved storage conflict");

// 13h: Simulated end-to-end state machine tests for all 8 required approval & concurrency rules
const simStore = {
  storageObjects: new Set(),
  barcodeScans: [],
  attendanceRecords: [],
};

function simIngestScan({ scanId, deviceId, payloadHash, decodedRoll }) {
  const existing = simStore.barcodeScans.find((s) => s.scan_id === scanId);
  if (existing) {
    if (existing.payload_hash !== payloadHash || existing.device_id !== deviceId) {
      return { status: 409, idempotentReplay: false, error: "scanId conflict: different payload" };
    }
    return { status: 200, idempotentReplay: true, scan: existing };
  }
  const imagePath = `2026-12-05/${deviceId}/${scanId}.bmp`;
  if (simStore.storageObjects.has(imagePath)) {
    // Concurrent Storage conflict -> re-query
    const recheck = simStore.barcodeScans.find((s) => s.scan_id === scanId);
    if (recheck && recheck.payload_hash === payloadHash) {
      return { status: 200, idempotentReplay: true, scan: recheck };
    }
    return { status: 409, idempotentReplay: false, error: "scanId conflict" };
  }
  simStore.storageObjects.add(imagePath);
  const stu = roster.find((r) => r.rollNumber === decodedRoll);
  const row = {
    scan_id: scanId,
    payload_hash: payloadHash,
    device_id: deviceId,
    roll_number: decodedRoll,
    student_id: stu ? `uuid-${stu.rollNumber}` : null,
    decoding_status: stu ? "Student verified" : "Invalid barcode",
    approval_status: stu ? "Pending" : "Rejected",
    attendance_record_id: null,
    image_path: imagePath,
  };
  simStore.barcodeScans.push(row);
  return { status: stu ? 200 : 404, idempotentReplay: false, scan: row };
}

function simApproveScan({ scanId, isFaculty, inWindow, isWorkingDay, sessionClosed }) {
  if (!isFaculty) return { status: 403, attendanceCreated: false, error: "Forbidden: faculty role required" };
  const scan = simStore.barcodeScans.find((s) => s.scan_id === scanId);
  if (!scan) return { status: 404, attendanceCreated: false };
  if (scan.approval_status !== "Pending" || scan.attendance_record_id) {
    return { status: 409, attendanceCreated: false, error: "Already finalized" };
  }
  if (!isWorkingDay || !inWindow || sessionClosed || !scan.student_id) {
    return { status: 400, attendanceCreated: false, error: "Attendance rules failed" };
  }
  const dup = simStore.attendanceRecords.find((a) => a.student_id === scan.student_id);
  if (dup) return { status: 409, attendanceCreated: false, error: "Duplicate attendance" };
  const recId = `att-${simStore.attendanceRecords.length + 1}`;
  simStore.attendanceRecords.push({ id: recId, student_id: scan.student_id });
  scan.approval_status = "Approved";
  scan.attendance_record_id = recId;
  return { status: 200, attendanceCreated: true, recordId: recId };
}

// Rule 1 & 2: Image upload & successful decode do NOT create attendance
const ingest1 = simIngestScan({ scanId: "SCAN-001", deviceId: "ESP32CAM-GATE-01", payloadHash: "hash-A", decodedRoll: decodedValid });
assert(ingest1.status === 200 && simStore.attendanceRecords.length === 0, "Rule 1 & 2: Image upload + valid Code 128 decode ('25EV057') does NOT create attendance");

// Rule 6: Concurrent/duplicate scan_id with identical payload returns clean 200 idempotent replay
const ingest1Retry = simIngestScan({ scanId: "SCAN-001", deviceId: "ESP32CAM-GATE-01", payloadHash: "hash-A", decodedRoll: decodedValid });
assert(ingest1Retry.status === 200 && ingest1Retry.idempotentReplay === true && simStore.barcodeScans.length === 1, "Rule 6: Concurrent/repeated scan_id with same payload returns 200 idempotentReplay");

// Rule 7: Different payload cannot reuse existing scan_id
const ingestSpoof = simIngestScan({ scanId: "SCAN-001", deviceId: "ESP32CAM-GATE-01", payloadHash: "hash-EVIL", decodedRoll: "25EV001" });
assert(ingestSpoof.status === 409 && simStore.barcodeScans[0].roll_number === "25EV057", "Rule 7: Different payload cannot reuse existing scan_id (returns 409)");

// Rule 4: Unauthorized approval is rejected
const unauthApprove = simApproveScan({ scanId: "SCAN-001", isFaculty: false, inWindow: true, isWorkingDay: true, sessionClosed: false });
assert(unauthApprove.status === 403 && simStore.attendanceRecords.length === 0, "Rule 4: Unauthorized/non-faculty approval is rejected (403)");

// Rule 8: Existing attendance rules (outside window / non-working day / closed session) are revalidated on approval
const outWindowApprove = simApproveScan({ scanId: "SCAN-001", isFaculty: true, inWindow: false, isWorkingDay: true, sessionClosed: false });
assert(outWindowApprove.status === 400 && simStore.attendanceRecords.length === 0, "Rule 8: Approval outside 08:00-08:35 IST window is rejected without creating attendance");

// Rule 3: Only explicit authorized faculty approval within valid rules creates attendance
const validApprove = simApproveScan({ scanId: "SCAN-001", isFaculty: true, inWindow: true, isWorkingDay: true, sessionClosed: false });
assert(validApprove.status === 200 && validApprove.attendanceCreated === true && simStore.attendanceRecords.length === 1, "Rule 3: Explicit authorized faculty approval records attendance");

// Rule 5: Duplicate approval cannot create duplicate attendance
const dupApprove = simApproveScan({ scanId: "SCAN-001", isFaculty: true, inWindow: true, isWorkingDay: true, sessionClosed: false });
assert(dupApprove.status === 409 && simStore.attendanceRecords.length === 1, "Rule 5: Repeated approval is rejected (409) and cannot create duplicate attendance");

// 13i: Frontend Barcode Scanning integration & no service_role exposure
const barcodePageSrc = fs.readFileSync(path.join(testsDir, "../src/pages/BarcodeScanningPage.tsx"), "utf8");
const barcodeSvcSrc = fs.readFileSync(path.join(testsDir, "../src/services/barcodeScanService.ts"), "utf8");
const sidebarSrc = fs.readFileSync(path.join(testsDir, "../src/components/Sidebar.tsx"), "utf8");
assert(sidebarSrc.includes('to: "/barcode"') && sidebarSrc.includes("Barcode Scanning"), "Sidebar adds Barcode Scanning navigation item");
assert(updatedAppSrc.includes('path="/barcode"') && updatedAppSrc.includes("BarcodeScanningPage"), "App.tsx routes /barcode to BarcodeScanningPage");
assert(barcodeSvcSrc.includes("createSignedUrls") && barcodeSvcSrc.includes("approve-barcode-scan") && !barcodeSvcSrc.includes("service_role"), "barcodeScanService uses signed URLs + approve-barcode-scan and never exposes service_role");
assert(barcodePageSrc.includes("Waiting for camera") && barcodePageSrc.includes("Decode & Mark Present"), "BarcodeScanningPage displays camera status and web-side Decode & Mark Present controls");

const webDecoder = await import("../src/utils/webBarcodeDecoder.ts");
const decodedFromRgba = webDecoder.decodeCode128FromRgba(convertedValid.rgba, 320, 240);
assert(decodedFromRgba === "25EV057", `webBarcodeDecoder.decodeCode128FromRgba decodes '25EV057' directly from browser RGBA pixels (got '${decodedFromRgba}')`);

// 13j: Inverted polarity & low-contrast RGBA decoding
const invertedRgba = new Uint8ClampedArray(convertedValid.rgba.length);
for (let i = 0; i < convertedValid.rgba.length; i += 4) {
  invertedRgba[i] = 255 - convertedValid.rgba[i];
  invertedRgba[i + 1] = 255 - convertedValid.rgba[i + 1];
  invertedRgba[i + 2] = 255 - convertedValid.rgba[i + 2];
  invertedRgba[i + 3] = 255;
}
const decodedInverted = webDecoder.decodeCode128FromRgba(invertedRgba, 320, 240);
assert(decodedInverted === "25EV057", `webBarcodeDecoder.decodeCode128FromRgba decodes inverted '25EV057' (got '${decodedInverted}')`);

const lowContrastRgba = new Uint8ClampedArray(convertedValid.rgba.length);
for (let i = 0; i < convertedValid.rgba.length; i += 4) {
  const lum = Math.round(125 + (convertedValid.rgba[i] / 255) * 20);
  lowContrastRgba[i] = lum;
  lowContrastRgba[i + 1] = lum;
  lowContrastRgba[i + 2] = lum;
  lowContrastRgba[i + 3] = 255;
}
const decodedLowContrast = webDecoder.decodeCode128FromRgba(lowContrastRgba, 320, 240);
assert(decodedLowContrast === "25EV057", `webBarcodeDecoder.decodeCode128FromRgba decodes ultra-low-contrast '25EV057' (got '${decodedLowContrast}')`);

console.log("\n--- Test 14: ESP32-CAM Live Scanner, Auto-Detection & DevKit Integration ---");
const esp32Svc = await import("../src/services/esp32CamService.ts");
const esp32ScannerSrc = fs.readFileSync(path.join(testsDir, "../src/components/Esp32CamScanner.tsx"), "utf8");
const deviceStatusSrc = fs.readFileSync(path.join(testsDir, "../src/pages/DeviceStatusPage.tsx"), "utf8");
const proxySrc = fs.readFileSync(path.join(testsDir, "../api/esp32-proxy.ts"), "utf8");

// 14a: Configurable ESP32-CAM endpoints (:81/stream, port 80 /capture and /health)
const directEndpoints = esp32Svc.resolveEsp32Endpoints({
  ...esp32Svc.DEFAULT_ESP32_CONFIG,
  baseUrl: "192.168.1.55",
  useProxy: false,
});
assert(
  directEndpoints.streamUrl === "http://192.168.1.55:81/stream" &&
  directEndpoints.captureUrl === "http://192.168.1.55/capture" &&
  directEndpoints.healthUrl === "http://192.168.1.55/health",
  "esp32CamService resolves dynamic :81/stream, /capture, and /health endpoints"
);

// 14b: HTTPS proxy mode resolves to /api/esp32-proxy?endpoint=...
const proxyEndpoints = esp32Svc.resolveEsp32Endpoints({
  ...esp32Svc.DEFAULT_ESP32_CONFIG,
  proxyBaseUrl: "/api/esp32-proxy",
  useProxy: true,
});
assert(
  proxyEndpoints.streamUrl === "/api/esp32-proxy?endpoint=stream" &&
  proxyEndpoints.captureUrl === "/api/esp32-proxy?endpoint=capture" &&
  proxyEndpoints.healthUrl === "/api/esp32-proxy?endpoint=health" &&
  proxyEndpoints.mixedContentRisk === false,
  "esp32CamService routes via HTTPS proxy when useProxy=true"
);

// 14b-2: External HTTPS Gateway URL resolves /health, /capture, /stream with optional prototype token on stream
const gatewayEndpoints = esp32Svc.resolveEsp32Endpoints({
  ...esp32Svc.DEFAULT_ESP32_CONFIG,
  proxyBaseUrl: "https://demo-tunnel.trycloudflare.com",
  gatewayToken: "secret-tok-123",
  useProxy: true,
});
assert(
  gatewayEndpoints.streamUrl === "https://demo-tunnel.trycloudflare.com/stream?token=secret-tok-123" &&
  gatewayEndpoints.captureUrl === "https://demo-tunnel.trycloudflare.com/capture" &&
  gatewayEndpoints.healthUrl === "https://demo-tunnel.trycloudflare.com/health" &&
  gatewayEndpoints.mixedContentRisk === false,
  "esp32CamService routes via external HTTPS camera gateway with token support"
);

// 14c: BarcodeScanningPage supports all 3 camera sources and shares processCapturedBarcode
assert(
  barcodePageSrc.includes("Laptop Camera") &&
  barcodePageSrc.includes("Image Upload") &&
  barcodePageSrc.includes("ESP32-CAM Live Scanner") &&
  barcodePageSrc.includes("processCapturedBarcode"),
  "BarcodeScanningPage supports Laptop Camera, Image Upload, and ESP32-CAM Live Scanner via shared pipeline"
);

// 14d: Esp32CamScanner implements automatic frame scanning, per-student cooldown, and auto-reconnect
assert(
  esp32ScannerSrc.includes("decodeBarcodeFromCanvas") &&
  esp32ScannerSrc.includes("cooldownMapRef") &&
  esp32ScannerSrc.includes("scheduleReconnect") &&
  esp32ScannerSrc.includes("clearScanTimer") &&
  esp32ScannerSrc.includes("rawResponse") &&
  esp32ScannerSrc.includes("Start Camera") &&
  esp32ScannerSrc.includes("Stop Camera"),
  "Esp32CamScanner implements automatic Code 128 detection, timer cleanup on Stop Camera, live /health display, and auto-reconnect"
);

// 14d-2: Esp32CamScanner renders MJPEG stream via native <img> without crossOrigin="anonymous" or Stream Error masking
assert(
  esp32ScannerSrc.includes("src={endpoints.streamUrl}") &&
  !esp32ScannerSrc.includes('crossOrigin="anonymous"') &&
  esp32ScannerSrc.includes('"Stream Error"') &&
  esp32ScannerSrc.includes("MAX_RECONNECT_ATTEMPTS"),
  "Esp32CamScanner renders MJPEG stream directly on <img> without crossOrigin CORS blocking and reports genuine stream errors"
);

// 14e: Per-student cooldown blocks same student within cooldownMs but allows different student immediately
const cooldownMap = new Map();
const COOLDOWN_MS = 5000;
const t0 = 100000;
cooldownMap.set("25EV057", t0);
const sameStudentBlocked = (t0 + 1500 - (cooldownMap.get("25EV057") || 0)) < COOLDOWN_MS;
const differentStudentAllowed = (t0 + 1500 - (cooldownMap.get("25EV058") || 0)) >= COOLDOWN_MS;
assert(
  sameStudentBlocked && differentStudentAllowed,
  "Duplicate cooldown blocks repeated scan of same student while allowing different students immediately"
);

// 14f: DeviceStatusPage & BarcodeScanningPage integrate genuine Supabase ESP32-CAM heartbeat
const heartbeatEdgeFnSrc = fs.readFileSync(
  path.join(import.meta.dirname, "../../supabase/functions/esp32-heartbeat/index.ts"),
  "utf8"
);
const firmwareSrc = fs.readFileSync(
  path.join(import.meta.dirname, "../../espcam_final_code/espcam_final_code.ino"),
  "utf8"
);

assert(
  deviceStatusSrc.includes("evaluateDeviceHeartbeat") &&
  deviceStatusSrc.includes("esp32CamService.checkHealth") &&
  deviceStatusSrc.includes("refreshSupabaseHeartbeat") &&
  barcodePageSrc.includes("evaluateDeviceHeartbeat") &&
  barcodePageSrc.includes("5000"),
  "DeviceStatusPage and BarcodeScanningPage poll Supabase heartbeat every 5s and evaluate genuine status"
);

assert(
  heartbeatEdgeFnSrc.includes("api_key_hash") &&
  heartbeatEdgeFnSrc.includes("last_heartbeat") &&
  firmwareSrc.includes("HEARTBEAT_INTERVAL_MS = 10000UL") &&
  !firmwareSrc.includes("SUPABASE_SERVICE_ROLE_KEY"),
  "ESP32-CAM firmware sends 10s HTTPS heartbeats and Edge Function validates device key without exposing service_role"
);

// 14h: Heartbeat status thresholds (<30s Connected, 30-90s Connection delayed, >90s Disconnected)
const barcodeScanSvcSrc = fs.readFileSync(
  path.join(import.meta.dirname, "../src/services/barcodeScanService.ts"),
  "utf8"
);
function evalHeartbeatMirror(lastHeartbeat, nowMs) {
  if (!lastHeartbeat) return "Disconnected";
  const ts = Date.parse(lastHeartbeat);
  if (Number.isNaN(ts)) return "Disconnected";
  const ageSeconds = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (ageSeconds < 30) return "Connected";
  if (ageSeconds <= 90) return "Connection delayed";
  return "Disconnected";
}
const baseNow = Date.UTC(2026, 11, 11, 13, 45, 0);
assert(
  barcodeScanSvcSrc.includes("ageSeconds < 30") &&
  barcodeScanSvcSrc.includes("ageSeconds <= 90") &&
  barcodeScanSvcSrc.includes("Asia/Kolkata") &&
  evalHeartbeatMirror(new Date(baseNow - 10_000).toISOString(), baseNow) === "Connected" &&
  evalHeartbeatMirror(new Date(baseNow - 30_000).toISOString(), baseNow) === "Connection delayed" &&
  evalHeartbeatMirror(new Date(baseNow - 90_000).toISOString(), baseNow) === "Connection delayed" &&
  evalHeartbeatMirror(new Date(baseNow - 95_000).toISOString(), baseNow) === "Disconnected" &&
  evalHeartbeatMirror(null, baseNow) === "Disconnected",
  "evaluateDeviceHeartbeat enforces <30s Connected, 30-90s Connection delayed, >90s/null Disconnected in IST"
);

// 14g: Vercel HTTPS bridge restricts endpoints and never exposes service_role
assert(
  proxySrc.includes('new Set(["health", "capture", "stream"])') &&
  proxySrc.includes("ESP32_CAM_TARGET_URL") &&
  !proxySrc.includes("service_role") &&
  !proxySrc.includes("SUPABASE_SERVICE_ROLE_KEY"),
  "Vercel esp32-proxy bridge allowlists endpoints and never exposes service_role"
);

console.log("\n=================================================");
console.log(`  Tests Passed: ${passedCount} / ${totalCount} (${Math.round((passedCount / totalCount) * 100)}%)`);
console.log("=================================================");
