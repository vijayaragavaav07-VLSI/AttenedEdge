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
            <div className="row spread label" style={{ paddingBottom: "6px" }}>
              <span>Roll number</span>
              <span>Status</span>
            </div>
            <div className="list">
              {students.slice(0, 6).map((s) => {
                const isPresent = Boolean(records[s.rollNumber]);
                return (
                  <div key={s.rollNumber}>
                    <span className="row" style={{ gap: "8px" }}>
                      <span className="rollc">{s.rollNumber}</span>
                      <span className={`badge ${s.residence === "Hosteller" ? "info" : "muted"}`}>
                        {s.residence}
                      </span>
                    </span>
                    <span className={`badge ${isPresent ? "ok" : "warn"}`}>
                      {isPresent ? "Present · 1" : "Absent · 0"}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="muted small" style={{ marginTop: "10px" }}>
              Showing a sample of the 63-student roster mapped to FPGA registers.
            </p>
          </section>

          <section className="card">
            <div className="card-h">
              <h2>Daily Attendance Preview</h2>
              <span className="label">
                Last {recentWorkingDays.length || 0} working days
              </span>
            </div>
            {/* SVG Chart matching the prototype */}
            <svg
              className="chart"
              viewBox="0 0 640 200"
              role="img"
              aria-label="Daily attendance percentage for recent working days"
            >
              <line className="c-grid" x1="36" x2="632" y1="174" y2="174"></line>
              <text className="c-axis" x="30" y="177" textAnchor="end">0</text>
              <line className="c-grid" x1="36" x2="632" y1="133" y2="133"></line>
              <text className="c-axis" x="30" y="136" textAnchor="end">25</text>
              <line className="c-grid" x1="36" x2="632" y1="92" y2="92"></line>
              <text className="c-axis" x="30" y="95" textAnchor="end">50</text>
              <line className="c-grid" x1="36" x2="632" y1="51" y2="51"></line>
              <text className="c-axis" x="30" y="54" textAnchor="end">75</text>
              <line className="c-grid" x1="36" x2="632" y1="10" y2="10"></line>
              <text className="c-axis" x="30" y="13" textAnchor="end">100</text>

              {recentWorkingDays.map((d, idx) => {
                const x = 44.1 + idx * 42.5;
                const isCurrent = d.date === selectedDate;
                const pct = isCurrent ? Number(attendancePct) : 0;
                const barHeight = (pct / 100) * 164;
                const y = 174 - barHeight;

                return (
                  <g key={d.date}>
                    <rect
                      className={`c-bar ${pct < 75 ? "low" : ""}`}
                      x={x}
                      y={y}
                      width="26.4"
                      height={barHeight}
                      rx="3"
                    >
                      <title>{`${d.date}: ${pct}%`}</title>
                    </rect>
                    {idx % 2 === 0 && (
                      <text className="c-axis" x={x + 13} y="192" textAnchor="middle">
                        {d.date.slice(5)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
            <p className="muted tiny" style={{ marginTop: "6px" }}>
              Bars in amber are below the {semester?.attendanceTarget || 75}% target.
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
