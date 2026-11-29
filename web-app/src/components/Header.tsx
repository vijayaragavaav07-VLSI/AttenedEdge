import React from "react";
import { Clock } from "lucide-react";
import { Semester } from "../types";

interface HeaderProps {
  title: string;
  subtitle?: string;
  semester: Semester | null;
  selectedDate: string;
  onDateChange: (date: string) => void;
  isCloudConnected: boolean;
  isFpgaConnected: boolean;
  clockTime: string;
}

export const Header: React.FC<HeaderProps> = ({
  title,
  subtitle,
  semester,
  selectedDate,
  onDateChange,
  isCloudConnected,
  isFpgaConnected,
  clockTime,
}) => {
  const dayName = new Date(selectedDate).toLocaleDateString("en-US", { weekday: "long" });

  return (
    <header className="page-head">
      <div>
        <div className="mono">
          {dayName} · {subtitle || "FSM Hardware Overview"}
        </div>
        <h1>{title}</h1>
        <div className="muted small">
          {semester
            ? `${semester.department} · Semester ${semester.semesterNumber} · ${semester.classSection} · AY ${semester.academicYear}`
            : "Electronics Engineering · Semester 4 · Section A · AY 2026-27"}
        </div>
      </div>
      <div className="head-ctl">
        <div className="field">
          <label htmlFor="selDate">Selected date</label>
          <input
            id="selDate"
            className="input"
            type="date"
            value={selectedDate}
            onChange={(e) => onDateChange(e.target.value)}
          />
        </div>

        <span
          className="pill"
          title={isCloudConnected ? "Connected to Supabase PostgreSQL" : "Local Mode: Configure Supabase .env"}
        >
          <span className={`dot ${isCloudConnected ? "ok" : "off"}`}></span>
          {isCloudConnected ? "Supabase: Active" : "Mode: Local Sandbox"}
        </span>

        <span className="pill">
          <span className={`dot ${isFpgaConnected ? "ok" : "off"}`} aria-hidden="true"></span>
          {isFpgaConnected ? "Basys 3 Connected" : "FPGA Disconnected (Sim FSM)"}
        </span>

        <span className="pill">
          <Clock size={14} />
          <span>{clockTime}</span>
          <span className="muted">IST</span>
        </span>
      </div>
    </header>
  );
};
