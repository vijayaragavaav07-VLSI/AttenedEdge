import React from "react";
import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  CalendarCheck,
  Users,
  CalendarDays,
  BarChart3,
  GraduationCap,
  FileText,
  Cpu,
  ScanBarcode,
  Settings as SettingsIcon,
  LogOut,
} from "lucide-react";

interface SidebarProps {
  onLogout: () => void;
  userEmail: string;
  isSupabaseAuth: boolean;
  onClose?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ onLogout, userEmail, isSupabaseAuth, onClose }) => {
  const navItems = [
    { to: "/overview", label: "Overview", icon: LayoutDashboard },
    { to: "/daily", label: "Daily Attendance", icon: CalendarCheck },
    { to: "/students", label: "Students", icon: Users },
    { to: "/weekly", label: "Weekly Reports", icon: CalendarDays },
    { to: "/monthly", label: "Monthly Performance", icon: BarChart3 },
    { to: "/semester", label: "Semester Analytics", icon: GraduationCap },
    { to: "/pdf", label: "PDF Reports", icon: FileText },
    { to: "/barcode", label: "Barcode Scanning", icon: ScanBarcode },
    { to: "/device", label: "Device Status", icon: Cpu },
    { to: "/settings", label: "Settings", icon: SettingsIcon },
  ];

  return (
    <aside className="sidebar" id="sidebar" aria-label="Main navigation">
      <div className="brand">
        <svg className="logo" viewBox="0 0 40 40" aria-hidden="true">
          <rect width="40" height="40" rx="11" fill="#505BD4"></rect>
          <path d="M11 12.5h12M11 20h8M11 27.5h12" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".55"></path>
          <path d="M21 21.5l4.6 4.6L33 17" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" fill="none"></path>
        </svg>
        <div>
          <b>AttendEdge</b>
          <span>FSM & Flip-Flop System</span>
        </div>
      </div>

      <hr />

      <nav className="nav" aria-label="Sections">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => (isActive ? "active" : "")}
              onClick={onClose}
            >
              <Icon size={19} />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="side-foot">
        <div className="profile">
          <div className="avatar" aria-hidden="true">
            {userEmail ? userEmail.charAt(0).toUpperCase() : "F"}
          </div>
          <div>
            <b>{userEmail ? userEmail.split("@")[0] : "Faculty"}</b>
            <div>
              <span className={`auth-badge ${isSupabaseAuth ? "badge-supabase" : "badge-demo"}`}>
                {isSupabaseAuth ? "Supabase Faculty" : "Demo Mode"}
              </span>
            </div>
          </div>
        </div>
        <button
          className="btn btn-sm"
          style={{ width: "100%", marginTop: "10px" }}
          onClick={onLogout}
        >
          <LogOut size={16} /> Log out
        </button>
      </div>
    </aside>
  );
};
