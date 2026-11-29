import React, { useState, useEffect } from "react";
import { Clock, Check, X, Download, FileText, Save } from "lucide-react";
import { Semester, CalendarDay, CalendarAuditRecord, DayStatus } from "../types";
import { calendarService } from "../services/calendarService";
import { attendanceService } from "../services/attendanceService";
import { pdfReportService } from "../services/pdfReportService";
import { Modal } from "../components/Modal";

interface WeeklyReportsPageProps {
  semester: Semester | null;
  selectedDate: string;
  onDateChange: (d: string) => void;
  userEmail: string;
  onToast: (msg: string, type: "ok" | "warn" | "bad" | "info") => void;
}

export const WeeklyReportsPage: React.FC<WeeklyReportsPageProps> = ({
  semester,
  selectedDate,
  onDateChange,
  userEmail,
  onToast,
}) => {
  const [calendarDays, setCalendarDays] = useState<CalendarDay[]>([]);
  const [mgmtDate, setMgmtDate] = useState(selectedDate);
  const [targetStatus, setTargetStatus] = useState<DayStatus>("Working Day");
  const [targetReason, setTargetReason] = useState("");
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isAuditOpen, setIsAuditOpen] = useState(false);
  const [auditList, setAuditList] = useState<CalendarAuditRecord[]>([]);

  useEffect(() => {
    loadCalendar();
  }, [semester, selectedDate]);

  const loadCalendar = async () => {
    if (!semester) return;
    const days = await calendarService.getCalendarDays(semester.id, semester.startDate, semester.endDate);
    setCalendarDays(days);
  };

  // Calculate current week range (Monday to Sunday)
  const getWeekDays = () => {
    const curr = new Date(selectedDate);
    const day = curr.getDay();
    const diff = curr.getDate() - day + (day === 0 ? -6 : 1); // adjust when day is sunday
    const monday = new Date(curr.setDate(diff));

    const week: string[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      week.push(d.toISOString().split("T")[0]);
    }
    return week;
  };

  const weekDates = getWeekDays();
  const weekDaysData = weekDates.map((dateStr) => {
    const cal = calendarDays.find((d) => d.date === dateStr);
    const dow = new Date(dateStr).getDay();
    const defaultWorking = dow >= 1 && dow <= 5;

    return {
      date: dateStr,
      status: cal ? cal.status : defaultWorking ? "Working Day" : "Non-Working Day",
      isWorking: cal ? cal.isWorking : defaultWorking,
      isOverride: cal ? cal.isOverride : false,
      reason: cal?.facultyReason || cal?.holidayName || (defaultWorking ? "Timetable default" : "Weekend"),
    };
  });

  const workingDaysCount = weekDaysData.filter((d) => d.isWorking).length;
  const nonWorkingDaysCount = weekDaysData.filter((d) => !d.isWorking).length;

  const currentMgmtDay = weekDaysData.find((d) => d.date === mgmtDate) || weekDaysData[0];

  const handleOpenConfirm = () => {
    if (!targetReason.trim()) {
      alert("Please provide a reason for the schedule override.");
      return;
    }
    setIsConfirmOpen(true);
  };

  const handleApplyOverride = async () => {
    if (!semester) return;
    await calendarService.overrideDay(semester.id, mgmtDate, targetStatus, targetReason, userEmail || "faculty@rmkcet.ac.in");
    setIsConfirmOpen(false);
    setTargetReason("");
    await loadCalendar();
    onToast(`Schedule override saved: ${mgmtDate} is now marked as ${targetStatus}.`, "ok");
  };

  const handleOpenAudit = async () => {
    if (!semester) return;
    const audits = await calendarService.getAuditHistory(semester.id);
    setAuditList(audits);
    setIsAuditOpen(true);
  };

  const handleExportCSV = () => {
    const headers = ["Date", "Day of Week", "Status", "Working Day Flag", "Notes / Reason"];
    const rows = weekDaysData.map((d) => [
      d.date,
      new Date(d.date).toLocaleDateString("en-US", { weekday: "long" }),
      d.status,
      d.isWorking ? "Yes" : "No",
      `"${d.reason}"`,
    ]);
    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `AttendEdge_Weekly_${weekDates[0]}_to_${weekDates[6]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onToast("Weekly report CSV exported.", "ok");
  };

  const handleExportPDF = () => {
    pdfReportService.generatePDF({
      title: "Weekly Class Attendance & Schedule Report",
      filename: `AttendEdge_Weekly_${weekDates[0]}`,
      meta: [
        ["Week Period", `${weekDates[0]} to ${weekDates[6]}`],
        ["Semester", `Semester ${semester?.semesterNumber || 4}`],
        ["Academic Year", semester?.academicYear || "2026-27"],
      ],
      summary: [
        ["Configured Working Days", String(workingDaysCount)],
        ["Non-working Days", String(nonWorkingDaysCount)],
      ],
      columns: ["Date", "Day", "Status", "Working Day Flag", "Reason / Timetable Note"],
      rows: weekDaysData.map((d) => [
        d.date,
        new Date(d.date).toLocaleDateString("en-US", { weekday: "short" }),
        d.status,
        d.isWorking ? "Yes" : "No",
        d.reason,
      ]),
    });
    onToast("Weekly report PDF generated.", "ok");
  };

  return (
    <>
      <section className="card" style={{ marginBottom: "16px" }}>
        <div className="toolbar">
          <div className="field">
            <label htmlFor="wd">Select Date in Week</label>
            <input
              id="wd"
              className="input"
              style={{ width: "auto" }}
              type="date"
              value={selectedDate}
              onChange={(e) => {
                onDateChange(e.target.value);
                setMgmtDate(e.target.value);
              }}
            />
          </div>
          <div className="field">
            <span className="label">Week Range</span>
            <b>{weekDates[0]} – {weekDates[6]}</b>
          </div>
          <div className="grow"></div>
          <button className="btn" onClick={handleExportCSV}>
            <Download size={16} /> Export CSV
          </button>
          <button className="btn btn-primary" onClick={handleExportPDF}>
            <FileText size={16} /> Export PDF
          </button>
        </div>
      </section>

      {/* Working Day Management Section matching the prototype */}
      <section className="card" style={{ marginBottom: "16px" }} id="sec-working-day-mgmt">
        <div className="card-h" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <div>
            <h2 style={{ margin: "0 0 4px 0" }}>Working Day Management</h2>
            <span className="label">Faculty-controlled schedule override & emergency status adjustments</span>
          </div>
          <div>
            <button className="btn btn-sm" onClick={handleOpenAudit} title="View historical schedule changes">
              <Clock size={14} /> Audit History
            </button>
          </div>
        </div>

        <div style={{ background: "var(--bg)", padding: "14px", borderRadius: "10px", marginTop: "12px", border: "1px solid var(--line)" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "14px", alignItems: "start" }}>
            <div className="field">
              <label htmlFor="mgmtDate"><b>Select Date to Manage</b></label>
              <input
                id="mgmtDate"
                className="input"
                type="date"
                value={mgmtDate}
                onChange={(e) => setMgmtDate(e.target.value)}
                style={{ background: "#fff" }}
              />
              <div style={{ marginTop: "8px", fontSize: "13px", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <span className="muted">Currently Assigned:</span>
                <span className={`badge ${currentMgmtDay?.isWorking ? "ok" : "muted"}`}>
                  {currentMgmtDay?.status || "Working Day"}
                </span>
                {currentMgmtDay?.isOverride ? (
                  <span className="badge warn" style={{ fontSize: "11px" }}>Overridden</span>
                ) : (
                  <span className="badge info" style={{ fontSize: "11px" }}>Default Timetable</span>
                )}
              </div>
              <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "5px", lineHeight: "1.4" }}>
                {currentMgmtDay?.isOverride ? `Reason: ${currentMgmtDay.reason}` : currentMgmtDay?.reason}
              </div>
            </div>

            <div className="field">
              <label><b>Choose New Day Status</b></label>
              <div style={{ display: "flex", gap: "8px", marginTop: "2px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={`btn ${targetStatus === "Working Day" ? "btn-primary" : ""}`}
                  style={{ flex: 1, minWidth: "120px" }}
                  onClick={() => setTargetStatus("Working Day")}
                >
                  <Check size={16} /> Working Day
                </button>
                <button
                  type="button"
                  className={`btn ${targetStatus === "Non-Working Day" ? "btn-danger-solid" : ""}`}
                  style={{ flex: 1, minWidth: "120px" }}
                  onClick={() => setTargetStatus("Non-Working Day")}
                >
                  <X size={16} /> Non-working Day
                </button>
                <button
                  type="button"
                  className={`btn ${targetStatus === "Holiday" ? "btn-primary" : ""}`}
                  style={{ flex: 1, minWidth: "120px" }}
                  onClick={() => setTargetStatus("Holiday")}
                >
                  Holiday
                </button>
                <button
                  type="button"
                  className={`btn ${targetStatus === "Special Working Day" ? "btn-primary" : ""}`}
                  style={{ flex: 1, minWidth: "120px" }}
                  onClick={() => setTargetStatus("Special Working Day")}
                >
                  Special Working Day
                </button>
              </div>

              <div style={{ marginTop: "10px" }}>
                <label htmlFor="mgmtReason" style={{ fontSize: "12px", fontWeight: 600 }}>
                  Reason for Change <span style={{ color: "var(--bad)" }}>*</span>
                </label>
                <input
                  id="mgmtReason"
                  className="input"
                  style={{ background: "#fff" }}
                  placeholder="e.g. Emergency holiday, Special makeup day..."
                  value={targetReason}
                  onChange={(e) => setTargetReason(e.target.value)}
                />
                <div style={{ display: "flex", flexWrap: "wrap", gap: "4px", marginTop: "6px" }}>
                  {["Emergency holiday", "College event", "Special working day", "Institutional announcement"].map((r) => (
                    <button
                      key={r}
                      type="button"
                      className="btn btn-sm"
                      style={{ fontSize: "11px", padding: "3px 7px" }}
                      onClick={() => setTargetReason(r)}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "16px", paddingTop: "12px", borderTop: "1px solid var(--line)", flexWrap: "wrap", gap: "8px" }}>
            <div>
              {currentMgmtDay?.isOverride ? (
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={async () => {
                    if (semester) {
                      await calendarService.overrideDay(semester.id, mgmtDate, "Working Day", "Reverted to default", userEmail);
                      await loadCalendar();
                      onToast(`Schedule for ${mgmtDate} reverted to default timetable.`, "info");
                    }
                  }}
                >
                  Reset to Institutional Default
                </button>
              ) : (
                <span className="muted" style={{ fontSize: "12px" }}>Default institutional timetable active for this date.</span>
              )}
            </div>
            <div>
              <button type="button" className="btn btn-primary" onClick={handleOpenConfirm}>
                <Save size={16} /> Save Changes
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Week Schedule Summary KPIs */}
      <div className="grid g4" style={{ marginBottom: "16px" }}>
        <div className="card kpi">
          <div className="label">Working Days Counted</div>
          <div className="v c-primary">{workingDaysCount}</div>
        </div>
        <div className="card kpi">
          <div className="label">Non-working Days</div>
          <div className="v muted">{nonWorkingDaysCount}</div>
        </div>
        <div className="card kpi">
          <div className="label">Attendance Sessions</div>
          <div className="v c-ok">{workingDaysCount}</div>
        </div>
        <div className="card kpi">
          <div className="label">Class Weekly Target</div>
          <div className="v c-ok">{semester?.attendanceTarget || 75}%</div>
        </div>
      </div>

      <div className="grid g2e" style={{ marginBottom: "16px" }}>
        <section className="card">
          <div className="card-h">
            <h2>Daily Schedule Details</h2>
          </div>
          <div className="tbl-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Day Status</th>
                  <th>Working Flag</th>
                  <th>Timetable Note / Reason</th>
                </tr>
              </thead>
              <tbody>
                {weekDaysData.map((d) => (
                  <tr key={d.date}>
                    <td>
                      <b>{d.date}</b>{" "}
                      <span className="muted small">
                        ({new Date(d.date).toLocaleDateString("en-US", { weekday: "short" })})
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${d.isWorking ? "ok" : "muted"}`}>
                        {d.status}
                      </span>
                      {d.isOverride && (
                        <span className="badge warn" style={{ fontSize: "10px", marginLeft: "4px" }}>
                          Override
                        </span>
                      )}
                    </td>
                    <td>{d.isWorking ? "Yes" : "No"}</td>
                    <td className="small muted">{d.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <div className="card-h">
            <h2>Weekly Working Pattern</h2>
            <span className="label">Academic schedule configuration</span>
          </div>
          <p className="muted small" style={{ marginBottom: "12px" }}>
            The AttendEdge weekly calendar evaluates working days vs institutional holidays.
            Non-working days are automatically excluded from attendance calculations.
          </p>
          <div className="list">
            {weekDaysData.map((d) => (
              <div key={d.date}>
                <span>
                  <b>{new Date(d.date).toLocaleDateString("en-US", { weekday: "long" })}</b> ({d.date})
                </span>
                <span className={`badge ${d.isWorking ? "ok" : "muted"}`}>
                  {d.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Confirm Override Modal */}
      <Modal
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        title="Confirm Working Day Override"
      >
        <p className="muted">
          You are requesting an authorized institutional schedule override for <b>{mgmtDate}</b>.
        </p>
        <div style={{ background: "var(--bg)", padding: "12px", borderRadius: "8px", border: "1px solid var(--line)", margin: "12px 0", fontSize: "13.5px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
            <span className="muted">Selected Date:</span>
            <b>{mgmtDate}</b>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
            <span className="muted">New Effective Status:</span>
            <b>{targetStatus}</b>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span className="muted">Reason Provided:</span>
            <b>{targetReason}</b>
          </div>
        </div>

        <div className="notice info" style={{ marginBottom: "14px" }}>
          {targetStatus === "Non-Working Day" || targetStatus === "Holiday"
            ? "⚠️ Changing this date to Non-working will cause hardware attendance scans on this date to be rejected."
            : "✅ Changing this date to Working Day will permit attendance scanning during the 08:00–08:35 window."}
        </div>

        <div className="dlg-actions">
          <button className="btn" onClick={() => setIsConfirmOpen(false)}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={handleApplyOverride}>
            Confirm & Save to Supabase
          </button>
        </div>
      </Modal>

      {/* Audit History Modal */}
      <Modal
        isOpen={isAuditOpen}
        onClose={() => setIsAuditOpen(false)}
        title="Schedule Modification Audit History"
        wide
      >
        <p className="muted">
          Read-only institutional audit trail of all faculty-authorized working day and non-working day overrides.
        </p>
        <div className="tbl-wrap" style={{ maxHeight: "360px", overflowY: "auto", margin: "14px 0" }}>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Effective Status</th>
                <th>Reason Provided</th>
                <th>Authorized By</th>
                <th>Recorded Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {auditList.length > 0 ? (
                auditList.map((a) => (
                  <tr key={a.id}>
                    <td><b>{a.date}</b></td>
                    <td>
                      <span className={`badge ${a.newIsWorking ? "ok" : "muted"}`}>
                        {a.newStatus}
                      </span>
                    </td>
                    <td>{a.reason}</td>
                    <td>{a.facultyEmail}</td>
                    <td className="small muted">{new Date(a.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="empty">
                    No schedule override modifications recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="dlg-actions">
          <button className="btn btn-primary" onClick={() => setIsAuditOpen(false)}>
            Close
          </button>
        </div>
      </Modal>
    </>
  );
};
