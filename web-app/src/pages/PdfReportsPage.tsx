import React, { useState } from "react";
import { FileText, Download, Printer } from "lucide-react";
import { Student, Semester } from "../types";
import { pdfReportService } from "../services/pdfReportService";

interface PdfReportsPageProps {
  students: Student[];
  semester: Semester | null;
  selectedDate: string;
  onToast: (msg: string, type: "ok" | "warn" | "bad" | "info") => void;
}

export const PdfReportsPage: React.FC<PdfReportsPageProps> = ({
  students,
  semester,
  selectedDate,
  onToast,
}) => {
  const [selectedStudentRoll, setSelectedStudentRoll] = useState(students[0]?.rollNumber || "25EV001");
  const student = students.find((s) => s.rollNumber === selectedStudentRoll) || students[0];

  const handleDownload = (type: string) => {
    pdfReportService.generatePDF({
      title: `${type} · ${semester?.department || "Electronics Engineering"}`,
      filename: `AttendEdge_${type.replace(/\s+/g, "_")}`,
      meta: [
        ["Report Type", type],
        ["Date / Period", selectedDate],
        ["Semester", `Semester ${semester?.semesterNumber || 4}`],
        ["Student", student ? `${student.rollNumber} - ${student.name}` : "All Class"],
      ],
      columns: ["Roll Number", "Name", "Date", "Scan Time", "Flip-Flop Bit", "Status"],
      rows: students.slice(0, 30).map((s) => [s.rollNumber, s.name, selectedDate, "08:14:22", "1", "Present"]),
    });
    onToast(`${type} PDF generated.`, "ok");
  };

  const handlePrint = (type: string) => {
    pdfReportService.printReport({
      title: `${type} · AttendEdge`,
      filename: `AttendEdge_${type}`,
      meta: [
        ["Report Type", type],
        ["Date", selectedDate],
      ],
      columns: ["Roll Number", "Name", "Status"],
      rows: students.slice(0, 30).map((s) => [s.rollNumber, s.name, "Present"]),
    });
  };

  const reportCards = [
    { title: "Student Daily Report", desc: "One student status, scan time, and register bit." },
    { title: "Student Monthly Report", desc: "Individual daily record log and percentage across the month." },
    { title: "Student Semester Report", desc: "Complete student record log and percentage for current semester." },
    { title: "Daily Attendance Register", desc: "Full class table with status and first scan time." },
    { title: "Daily Present List", desc: "All students with flip-flop bit 1 today." },
    { title: "Daily Absent List", desc: "All students with flip-flop bit 0 today." },
    { title: "Weekly Class Report", desc: "Comprehensive weekly totals and percentages." },
    { title: "Monthly Class Report", desc: "All 63 students performance across the month." },
    { title: "Semester Class Analytics", desc: "Complete semester register and target verification." },
  ];

  return (
    <>
      <section className="card" style={{ marginBottom: "16px" }}>
        <div className="toolbar">
          <div className="field" style={{ minWidth: "280px", flex: 1 }}>
            <label htmlFor="ps">Student for Individual Reports</label>
            <select
              id="ps"
              className="select"
              value={selectedStudentRoll}
              onChange={(e) => setSelectedStudentRoll(e.target.value)}
            >
              {students.map((s) => (
                <option key={s.rollNumber} value={s.rollNumber}>
                  {s.rollNumber} · {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <div className="grid g2e">
        {reportCards.map((rc) => (
          <section key={rc.title} className="card">
            <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
              <span style={{ color: "var(--primary)" }}>
                <FileText size={22} />
              </span>
              <div>
                <h2 style={{ fontSize: "16px" }}>{rc.title}</h2>
                <p className="muted small">{rc.desc}</p>
              </div>
            </div>
            <div className="row" style={{ marginTop: "14px" }}>
              <button
                className="btn btn-primary"
                onClick={() => handleDownload(rc.title)}
              >
                <Download size={16} /> Download PDF
              </button>
              <button
                className="btn"
                onClick={() => handlePrint(rc.title)}
              >
                <Printer size={16} /> Print View
              </button>
            </div>
          </section>
        ))}
      </div>
    </>
  );
};
