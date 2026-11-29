import React, { useState } from "react";
import { Download, FileText } from "lucide-react";
import { Semester, Student } from "../types";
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
  const [selectedMonth, setSelectedMonth] = useState(11); // November
  const [selectedYear, setSelectedYear] = useState(2026);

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

  // Estimated working days for the selected month
  const workingDaysInMonth = 22;
  const classAvg = 81.4;
  const belowTargetCount = 3;

  const handleExportCSV = () => {
    const headers = ["Roll Number", "Student Name", "Month", "Year", "Present Days", "Total Working Days", "Attendance %"];
    const rows = students.map((s) => [
      s.rollNumber,
      `"${s.name}"`,
      selectedMonth,
      selectedYear,
      18,
      workingDaysInMonth,
      "81.8%",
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
        ["Below Target (75%)", String(belowTargetCount)],
      ],
      columns: ["Roll Number", "Student Name", "Present Days", "Total Working Days", "Percentage"],
      rows: students.map((s) => [s.rollNumber, s.name, "18", String(workingDaysInMonth), "81.8%"]),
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
          <div className="v c-primary">{workingDaysInMonth}</div>
        </div>
        <div className="card kpi">
          <div className="label">Class Average</div>
          <div className="v c-ok">{classAvg}%</div>
        </div>
        <div className="card kpi">
          <div className="label">Below Target</div>
          <div className="v c-warn">{belowTargetCount}</div>
        </div>
      </div>

      <section className="card" style={{ marginBottom: "16px" }}>
        <div className="card-h">
          <h2>Monthly Attendance Trend</h2>
          <span className="label">Attendance % per working day in {months[selectedMonth - 1].name}</span>
        </div>

        {/* SVG Line Chart matching prototype */}
        <svg className="chart" viewBox="0 0 640 200" role="img" aria-label="Monthly attendance trend line">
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

          <polyline
            className="c-line"
            points="50,60 90,55 130,50 170,48 210,52 250,45 290,40 330,42 370,45 410,40 450,38 490,42 530,39 570,41 610,40"
          ></polyline>

          {[50, 90, 130, 170, 210, 250, 290, 330, 370, 410, 450, 490, 530, 570, 610].map((cx, i) => (
            <circle key={cx} className="c-dot" cx={cx} cy={40 + (i % 3) * 5} r="3"></circle>
          ))}
        </svg>
      </section>
    </>
  );
};
