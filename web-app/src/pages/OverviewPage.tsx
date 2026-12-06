import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Barcode, Users, Cpu, FileText } from "lucide-react";
import { Student, Semester, AttendanceRecord, CalendarDay } from "../types";
import { attendanceService } from "../services/attendanceService";
import { calendarService } from "../services/calendarService";

interface OverviewPageProps {
  students: Student[];
  semester: Semester | null;
  selectedDate: string;
  onOpenDaily: () => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  students,
  semester,
  selectedDate,
}) => {
  const [records, setRecords] = useState<Record<string, AttendanceRecord>>({});
  const [calendarDays, setCalendarDays] = useState<CalendarDay[]>([]);
  const [sessionInfo, setSessionInfo] = useState({
    isOpen: false,
    label: "No session",
    key: "nonworking",
    reason: "Saturday is not an official working day.",
  });

  useEffect(() => {
    loadData();
    const onUpdated = () => loadData();
    window.addEventListener("attendedge-attendance-updated", onUpdated);
    return () => window.removeEventListener("attendedge-attendance-updated", onUpdated);
  }, [selectedDate, semester]);

  const loadData = async () => {
    const recs = await attendanceService.getRecordsForDate(selectedDate);
    setRecords(recs);

    if (semester) {
      const days = await calendarService.getCalendarDays(semester.id);
      setCalendarDays(days);

      const daySchedule = days.find((d) => d.date === selectedDate);
      const isWorking = daySchedule ? daySchedule.isWorking : new Date(selectedDate).getDay() !== 0 && new Date(selectedDate).getDay() !== 6;

      const now = new Date();
      const currentHM = now.toTimeString().slice(0, 5);
      const openTime = semester.openingTime.slice(0, 5);
      const closeTime = semester.closingTime.slice(0, 5);
      const inWindow = currentHM >= openTime && currentHM <= closeTime;

      if (!isWorking) {
        setSessionInfo({
          isOpen: false,
          label: "No session",
          key: "nonworking",
          reason: daySchedule?.holidayName || daySchedule?.facultyReason || "Non-working Day according to calendar schedule.",
        });
      } else if (inWindow) {
        setSessionInfo({
          isOpen: true,
          label: "Session Open",
          key: "open",
          reason: `Scanning active until ${closeTime} IST.`,
        });
      } else if (currentHM < openTime) {
        setSessionInfo({
          isOpen: false,
          label: "Scheduled",
          key: "notstarted",
          reason: `Scanning opens at ${openTime} IST.`,
        });
      } else {
        setSessionInfo({
          isOpen: false,
          label: "Closed",
          key: "closed",
          reason: `Hardware window closed at ${closeTime} IST.`,
        });
      }
    }
  };

  const totalStudents = students.length || 63;
  const presentCount = Object.keys(records).length;
  const absentCount = totalStudents - presentCount;
  const attendancePct = totalStudents > 0 ? ((presentCount / totalStudents) * 100).toFixed(1) : "0.0";

  // Recent 14 working days preview
  const recentWorkingDays = calendarDays
    .filter((d) => d.isWorking && d.date <= selectedDate)
    .slice(-14);

  const targetPct = semester?.attendanceTarget || 75;
  const chartData = recentWorkingDays.map((d) => {
    const isCurrent = d.date === selectedDate;
    const pct = isCurrent ? Number(attendancePct) : 0;
    return { date: d.date, pct };
  });
  const hasChartData = chartData.length > 0 && chartData.some((d) => d.pct > 0);

  // Chart geometry (viewBox 0 0 640 220)
  const plotLeft = 46;
  const plotRight = 626;
  const plotTop = 18;
  const plotBottom = 186;
  const plotWidth = plotRight - plotLeft;
  const plotHeight = plotBottom - plotTop;
  const targetY = plotBottom - (targetPct / 100) * plotHeight;
  const slotWidth = chartData.length > 0 ? plotWidth / chartData.length : plotWidth;
  const barWidth = Math.min(34, Math.max(14, slotWidth * 0.58));
  const labelStep = chartData.length > 8 ? 2 : 1;

  return (
    <>
      <div className="grid kpis">
        <div className="card kpi">
          <div className="label">Total students</div>
          <div className="v c-primary">{totalStudents}</div>
          <div className="s">63 flip-flops (25EV001-063)</div>
        </div>
        <div className="card kpi">
          <div className="label">Present</div>
          <div className="v c-ok">{presentCount}</div>
          <div className="s">register bit = 1</div>
        </div>
        <div className="card kpi">
          <div className="label">Absent</div>
          <div className="v c-warn">{absentCount}</div>
          <div className="s">register bit = 0</div>
        </div>
        <div className="card kpi">
          <div className="label">Attendance</div>
          <div className="v c-primary">{attendancePct}%</div>
          <div className="s">{selectedDate}</div>
        </div>
      </div>

      <section className="banner" aria-label="Attendance session">
        <div>
          <h2>
            Attendance Session{" "}
            <span className={`state ${sessionInfo.key}`}>{sessionInfo.label}</span>
          </h2>
          <p>
            Hardware Window: {semester?.openingTime.slice(0, 5) || "08:00"} –{" "}
            {semester?.closingTime.slice(0, 5) || "08:35"} (Verilog in_window check)
          </p>
          <p style={{ opacity: 0.92, fontSize: "13.5px" }}>{sessionInfo.reason}</p>
          <span className="chip">Hardware Attendance Pipeline Active (Supabase)</span>
        </div>
        <Link className="btn btn-white" to="/daily">
          <Barcode size={17} /> Open Daily Attendance
        </Link>
      </section>

      <div className="grid g2">
        <div className="stack">
          <section className="card">
            <div className="card-h">
              <h2>Today's Attendance</h2>
              <Link className="btn btn-sm" to="/daily">
                View all {totalStudents}
              </Link>
            </div>
            {students.length > 0 ? (
              <>
                <div className="roster-head label">
                  <span>Roll No.</span>
                  <span className="roster-col-name">Student</span>
                  <span>Category</span>
                  <span className="roster-col-status">Status</span>
                </div>
                <div className="roster-list">
                  {students.slice(0, 6).map((s) => {
                    const isPresent = Boolean(records[s.rollNumber]);
                    return (
                      <div className="roster-row" key={s.rollNumber}>
                        <span className="roll-chip">{s.rollNumber}</span>
                        <span className="roster-name" title={s.name}>
                          {s.name}
                        </span>
                        <span className="roster-cat">
                          <span className={`badge badge-compact ${s.residence === "Hosteller" ? "info" : "muted"}`}>
                            {s.residence}
                          </span>
                        </span>
                        <span className="roster-col-status">
                          <span className={`badge status-badge ${isPresent ? "ok" : "warn"}`}>
                            {isPresent ? "Present · 1" : "Absent · 0"}
                          </span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="empty">
                <b>No students loaded</b>
                Student roster will appear here once synced.
              </div>
            )}
            <p className="muted small" style={{ marginTop: "12px" }}>
              Showing a sample of the {totalStudents}-student roster mapped to FPGA registers.
            </p>
          </section>

          <section className="card">
            <div className="card-h">
              <h2>Daily Attendance Preview</h2>
              <span className="label">
                Last {recentWorkingDays.length || 0} working days
              </span>
            </div>
            {hasChartData ? (
              <div className="chart-wrap">
                <svg
                  className="chart"
                  viewBox="0 0 640 220"
                  role="img"
                  aria-label="Daily attendance percentage for recent working days"
                >
                  {[0, 25, 50, 75, 100].map((tick) => {
                    const y = plotBottom - (tick / 100) * plotHeight;
                    return (
                      <g key={tick}>
                        <line className="c-grid" x1={plotLeft} x2={plotRight} y1={y} y2={y} />
                        <text className="c-axis" x={plotLeft - 8} y={y + 4} textAnchor="end">
                          {tick}%
                        </text>
                      </g>
                    );
                  })}
                  <line className="c-axis-line" x1={plotLeft} x2={plotLeft} y1={plotTop} y2={plotBottom} />
                  <line className="c-target" x1={plotLeft} x2={plotRight} y1={targetY} y2={targetY} />

                  {chartData.map((d, idx) => {
                    const x = plotLeft + idx * slotWidth + (slotWidth - barWidth) / 2;
                    const barHeight = Math.max(0, (d.pct / 100) * plotHeight);
                    const y = plotBottom - barHeight;

                    return (
                      <g key={d.date}>
                        {barHeight > 0 && (
                          <>
                            <rect
                              className={`c-bar ${d.pct < targetPct ? "low" : ""}`}
                              x={x}
                              y={y}
                              width={barWidth}
                              height={barHeight}
                              rx="4"
                            >
                              <title>{`${d.date}: ${d.pct}%`}</title>
                            </rect>
                            <text className="c-val" x={x + barWidth / 2} y={Math.max(plotTop + 10, y - 5)} textAnchor="middle">
                              {Math.round(d.pct)}%
                            </text>
                          </>
                        )}
                        {idx % labelStep === 0 && (
                          <text className="c-axis" x={x + barWidth / 2} y={plotBottom + 18} textAnchor="middle">
                            {d.date.slice(5)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            ) : (
              <div className="empty chart-empty">
                <b>No attendance data available yet</b>
                {recentWorkingDays.length === 0
                  ? "No working days scheduled on or before the selected date."
                  : `No attendance scans recorded for the ${recentWorkingDays.length} working day${recentWorkingDays.length === 1 ? "" : "s"} in this preview.`}
              </div>
            )}
            <p className="muted tiny" style={{ marginTop: "8px" }}>
              Dashed line marks the {targetPct}% target; bars in amber are below target.
            </p>
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <div className="card-h">
              <h2>Recent Activity</h2>
              <span className="label">{selectedDate}</span>
            </div>
            {presentCount > 0 ? (
              <div className="list">
                {Object.values(records)
                  .slice(0, 6)
                  .map((rec) => (
                    <div key={rec.id}>
                      <span>
                        <b>{rec.studentName || rec.rollNumber}</b>
                        <br />
                        <span className="rollc muted">{rec.rollNumber}</span>
                      </span>
                      <span style={{ textAlign: "right" }}>
                        {rec.scanTime}
                        <br />
                        <span className="badge ok">Present</span>
                      </span>
                    </div>
                  ))}
              </div>
            ) : (
              <div className="empty">
                <b>No attendance recorded for this date</b>
                Awaiting hardware scans from ESP32-CAM optical reader.
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-h">
              <h2>Quick Links</h2>
            </div>
            <div className="quick">
              <Link className="btn" to="/daily">
                <Barcode size={16} /> Daily Attendance
              </Link>
              <Link className="btn" to="/students">
                <Users size={16} /> Student Roster
              </Link>
              <Link className="btn" to="/device">
                <Cpu size={16} /> FPGA Diagnostics
              </Link>
              <Link className="btn" to="/pdf">
                <FileText size={16} /> PDF Reports
              </Link>
            </div>
          </section>
        </div>
      </div>
    </>
  );
};
