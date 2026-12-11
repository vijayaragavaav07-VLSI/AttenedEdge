import { BarcodeScanRecord, HardwareDevice } from "../types";
import { isSupabaseConfigured, supabase } from "./supabaseClient";

const BARCODE_BUCKET = "attendance-barcode-images";
const LOCAL_SCANS_KEY = "attendedge_barcode_scans_v1";

export type HeartbeatConnectionStatus = "Connected" | "Connection delayed" | "Disconnected";

export interface EvaluatedDeviceHeartbeat {
  status: HeartbeatConnectionStatus;
  badgeClass: "ok" | "warn" | "bad";
  ageSeconds: number | null;
  lastHeartbeatIst: string | null;
}

export function formatIstDateTime(isoTimestamp?: string | null): string | null {
  if (!isoTimestamp) return null;
  const parsed = Date.parse(isoTimestamp);
  if (Number.isNaN(parsed)) return null;
  const formatted = new Date(parsed).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  return `${formatted} IST`;
}

export function evaluateDeviceHeartbeat(
  lastHeartbeat?: string | null,
  nowMs = Date.now()
): EvaluatedDeviceHeartbeat {
  if (!lastHeartbeat) {
    return {
      status: "Disconnected",
      badgeClass: "bad",
      ageSeconds: null,
      lastHeartbeatIst: null,
    };
  }

  const ts = Date.parse(lastHeartbeat);
  if (Number.isNaN(ts)) {
    return {
      status: "Disconnected",
      badgeClass: "bad",
      ageSeconds: null,
      lastHeartbeatIst: null,
    };
  }

  const ageSeconds = Math.max(0, Math.floor((nowMs - ts) / 1000));
  const lastHeartbeatIst = formatIstDateTime(lastHeartbeat);

  if (ageSeconds < 30) {
    return {
      status: "Connected",
      badgeClass: "ok",
      ageSeconds,
      lastHeartbeatIst,
    };
  }
  if (ageSeconds <= 90) {
    return {
      status: "Connection delayed",
      badgeClass: "warn",
      ageSeconds,
      lastHeartbeatIst,
    };
  }
  return {
    status: "Disconnected",
    badgeClass: "bad",
    ageSeconds,
    lastHeartbeatIst,
  };
}

function loadLocalScansMap(): Record<string, BarcodeScanRecord[]> {
  try {
    const raw = localStorage.getItem(LOCAL_SCANS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export const barcodeScanService = {
  getLocalScans(): BarcodeScanRecord[] {
    const byDate = loadLocalScansMap();
    return Object.values(byDate).flat();
  },

  saveLocalScan(scan: BarcodeScanRecord): void {
    const byDate = loadLocalScansMap();
    const list = byDate[scan.scanDate] || [];
    // Keep newest first, avoid duplicate scanId on the same day
    const filtered = list.filter((s) => s.scanId !== scan.scanId);
    byDate[scan.scanDate] = [scan, ...filtered];
    try {
      localStorage.setItem(LOCAL_SCANS_KEY, JSON.stringify(byDate));
    } catch {
      // If localStorage quota is tight, trim oldest days
      const dates = Object.keys(byDate).sort();
      if (dates.length > 1) {
        delete byDate[dates[0]];
        localStorage.setItem(LOCAL_SCANS_KEY, JSON.stringify(byDate));
      }
    }
  },
  async getCameraStatus(): Promise<HardwareDevice | null> {
    if (!isSupabaseConfigured) {
      throw new Error("Supabase is not configured. Unable to read ESP32-CAM heartbeat.");
    }

    const { data, error } = await supabase
      .from("hardware_devices")
      .select("*")
      .eq("device_type", "ESP32-CAM")
      .order("last_heartbeat", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      throw new Error(`Database error reading camera heartbeat: ${error.message}`);
    }
    if (!data) return null;

    const evaluated = evaluateDeviceHeartbeat(data.last_heartbeat);

    return {
      id: data.id,
      deviceId: data.device_id,
      deviceName: data.device_name,
      deviceType: data.device_type,
      status: evaluated.status,
      firmwareVersion: data.firmware_version || "v1.0.0",
      protocolVersion: data.protocol_version || "HTTPS-RGB565",
      lastHeartbeat: data.last_heartbeat || undefined,
      lastIp: data.last_ip || undefined,
      errorMessage: data.error_message || undefined,
    };
  },

  async getRecentScans(limit = 100): Promise<BarcodeScanRecord[]> {
    const localScans = this.getLocalScans();
    if (!isSupabaseConfigured) return localScans;

    const { data, error } = await supabase
      .from("barcode_scans")
      .select("*")
      .order("scan_timestamp", { ascending: false })
      .limit(limit);

    if (error) {
      if (localScans.length > 0) return localScans;
      throw new Error(`Failed to load barcode scans: ${error.message}`);
    }

    if (!data || data.length === 0) return localScans;

    const paths = data.map((row: any) => row.image_path).filter(Boolean);
    const signedUrlMap: Record<string, string> = {};

    if (paths.length > 0) {
      const { data: signedList } = await supabase.storage
        .from(BARCODE_BUCKET)
        .createSignedUrls(paths, 300); // 5-minute faculty-only signed URLs

      if (signedList) {
        for (const item of signedList) {
          if (item.path && item.signedUrl) {
            signedUrlMap[item.path] = item.signedUrl;
          }
        }
      }
    }

    const remoteScans: BarcodeScanRecord[] = data.map((row: any) => ({
      id: row.id,
      scanId: row.scan_id,
      studentId: row.student_id,
      rollNumber: row.roll_number,
      studentName: row.student_name,
      imagePath: row.image_path,
      signedImageUrl: signedUrlMap[row.image_path] || null,
      scanDate: row.scan_date,
      scanTime: row.scan_time,
      scanTimestamp: row.scan_timestamp,
      barcodeFormat: row.barcode_format || "Code 128",
      decodingStatus: row.decoding_status,
      deviceId: row.device_id,
      processingStatus: row.processing_status,
      approvalStatus: row.approval_status || "Pending",
      approvedByEmail: row.approved_by_email,
      approvedAt: row.approved_at,
      approvalNote: row.approval_note,
      attendanceRecordId: row.attendance_record_id,
      errorMessage: row.error_message,
    }));

    const seenIds = new Set(remoteScans.map((s) => s.scanId));
    const merged = [...remoteScans, ...localScans.filter((s) => !seenIds.has(s.scanId))];
    return merged.sort((a, b) => b.scanTimestamp.localeCompare(a.scanTimestamp));
  },

  async reviewScan(
    scanId: string,
    action: "approve" | "reject",
    note?: string
  ): Promise<{ success: boolean; message?: string; attendanceRecorded?: boolean }> {
    if (!isSupabaseConfigured) {
      throw new Error("Supabase cloud authentication is required for faculty approval.");
    }

    const { data, error } = await supabase.functions.invoke("approve-barcode-scan", {
      body: { scanId, action, note },
    });

    if (error) {
      throw new Error(error.message || "Approval request failed.");
    }
    if (!data?.success) {
      throw new Error(data?.message || "Approval rejected by server.");
    }
    return data;
  },
};
