import React, { useState, useEffect } from "react";
import { Info, Check, Calendar, Save } from "lucide-react";
import { Semester, SemesterStatus } from "../types";
import { semesterService } from "../services/semesterService";
import { calendarService } from "../services/calendarService";

interface SettingsPageProps {
  currentSemester: Semester | null;
  onSemesterChange: (sem: Semester) => void;
  onToast: (msg: string, type: "ok" | "warn" | "bad" | "info") => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  currentSemester,
  onSemesterChange,
  onToast,
}) => {
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [selectedSemNum, setSelectedSemNum] = useState<number>(4);

  // Form State
  const [department, setDepartment] = useState("Electronics Engineering");
  const [classSection, setClassSection] = useState("Section A");
  const [academicYear, setAcademicYear] = useState("2026-27");
  const [startDate, setStartDate] = useState("2026-11-29");
  const [endDate, setEndDate] = useState("2027-04-30");
  const [targetPct, setTargetPct] = useState(75);
  const [openTime, setOpenTime] = useState("08:00");
  const [closeTime, setCloseTime] = useState("08:35");
  const [semStatus, setSemStatus] = useState<SemesterStatus>("Active");

  // Weekday pattern: 0=Sun..6=Sat
  const [weekdayPattern, setWeekdayPattern] = useState<Record<number, boolean>>({
    0: false, // Sun
    1: true,  // Mon
    2: true,  // Tue
    3: true,  // Wed
    4: true,  // Thu
    5: true,  // Fri
    6: false, // Sat
  });

  useEffect(() => {
    loadAllSemesters();
  }, []);

  const loadAllSemesters = async () => {
    const list = await semesterService.getSemesters();
    setSemesters(list);
    const initial = list.find((s) => s.semesterNumber === 4) || list[0];
    if (initial) loadSemesterIntoForm(initial);
  };

  const loadSemesterIntoForm = (sem: Semester) => {
    setSelectedSemNum(sem.semesterNumber);
    setDepartment(sem.department);
    setClassSection(sem.classSection);
    setAcademicYear(sem.academicYear);
    setStartDate(sem.startDate);
    setEndDate(sem.endDate);
    setTargetPct(sem.attendanceTarget);
    setOpenTime(sem.openingTime.slice(0, 5));
    setCloseTime(sem.closingTime.slice(0, 5));
    setSemStatus(sem.status);
  };

  const handleSelectSemester = (semNum: number) => {
    const sem = semesters.find((s) => s.semesterNumber === semNum);
    if (sem) {
      loadSemesterIntoForm(sem);
    } else {
      setSelectedSemNum(semNum);
      setSemStatus("Upcoming");
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const existing = semesters.find((s) => s.semesterNumber === selectedSemNum);

    const updated: Semester = {
      id: existing ? existing.id : "sem-" + selectedSemNum,
      semesterNumber: selectedSemNum,
      academicYear,
      department,
      classSection,
      startDate,
      endDate,
      attendanceTarget: targetPct,
      openingTime: `${openTime}:00`,
      closingTime: `${closeTime}:00`,
      status: semStatus,
      isCurrent: semStatus === "Active",
    };

    const saved = await semesterService.saveSemester(updated);

    // Generate or update academic calendar days based on weekday pattern
    const workingDaysList = Object.entries(weekdayPattern)
      .filter(([_, isWork]) => isWork)
      .map(([dow]) => Number(dow));

    const generatedDays = calendarService.generateCalendarDays(
      saved.id,
      startDate,
      endDate,
      workingDaysList
    );
    await calendarService.saveCalendarDays(saved.id, generatedDays);

    onSemesterChange(saved);
    await loadAllSemesters();
    onToast(`Settings for Semester ${selectedSemNum} saved successfully.`, "ok");
  };

  return (
    <>
      <div className="notice info" style={{ marginBottom: "16px" }}>
        <Info size={18} />
        <div>
          Changes made here update the active academic calendar and hardware window comparison immediately in Supabase.
          Each semester (1 to 8) has completely independent settings.
        </div>
      </div>

      <form onSubmit={handleSaveSettings} className="stack">
        {/* Semester 4 Urgent Notice / Configuration banner */}
        {selectedSemNum === 4 && (
          <div className="banner" style={{ background: "linear-gradient(135deg, #505BD4, #3F49B8)" }}>
            <div>
              <h2>Semester 4 Academic Setup (Immediate Action)</h2>
              <p>
                Configure dates, attendance target (75%), and generate working-day calendar for Semester 4 starting tomorrow.
              </p>
            </div>
            <span className="badge ok" style={{ fontSize: "14px", padding: "6px 14px" }}>
              Active Configuration
            </span>
          </div>
        )}

        <section className="card">
          <div className="card-h">
            <h2>Semester Selection & Scope</h2>
            <span className="badge info">Semesters 1 to 8 Supported</span>
          </div>

          <div className="toolbar" style={{ marginBottom: "16px" }}>
            <span className="label" style={{ marginRight: "8px" }}>Select Semester to Configure:</span>
            <div className="seg">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((num) => (
                <button
                  key={num}
                  type="button"
                  className={selectedSemNum === num ? "active" : ""}
                  onClick={() => handleSelectSemester(num)}
                >
                  Sem {num}
                </button>
              ))}
            </div>
          </div>

          <div className="formgrid">
            <div className="field">
              <label>Department</label>
              <input
                className="input"
                required
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Class / Section</label>
              <input
                className="input"
                required
                value={classSection}
                onChange={(e) => setClassSection(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Academic Year</label>
              <input
                className="input"
                placeholder="2026-27"
                required
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Semester Status</label>
              <select
                className="select"
                value={semStatus}
                onChange={(e) => setSemStatus(e.target.value as SemesterStatus)}
              >
                <option value="Upcoming">Upcoming</option>
                <option value="Active">Active</option>
                <option value="Completed">Completed</option>
              </select>
            </div>
            <div className="field">
              <label>Semester Start Date</label>
              <input
                className="input"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Semester End Date</label>
              <input
                className="input"
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-h">
            <h2>Weekly Working Pattern (Institutional Timetable)</h2>
            <span className="label">Applied across semester calendar</span>
          </div>
          <p className="muted small" style={{ marginBottom: "14px" }}>
            Select which weekdays are regular working days for Semester {selectedSemNum}.
            Unchecked days will be generated as Non-working days. Individual date overrides can still be made on any date.
          </p>
          <div className="checks">
            {[
              { dow: 1, label: "Monday" },
              { dow: 2, label: "Tuesday" },
              { dow: 3, label: "Wednesday" },
              { dow: 4, label: "Thursday" },
              { dow: 5, label: "Friday" },
              { dow: 6, label: "Saturday" },
              { dow: 0, label: "Sunday" },
            ].map((d) => (
              <label key={d.dow} style={{ fontWeight: weekdayPattern[d.dow] ? 600 : 400 }}>
                <input
                  type="checkbox"
                  checked={weekdayPattern[d.dow]}
                  onChange={(e) => setWeekdayPattern({ ...weekdayPattern, [d.dow]: e.target.checked })}
                />
                {d.label} {weekdayPattern[d.dow] ? "(Working)" : "(Off)"}
              </label>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="card-h">
            <h2>Attendance Window (Hardware Comparator)</h2>
            <span className="badge info">08:00 - 08:35</span>
          </div>
          <div className="formgrid">
            <div className="field">
              <label>Attendance Opens (IST)</label>
              <input
                className="input"
                type="time"
                required
                value={openTime}
                onChange={(e) => setOpenTime(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Attendance Closes (IST, Inclusive)</label>
              <input
                className="input"
                type="time"
                required
                value={closeTime}
                onChange={(e) => setCloseTime(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Attendance Target (%)</label>
              <input
                className="input"
                type="number"
                min="1"
                max="100"
                required
                value={targetPct}
                onChange={(e) => setTargetPct(Number(e.target.value))}
              />
            </div>
          </div>
        </section>

        <div>
          <button className="btn btn-primary" type="submit">
            <Save size={16} /> Save Settings & Apply Calendar
          </button>
        </div>
      </form>
    </>
  );
};
