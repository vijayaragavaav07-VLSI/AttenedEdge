// AttendEdge Core Domain Types

export interface Student {
  id: string;
  rollNumber: string; // 25EV001..25EV063
  hardwareIndex: number; // 0..62 (64-bit register bit)
  name: string;
  email: string;
  department: string;
  classSection: string;
  semester: number; // 1..8
  academicYear: string;
  gender: "Boy" | "Girl";
  residence: "Hosteller" | "Day Scholar";
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type SemesterStatus = "Upcoming" | "Active" | "Completed";

export interface Semester {
  id: string;
  semesterNumber: number; // 1..8
  academicYear: string; // e.g. "2026-27"
  department: string;
  classSection: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  attendanceTarget: number; // default 75%
  openingTime: string; // HH:MM:SS (default 08:00:00)
  closingTime: string; // HH:MM:SS (default 08:35:00)
  status: SemesterStatus;
  isCurrent: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type DayStatus = "Working Day" | "Non-Working Day" | "Holiday" | "Special Working Day";

export interface CalendarDay {
  id?: string;
  semesterId: string;
  date: string; // YYYY-MM-DD
  dayOfWeek: number; // 0=Sun .. 6=Sat
  status: DayStatus;
  isWorking: boolean;
  isOverride: boolean;
  holidayName?: string;
  facultyReason?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface CalendarAuditRecord {
  id: string;
  semesterId: string;
  date: string;
  previousStatus: string;
  newStatus: string;
  previousIsWorking: boolean;
  newIsWorking: boolean;
  reason: string;
  facultyEmail: string;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  sessionId?: string;
  studentId: string;
  rollNumber: string;
  studentName?: string;
  semesterId: string;
  date: string;
  scanTime: string; // HH:MM:SS
  scanTimestamp: string;
  flipFlopBit: number; // 1
  hardwareSource: "esp32_cam" | "fpga_uart" | "manual_authorized" | "web_fsm_sim";
  captureId: number;
  fsmStatusCode: number; // 1=Already, 2=Bad ID, 3=Out Window, 4=Recorded
}

export interface AttendanceSession {
  id: string;
  semesterId: string;
  date: string;
  sessionStatus: "Not Started" | "Open" | "Closed";
  openedAt?: string;
  closedAt?: string;
  notes?: string;
}

export interface HardwareDevice {
  id: string;
  deviceId: string;
  deviceName: string;
  deviceType: "ESP32-CAM" | "Basys3-FPGA";
  status: "Connected" | "Connection delayed" | "Disconnected" | "Never Connected" | "Error" | "Firmware Pending";
  firmwareVersion: string;
  protocolVersion: string;
  lastHeartbeat?: string;
  lastIp?: string;
  errorMessage?: string;
}

export type BarcodeDecodingStatus =
  | "Waiting for camera"
  | "Image received"
  | "Barcode detected"
  | "Student verified"
  | "Invalid barcode"
  | "Duplicate scan"
  | "Processing failed";

export interface BarcodeScanRecord {
  id: string;
  scanId: string;
  studentId?: string | null;
  rollNumber?: string | null;
  studentName?: string | null;
  imagePath: string;
  signedImageUrl?: string | null;
  scanDate: string;
  scanTime: string;
  scanTimestamp: string;
  barcodeFormat: string;
  decodingStatus: BarcodeDecodingStatus;
  deviceId: string;
  processingStatus: string;
  approvalStatus: "Pending" | "Approved" | "Rejected";
  approvedByEmail?: string | null;
  approvedAt?: string | null;
  approvalNote?: string | null;
  attendanceRecordId?: string | null;
  errorMessage?: string | null;
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  department: string;
  role: "faculty" | "admin" | "lab_instructor";
  isActive: boolean;
}
