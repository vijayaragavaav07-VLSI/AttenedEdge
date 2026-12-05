import React, { useState, useEffect } from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { CheckCircle2, AlertTriangle, Menu } from "lucide-react";
import { Sidebar } from "./components/Sidebar";
import { Header } from "./components/Header";
import { Toasts, ToastItem } from "./components/Toasts";
import { OverviewPage } from "./pages/OverviewPage";
import { DailyAttendancePage } from "./pages/DailyAttendancePage";
import { StudentsPage } from "./pages/StudentsPage";
import { WeeklyReportsPage } from "./pages/WeeklyReportsPage";
import { MonthlyPerformancePage } from "./pages/MonthlyPerformancePage";
import { SemesterAnalyticsPage } from "./pages/SemesterAnalyticsPage";
import { PdfReportsPage } from "./pages/PdfReportsPage";
import { DeviceStatusPage } from "./pages/DeviceStatusPage";
import { BarcodeScanningPage } from "./pages/BarcodeScanningPage";
import { SettingsPage } from "./pages/SettingsPage";
import { LoginPage } from "./pages/LoginPage";
import { Student, Semester } from "./types";
import { studentService } from "./services/studentService";
import { semesterService } from "./services/semesterService";
import { attendanceService } from "./services/attendanceService";
import { isSupabaseConfigured, supabase } from "./services/supabaseClient";
import { getDashboardGreeting } from "./utils/greeting";

export const AppContent: React.FC = () => {
  const [user, setUser] = useState<{ id: string; email: string; fullName: string; role: string; isDemo?: boolean } | null>(() => {
    if (isSupabaseConfigured) return null;
    const saved = localStorage.getItem("attendedge_user");
    return saved ? JSON.parse(saved) : { id: "faculty-default", email: "faculty-vlsi@rmkcet.ac.in", fullName: "Faculty", role: "faculty", isDemo: true };
  });
  const [authReady, setAuthReady] = useState<boolean>(!isSupabaseConfigured);

  const [students, setStudents] = useState<Student[]>([]);
  const [semester, setSemester] = useState<Semester | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(attendanceService.getTodayString());
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [clockTime, setClockTime] = useState<string>(attendanceService.getCurrentTimeString());
  const [currentTime, setCurrentTime] = useState<Date>(() => new Date());
  const [isNavOpen, setIsNavOpen] = useState(false);

  const location = useLocation();

  // Close sidebar on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isNavOpen) setIsNavOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isNavOpen]);

  useEffect(() => {
    let subscription: { unsubscribe: () => void } | null = null;

    if (isSupabaseConfigured) {
      localStorage.removeItem("attendedge_user");
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session?.user) {
          setUser({
            id: session.user.id,
            email: session.user.email || "",
            fullName: session.user.user_metadata?.full_name || "Faculty",
            role: "faculty",
            isDemo: false,
          });
          loadInitialData();
        } else {
          setUser(null);
        }
        setAuthReady(true);
      });

      const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
        if (session?.user) {
          setUser({
            id: session.user.id,
            email: session.user.email || "",
            fullName: session.user.user_metadata?.full_name || "Faculty",
            role: "faculty",
            isDemo: false,
          });
        } else {
          setUser(null);
          setStudents([]);
        }
      });
      subscription = authListener.subscription;
    } else {
      loadInitialData();
    }

    // Clock interval (also drives dynamic IST greeting without page reloads)
    const timer = setInterval(() => {
      setClockTime(attendanceService.getCurrentTimeString());
      setCurrentTime(new Date());
    }, 1000);

    return () => {
      clearInterval(timer);
      subscription?.unsubscribe();
    };
  }, []);

  const loadInitialData = async () => {
    try {
      const sem = await semesterService.getCurrentSemester();
      setSemester(sem);
    } catch (err: any) {
      addToast(err?.message || "Failed to load semester configuration.", "bad");
    }

    try {
      const stus = await studentService.getStudents();
      setStudents(stus);
    } catch (err: any) {
      addToast(err?.message || "Failed to load students from Supabase.", "bad");
    }
  };

  const addToast = (message: string, type: "ok" | "warn" | "bad" | "info" = "info") => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  const handleLoginSuccess = async (loggedInUser: any) => {
    setUser(loggedInUser);
    if (!isSupabaseConfigured) {
      localStorage.setItem("attendedge_user", JSON.stringify(loggedInUser));
    }
    await loadInitialData();
  };

  const handleLogout = async () => {
    if (isSupabaseConfigured) {
      await supabase.auth.signOut();
    }
    setUser(null);
    setStudents([]);
    localStorage.removeItem("attendedge_user");
    addToast("You have been logged out.", "info");
  };

  if (!authReady) {
    return null;
  }

  if (!user) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} onToast={addToast} />;
  }

  // Determine current page title
  const path = location.pathname.replace(/^\//, "") || "overview";
  const overviewGreeting = getDashboardGreeting(user.fullName, currentTime);
  const titles: Record<string, string> = {
    overview: overviewGreeting,
    daily: "Daily Attendance",
    students: "Student Roster",
    weekly: "Weekly Reports",
    monthly: "Monthly Performance",
    semester: "Semester Analytics",
    pdf: "PDF Reports",
    barcode: "Barcode Scanning",
    device: "Device Status",
    settings: "Settings",
  };
  const pageTitle = titles[path] || overviewGreeting;

  return (
    <div className={isNavOpen ? "nav-open" : ""}>
      <a className="skip" href="#main">Skip to content</a>

      <Sidebar
        onLogout={handleLogout}
        userEmail={user.email}
        isSupabaseAuth={!user.isDemo && isSupabaseConfigured}
        onClose={() => setIsNavOpen(false)}
      />

      <div className="scrim" onClick={() => setIsNavOpen(false)}></div>

      <div className="shell">
        {/* Environment Banner */}
        {!user.isDemo && isSupabaseConfigured ? (
          <div className="env-banner env-banner-prod" role="status">
            <CheckCircle2 size={16} />
            <span>
              <strong>SUPABASE AUTHENTICATED:</strong> Verified session for <strong>{user.email}</strong>. Row Level Security policies enforced.
            </span>
          </div>
        ) : (
          <div className="env-banner env-banner-demo" role="status">
            <AlertTriangle size={16} />
            <span>
              <strong>LOCAL DEMO MODE ACTIVE:</strong> Offline simulated environment. Connect Supabase credentials in <code>.env</code> for live cloud deployment.
            </span>
          </div>
        )}

        <div className="topbar-m">
          <button className="icon-btn" onClick={() => setIsNavOpen(!isNavOpen)}>
            <Menu size={18} />
          </button>
          <b>AttendEdge</b>
        </div>

        <main id="main" tabIndex={-1}>
          <Header
            title={pageTitle}
            subtitle={path === "overview" ? "FSM Hardware Overview" : pageTitle}
            semester={semester}
            selectedDate={selectedDate}
            onDateChange={setSelectedDate}
            isCloudConnected={isSupabaseConfigured}
            isFpgaConnected={false}
            clockTime={clockTime}
          />

          <Routes>
            <Route
              path="/overview"
              element={
                <OverviewPage
                  students={students}
                  semester={semester}
                  selectedDate={selectedDate}
                  onOpenDaily={() => {}}
                />
              }
            />
            <Route
              path="/daily"
              element={
                <DailyAttendancePage
                  students={students}
                  semester={semester}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                  onToast={addToast}
                />
              }
            />
            <Route
              path="/students"
              element={
                <StudentsPage
                  students={students}
                  onRefresh={loadInitialData}
                  onToast={addToast}
                />
              }
            />
            <Route
              path="/weekly"
              element={
                <WeeklyReportsPage
                  semester={semester}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                  userEmail={user.email}
                  onToast={addToast}
                />
              }
            />
            <Route
              path="/monthly"
              element={
                <MonthlyPerformancePage
                  semester={semester}
                  students={students}
                  onToast={addToast}
                />
              }
            />
            <Route
              path="/semester"
              element={
                <SemesterAnalyticsPage
                  students={students}
                  onToast={addToast}
                />
              }
            />
            <Route
              path="/pdf"
              element={
                <PdfReportsPage
                  students={students}
                  semester={semester}
                  selectedDate={selectedDate}
                  onToast={addToast}
                />
              }
            />
            <Route
              path="/barcode"
              element={<BarcodeScanningPage onToast={addToast} />}
            />
            <Route
              path="/device"
              element={<DeviceStatusPage onToast={addToast} />}
            />
            <Route
              path="/settings"
              element={
                <SettingsPage
                  currentSemester={semester}
                  onSemesterChange={setSemester}
                  onToast={addToast}
                />
              }
            />
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Routes>
        </main>
      </div>

      <Toasts toasts={toasts} />
    </div>
  );
};

export default function App() {
  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
}
