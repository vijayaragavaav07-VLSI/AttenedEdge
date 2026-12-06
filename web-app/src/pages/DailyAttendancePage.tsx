import React, { useState, useEffect } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Search,
  Download,
  FileText,
  RotateCcw,
  Users,
  Home,
  Sun,
  User,
  Cpu,
  Info,
} from "lucide-react";
import { Student, Semester, AttendanceRecord } from "../types";
import { attendanceService } from "../services/attendanceService";
import { pdfReportService } from "../services/pdfReportService";
import { Modal } from "../components/Modal";

interface DailyAttendancePageProps {
  students: Student[];
  semester: Semester | null;
  selectedDate: string;
  onDateChange: (d: string) => void;
  onToast: (msg: string, type: "ok" | "warn" | "bad" | "info") => void;
}

export const DailyAttendancePage: React.FC<DailyAttendancePageProps> = ({
  students,
  semester,
  selectedDate,
  onDateChange,
  onToast,
}) => {
  const [records, setRecords] = useState<Record<string, AttendanceRecord>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "present" | "absent">("all");
  const [residenceFilter, setResidenceFilter] = useState<string>("all");
  const [statFilter, setStatFilter] = useState<string>("all");
  const [selectedStudentBit, setSelectedStudentBit] = useState<string | null>(null);
  const [inspectStudent, setInspectStudent] = useState<Student | null>(null);
  const [isSessionOpen, setIsSessionOpen] = useState(true);

  useEffect(() => {
    loadAttendance();
    const onUpdated = () => loadAttendance();
    window.addEventListener("attendedge-attendance-updated", onUpdated);
    return () => window.removeEventListener("attendedge-attendance-updated", onUpdated);
  }, [selectedDate, semester]);

  const loadAttendance = async () => {
    const recs = await attendanceService.getRecordsForDate(selectedDate);
    setRecords(recs);

    if (semester) {
      const session = await attendanceService.getSession(semester.id, selectedDate);
      setIsSessionOpen(session.sessionStatus !== "Closed");
    }
  };

  const shiftDate = (delta: number) => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() + delta);
    onDateChange(d.toISOString().split("T")[0]);
  };

  const handleToggleSession = async () => {
    if (!semester) return;
    if (isSessionOpen) {
      await attendanceService.closeSession(semester.id, selectedDate);
      setIsSessionOpen(false);
      onToast(`Attendance session closed for ${selectedDate}.`, "info");
    } else {
      await attendanceService.openSession(semester.id, selectedDate);
      setIsSessionOpen(true);
      onToast(`Attendance session opened for ${selectedDate}.`, "ok");
    }
  };

  const handleResetDay = async () => {
    if (confirm(`Reset all attendance records for ${selectedDate} and clear 64-bit register flip-flops back to 0?`)) {
      const count = await attendanceService.resetDay(selectedDate);
      await loadAttendance();
      onToast(`Day reset: ${count} record(s) cleared. Register set to 0.`, "ok");
    }
  };

  // Demographic stats calculations
  const demographics = attendanceService.calculateDemographics(students, records);

  // Filter students
  const filteredStudents = students.filter((s) => {
    const isPresent = Boolean(records[s.rollNumber]);

    // Status filter
    if (statusFilter === "present" && !isPresent) return false;
    if (statusFilter === "absent" && isPresent) return false;

    // Residence filter
    if (residenceFilter !== "all" && s.residence !== residenceFilter) return false;

    // Stat card filter
    if (statFilter === "boys" && s.gender !== "Boy") return false;
    if (statFilter === "girls" && s.gender !== "Girl") return false;
    if (statFilter === "hostellers" && s.residence !== "Hosteller") return false;
    if (statFilter === "dayscholars" && s.residence !== "Day Scholar") return false;
    if (statFilter === "boys_dayscholar" && !(s.gender === "Boy" && s.residence === "Day Scholar")) return false;
    if (statFilter === "boys_hosteller" && !(s.gender === "Boy" && s.residence === "Hosteller")) return false;
    if (statFilter === "girls_dayscholar" && !(s.gender === "Girl" && s.residence === "Day Scholar")) return false;
    if (statFilter === "girls_hosteller" && !(s.gender === "Girl" && s.residence === "Hosteller")) return false;

    // Text search
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const match = s.rollNumber.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
      if (!match) return false;
    }

    return true;
  });

  const handleExportCSV = () => {
    const headers = ["Roll Number", "Student Name", "Gender", "Residence", "Scan Time", "Flip-Flop Bit", "Hardware Status"];
    const rows = filteredStudents.map((s) => {
      const r = records[s.rollNumber];
      return [
        s.rollNumber,
        `"${s.name}"`,
        s.gender,
        s.residence,
        r ? r.scanTime : "—",
        r ? 1 : 0,
        r ? "Present" : "Absent",
      ];
    });
    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `AttendEdge_Daily_${selectedDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onToast("Daily CSV exported successfully.", "ok");
  };

  const handleExportPDF = () => {
    pdfReportService.generatePDF({
      title: "Daily Attendance Register",
      filename: `AttendEdge_Daily_${selectedDate}`,
      meta: [
        ["Date", selectedDate],
        ["Department", semester?.department || "Electronics Engineering"],
        ["Semester", `Semester ${semester?.semesterNumber || 4}`],
        ["Class / Section", semester?.classSection || "Section A"],
      ],
      summary: [
        ["Total Students", String(students.length)],
        ["Present", String(demographics.presentCount)],
        ["Absent", String(demographics.absentCount)],
        ["Attendance %", `${demographics.pct.toFixed(1)}%`],
      ],
      columns: ["Roll Number", "Student Name", "Gender", "Residence", "Scan Time", "Flip-Flop Bit"],
      rows: filteredStudents.map((s) => {
        const r = records[s.rollNumber];
        return [s.rollNumber, s.name, s.gender, s.residence, r ? r.scanTime : "—", r ? "1" : "0"];
      }),
    });
    onToast("Daily PDF report generated.", "ok");
  };

  const statCards = [
    { key: "all", title: "Total Students", icon: Users, value: demographics.total, meta: "Active Roster", fullWidth: true },
    { key: "boys", title: "Boys", icon: User, value: demographics.boys, meta: "Complete" },
    { key: "girls", title: "Girls", icon: User, value: demographics.girls, meta: "Complete" },
    { key: "hostellers", title: "Hostellers", icon: Home, value: demographics.hostellers, meta: "Complete" },
    { key: "dayscholars", title: "Day Scholars", icon: Sun, value: demographics.dayScholars, meta: "Complete" },
    { key: "boys_dayscholar", title: "Boys — Day Scholars", icon: Sun, value: demographics.boysDayScholar, meta: "Complete" },
    { key: "boys_hosteller", title: "Boys — Hostellers", icon: Home, value: demographics.boysHosteller, meta: "Complete" },
    { key: "girls_dayscholar", title: "Girls — Day Scholars", icon: Sun, value: demographics.girlsDayScholar, meta: "Complete" },
    { key: "girls_hosteller", title: "Girls — Hostellers", icon: Home, value: demographics.girlsHosteller, meta: "Complete" },
  ];

  return (
    <>
      <div className="notice info" style={{ marginBottom: "16px" }}>
        <Info size={18} />
        <div>
          Session for <b>{selectedDate}</b>: <b>{isSessionOpen ? "Session Open" : "Session Closed"}</b>.
          FSM window: {semester?.openingTime.slice(0, 5) || "08:00"}–{semester?.closingTime.slice(0, 5) || "08:35"}.
          Hardware scan records are persisted to Supabase and FPGA 64-bit flip-flop registers.
        </div>
      </div>

      <div className="grid daily-grid">
        <div className="stack" style={{ minWidth: 0 }}>
          <section className="card">
            <div className="toolbar">
              <div className="field">
                <label htmlFor="dd">Date</label>
                <div className="row" style={{ flexWrap: "nowrap", gap: "6px" }}>
                  <button className="icon-btn" onClick={() => shiftDate(-1)}>
                    <ChevronLeft size={16} />
                  </button>
                  <input
                    id="dd"
                    className="input"
                    style={{ width: "auto" }}
                    type="date"
                    value={selectedDate}
                    onChange={(e) => onDateChange(e.target.value)}
                  />
                  <button className="icon-btn" onClick={() => shiftDate(1)}>
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>

              <div className="field search" style={{ flex: "1 1 200px" }}>
                <label htmlFor="dq">Search</label>
                <div style={{ position: "relative" }}>
                  <Search size={16} style={{ position: "absolute", left: "11px", top: "50%", transform: "translateY(-50%)", color: "var(--muted)" }} />
                  <input
                    id="dq"
                    className="input"
                    style={{ paddingLeft: "36px" }}
                    type="search"
                    placeholder="Roll number or name"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <span className="label">Status</span>
                <div className="seg">
                  <button
                    className={statusFilter === "all" ? "active" : ""}
                    onClick={() => setStatusFilter("all")}
                  >
                    All {students.length}
                  </button>
                  <button
                    className={statusFilter === "present" ? "active" : ""}
                    onClick={() => setStatusFilter("present")}
                  >
                    Present {demographics.presentCount}
                  </button>
                  <button
                    className={statusFilter === "absent" ? "active" : ""}
                    onClick={() => setStatusFilter("absent")}
                  >
                    Absent {demographics.absentCount}
                  </button>
                </div>
              </div>
            </div>

            <div className="toolbar">
              <div className="field">
                <select
                  className="select"
                  style={{ width: "160px" }}
                  value={residenceFilter}
                  onChange={(e) => setResidenceFilter(e.target.value)}
                >
                  <option value="all">All Residences</option>
                  <option value="Hosteller">Hosteller</option>
                  <option value="Day Scholar">Day Scholar</option>
                </select>
              </div>

              <button className="btn" onClick={handleExportCSV}>
                <Download size={16} /> Export CSV
              </button>
              <button className="btn" onClick={handleExportPDF}>
                <FileText size={16} /> Export PDF
              </button>

              <button
                className={`btn ${isSessionOpen ? "btn-danger" : "btn-primary"}`}
                onClick={handleToggleSession}
              >
                {isSessionOpen ? "Close Session" : "Open Session"}
              </button>

              <button className="btn btn-danger" onClick={handleResetDay}>
                <RotateCcw size={16} /> Reset Today's Day
              </button>
            </div>

            {statFilter !== "all" && (
              <div className="notice" style={{ marginBottom: "12px", background: "var(--primary-soft)", borderColor: "#cbcef3", color: "var(--primary-dark)" }}>
                <span>Filtered by Demographic: <b>{statFilter}</b> ({filteredStudents.length} students)</span>
                <button className="btn btn-sm" style={{ marginLeft: "auto" }} onClick={() => setStatFilter("all")}>
                  Clear Filter
                </button>
              </div>
            )}

            <div className="row small" style={{ marginBottom: "10px" }}>
              <b>{demographics.presentCount}</b> present · <b>{demographics.absentCount}</b> absent · <b>{demographics.pct.toFixed(1)}%</b> attendance
            </div>

            <div className="tbl-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Roll number</th>
                    <th>Student name</th>
                    <th>Gender</th>
                    <th>Residence</th>
                    <th>Scan time</th>
                    <th>Flip-Flop Bit</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStudents.length > 0 ? (
                    filteredStudents.map((s) => {
                      const rec = records[s.rollNumber];
                      const isPresent = Boolean(rec);
                      return (
                        <tr key={s.rollNumber}>
                          <td><span className="rollc">{s.rollNumber}</span></td>
                          <td>
                            <button
                              className="th-btn"
                              style={{ fontWeight: 500 }}
                              onClick={() => setInspectStudent(s)}
                            >
                              {s.name}
                            </button>
                          </td>
                          <td>
                            <span className={`badge ${s.gender === "Boy" ? "info" : "ok"}`}>
                              {s.gender}
                            </span>
                          </td>
                          <td>
                            <span className={`badge ${s.residence === "Hosteller" ? "info" : "muted"}`}>
                              {s.residence}
                            </span>
                          </td>
                          <td>{rec ? rec.scanTime : <span className="muted">—</span>}</td>
                          <td>
                            <span className={`badge ${isPresent ? "ok" : "warn"}`}>
                              {isPresent ? "Present · 1" : "Absent · 0"}
                            </span>
                          </td>
                          <td>
                            <span className="row" style={{ gap: "6px", flexWrap: "nowrap" }}>
                              <button
                                className="icon-btn"
                                title="Student Profile"
                                onClick={() => setInspectStudent(s)}
                              >
                                <User size={16} />
                              </button>
                              <button
                                className="icon-btn"
                                title="Inspect Register Bit"
                                onClick={() => setSelectedStudentBit(s.rollNumber)}
                              >
                                <Cpu size={16} />
                              </button>
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={7} className="empty">
                        <b>No matching students found</b>
                        Adjust filters or search parameters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <div className="stack sticky">
          <section className="card stat-dash">
            <div className="stat-dash-h">
              <div>
                <h2 style={{ fontSize: "16px", fontWeight: 700 }}>Student Statistics</h2>
                <p className="muted small" style={{ margin: "2px 0 0 0" }}>
                  Roster demographics & accommodation
                </p>
              </div>
              <span className="badge info">Active Roster</span>
            </div>

            <div className="stat-grid">
              {statCards.map((c) => {
                const Icon = c.icon;
                return (
                  <button
                    key={c.key}
                    className={`stat-card ${c.fullWidth ? "full-width" : ""} ${statFilter === c.key ? "active" : ""}`}
                    onClick={() => setStatFilter(statFilter === c.key ? "all" : c.key)}
                  >
                    <div className="stat-card-title">
                      <Icon size={14} />
                      <span>{c.title}</span>
                    </div>
                    <div className="stat-card-v">{c.value}</div>
                    <div className="stat-card-meta">
                      <span className="stat-pill ok">{c.meta}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="card">
            <div className="card-h">
              <h2>63 × 1-Bit Attendance Register</h2>
              <span className="label">64-bit flip-flop bus</span>
            </div>
            <div className="regs">
              {students.map((s, idx) => {
                const isPresent = Boolean(records[s.rollNumber]);
                const isSelected = selectedStudentBit === s.rollNumber;
                return (
                  <button
                    key={s.rollNumber}
                    className={`reg ${isPresent ? "on" : ""} ${s.residence === "Hosteller" ? "h" : ""} ${isSelected ? "sel" : ""}`}
                    onClick={() => {
                      setSelectedStudentBit(s.rollNumber);
                      setInspectStudent(s);
                    }}
                    title={`${s.rollNumber} (${s.name}): Bit=${isPresent ? 1 : 0}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
            <p className="hint" style={{ marginTop: "8px" }}>
              Green = Flip-Flop Bit 1 (Present). Blue underline = Hosteller. Click any cell to inspect student register.
            </p>
          </section>
        </div>
      </div>

      {/* Student Profile Modal */}
      {inspectStudent && (
        <Modal
          isOpen={true}
          onClose={() => setInspectStudent(null)}
          title={`Student: ${inspectStudent.name}`}
        >
          <div className="row spread" style={{ marginBottom: "16px" }}>
            <div>
              <span className="rollc muted">{inspectStudent.rollNumber} (FPGA Bit {inspectStudent.hardwareIndex})</span>
            </div>
            <span className="row" style={{ gap: "6px" }}>
              <span className={`badge ${inspectStudent.gender === "Boy" ? "info" : "ok"}`}>
                {inspectStudent.gender}
              </span>
              <span className="badge muted">{inspectStudent.residence}</span>
            </span>
          </div>

          <div className="grid g3" style={{ marginBottom: "16px" }}>
            <div className="card flat kpi">
              <div className="label">Department</div>
              <div className="v" style={{ fontSize: "16px" }}>{inspectStudent.department}</div>
            </div>
            <div className="card flat kpi">
              <div className="label">Class / Section</div>
              <div className="v" style={{ fontSize: "16px" }}>{inspectStudent.classSection}</div>
            </div>
            <div className="card flat kpi">
              <div className="label">Register Bit Today</div>
              <div className="v" style={{ fontSize: "16px" }}>
                {records[inspectStudent.rollNumber] ? "1 (Present)" : "0 (Absent)"}
              </div>
            </div>
          </div>

          <div className="dlg-actions">
            <button className="btn btn-primary" onClick={() => setInspectStudent(null)}>
              Close
            </button>
          </div>
        </Modal>
      )}
    </>
  );
};
