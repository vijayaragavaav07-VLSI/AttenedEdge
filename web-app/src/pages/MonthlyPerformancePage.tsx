import React, { useEffect, useMemo, useState } from "react";
import { Download, FileText } from "lucide-react";
import { Semester, Student, AttendanceRecord } from "../types";
import { attendanceService } from "../services/attendanceService";
import { calendarService } from "../services/calendarService";
import { pdfReportService } from "../services/pdfReportService";

interface MonthlyPerformancePageProps {
  semester: Semester | null;
  students: Student[];
  onToast: (msg: string, type: "ok" | "warn" | "bad" | "info") => void;
}

export const MonthlyPerformancePage: React.FC<MonthlyPerformancePageProps> = ({
  semester,
  students,
  onToast,
}) => {
  const todayParts = attendanceService.getTodayString().split("-").map(Number);
  const [selectedMonth, setSelectedMonth] = useState<number>(todayParts[1] || 12);
  const [selectedYear, setSelectedYear] = useState<number>(todayParts[0] || 2026);
  const [workingDates, setWorkingDates] = useState<string[]>([]);
  const [recordsByDate, setRecordsByDate] = useState<Record<string, Record<string, AttendanceRecord>>>({});
  const [loading, setLoading] = useState<boolean>(true);

  const months = [
    { num: 1, name: "January" },
    { num: 2, name: "February" },
    { num: 3, name: "March" },
    { num: 4, name: "April" },
    { num: 5, name: "May" },
    { num: 6, name: "June" },
    { num: 7, name: "July" },
    { num: 8, name: "August" },
    { num: 9, name: "September" },
    { num: 10, name: "October" },
    { num: 11, name: "November" },
    { num: 12, name: "December" },
  ];

  const loadMonthData = async () => {
    setLoading(true);
    try {
      const mm = String(selectedMonth).padStart(2, "0");
      const lastDay = new Date(selectedYear, selectedMonth, 0).getDate();
      const monthStart = `${selectedYear}-${mm}-01`;
      const monthEnd = `${selectedYear}-${mm}-${String(lastDay).padStart(2, "0")}`;

      let workDates: string[] = [];
      if (semester) {
        const calDays = await calendarService.getCalendarDays(semester.id);
        workDates = calDays
          .filter((d) => d.date >= monthStart && d.date <= monthEnd && d.isWorking)
          .map((d) => d.date)
          .sort();
      }

      // If calendar has no rows for the selected month, fall back to Mon-Fri working days
      if (workDates.length === 0) {
        for (let day = 1; day <= lastDay; day++) {
          const d = new Date(selectedYear, selectedMonth - 1, day);
          const dow = d.getDay();
          if (dow !== 0 && dow !== 6) {
            workDates.push(`${selectedYear}-${mm}-${String(day).padStart(2, "0")}`);
          }
        }
      }

      const rangeRecords = await attendanceService.getRecordsForDateRange(monthStart, monthEnd);
      setWorkingDates(workDates);
      setRecordsByDate(rangeRecords);
    } catch (err: any) {
      onToast(err?.message || "Failed to load monthly attendance data.", "bad");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMonthData();
    const onUpdated = () => loadMonthData();
    window.addEventListener("attendedge-attendance-updated", onUpdated);
    return () => window.removeEventListener("attendedge-attendance-updated", onUpdated);
  }, [selectedMonth, selectedYear, semester]);

  const totalStudents = students.length || 63;
  const targetPct = semester?.attendanceTarget || 75;

  const dailySeries = useMemo(() => {
    const todayStr = attendanceService.getTodayString();
    // Include working days up to today (or all working days in past/future months)
    const activeDates = workingDates.filter((d) => d <= todayStr || Object.keys(recordsByDate[d] || {}).length > 0);
    const datesToPlot = activeDates.length > 0 ? activeDates : workingDates;

    return datesToPlot.map((date) => {
      const present = Object.keys(recordsByDate[date] || {}).length;
      const pct = totalStudents > 0 ? Number(((present / totalStudents) * 100).toFixed(1)) : 0;
      return { date, present, pct };
    });
  }, [workingDates, recordsByDate, totalStudents]);

  const workingDaysInMonth = dailySeries.length;

  const classAvg = useMemo(() => {
    if (dailySeries.length === 0) return 0;
    const sum = dailySeries.reduce((acc, d) => acc + d.pct, 0);
    return Number((sum / dailySeries.length).toFixed(1));
  }, [dailySeries]);

  const studentStats = useMemo(() => {
    return students.map((s) => {
      let presentDays = 0;
      for (const d of dailySeries) {
        if (recordsByDate[d.date]?.[s.rollNumber]) {
          presentDays++;
        }
      }
      const pct = workingDaysInMonth > 0 ? Number(((presentDays / workingDaysInMonth) * 100).toFixed(1)) : 0;
      return { student: s, presentDays, pct };
    });
  }, [students, dailySeries, recordsByDate, workingDaysInMonth]);

  const belowTargetCount = useMemo(
    () => studentStats.filter((st) => st.pct < targetPct).length,
    [studentStats, targetPct]
  );

  // Wave chart geometry (viewBox 0 0 640 210)
  const plotLeft = 44;
  const plotRight = 624;
  const plotTop = 16;
  const plotBottom = 176;
  const plotHeight = plotBottom - plotTop;
  const plotWidth = plotRight - plotLeft;
  const targetY = plotBottom - (targetPct / 100) * plotHeight;

  const points = dailySeries.map((d, idx) => {
    const x =
      dailySeries.length <= 1
        ? plotLeft + plotWidth / 2
        : plotLeft + (idx / (dailySeries.length - 1)) * plotWidth;
    const y = plotBottom - (Math.min(100, Math.max(0, d.pct)) / 100) * plotHeight;
    return { ...d, x, y };
  });

  const linePointsAttr = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPointsAttr =
    points.length > 0
      ? `${points[0].x.toFixed(1)},${plotBottom} ${linePointsAttr} ${points[points.length - 1].x.toFixed(1)},${plotBottom}`
      : "";
  const labelStep = points.length > 10 ? Math.ceil(points.length / 8) : 1;

  const handleExportCSV = () => {
    const headers = ["Roll Number", "Student Name", "Month", "Year", "Present Days", "Total Working Days", "Attendance %"];
    const rows = studentStats.map(({ student, presentDays, pct }) => [
      student.rollNumber,
      `"${student.name}"`,
      selectedMonth,
      selectedYear,
      presentDays,
      workingDaysInMonth,
      `${pct.toFixed(1)}%`,
    ]);
    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.setAttribute("download", `AttendEdge_Monthly_${selectedYear}_${selectedMonth}.csv`);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onToast("Monthly CSV exported.", "ok");
  };

  const handleExportPDF = () => {
    pdfReportService.generatePDF({
      title: `Monthly Class Performance · ${months[selectedMonth - 1].name} ${selectedYear}`,
      filename: `AttendEdge_Monthly_${selectedYear}_${selectedMonth}`,
      meta: [
        ["Month / Year", `${months[selectedMonth - 1].name} ${selectedYear}`],
        ["Department", semester?.department || "Electronics Engineering"],
        ["Semester", `Semester ${semester?.semesterNumber || 4}`],
      ],
      summary: [
        ["Total Working Days", String(workingDaysInMonth)],
        ["Class Average", `${classAvg}%`],
        [`Below Target (${targetPct}%)`, String(belowTargetCount)],
      ],
      columns: ["Roll Number", "Student Name", "Present Days", "Total Working Days", "Percentage"],
      rows: studentStats.map(({ student, presentDays, pct }) => [
        student.rollNumber,
        student.name,
        String(presentDays),
        String(workingDaysInMonth),
        `${pct.toFixed(1)}%`,
      ]),
    });
    onToast("Monthly PDF downloaded.", "ok");
  };

  return (
    <>
      <section className="card" style={{ marginBottom: "16px" }}>
        <div className="toolbar">
          <div className="field">
            <label htmlFor="mm">Month</label>
            <select
              id="mm"
              className="select"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
            >
              {months.map((m) => (
                <option key={m.num} value={m.num}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="my">Year</label>
            <select
              id="my"
              className="select"
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
            >
              {[2025, 2026, 2027, 2028].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div className="grow"></div>
          <button className="btn" onClick={handleExportCSV}>
            <Download size={16} /> Export CSV
          </button>
          <button className="btn btn-primary" onClick={handleExportPDF}>
            <FileText size={16} /> Download PDF
          </button>
        </div>
      </section>

      <div className="grid g3" style={{ marginBottom: "16px" }}>
        <div className="card kpi">
          <div className="label">Working Days Counted</div>
          <div className="v c-primary">{loading ? "…" : workingDaysInMonth}</div>
        </div>
        <div className="card kpi">
          <div className="label">Class Average</div>
          <div className={`v ${classAvg >= targetPct ? "c-ok" : "c-warn"}`}>
            {loading ? "…" : `${classAvg}%`}
          </div>
        </div>
        <div className="card kpi">
          <div className="label">Below Target ({targetPct}%)</div>
          <div className="v c-warn">{loading ? "…" : belowTargetCount}</div>
        </div>
      </div>

      <section className="card" style={{ marginBottom: "16px" }}>
        <div className="card-h">
          <h2>Monthly Attendance Trend</h2>
          <span className="label">Attendance % per working day in {months[selectedMonth - 1].name} {selectedYear}</span>
        </div>

        {points.length > 0 ? (
          <div className="chart-wrap">
            <svg className="chart" viewBox="0 0 640 210" role="img" aria-label="Monthly attendance trend line">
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

              <line className="c-target" x1={plotLeft} x2={plotRight} y1={targetY} y2={targetY} />

              {points.length > 1 && (
                <>
                  <polygon className="c-area" points={areaPointsAttr} />
                  <polyline className="c-line" points={linePointsAttr} />
                </>
              )}

              {points.map((p, i) => (
                <g key={p.date}>
                  <circle
                    className={`c-dot ${p.pct < targetPct ? "low" : ""}`}
                    cx={p.x}
                    cy={p.y}
                    r="4"
                  >
                    <title>{`${p.date}: ${p.pct}% (${p.present}/${totalStudents} present)`}</title>
                  </circle>
                  {i % labelStep === 0 && (
                    <text className="c-axis" x={p.x} y={plotBottom + 18} textAnchor="middle">
                      {p.date.slice(5)}
                    </text>
                  )}
                </g>
              ))}
            </svg>
          </div>
        ) : (
          <div className="empty chart-empty">
            <b>No working days found for {months[selectedMonth - 1].name} {selectedYear}</b>
            Attendance percentages will plot here as working days and scans are recorded.
          </div>
        )}
      </section>
    </>
  );
};
