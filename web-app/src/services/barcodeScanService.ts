import { BarcodeScanRecord, HardwareDevice } from "../types";
import { isSupabaseConfigured, supabase } from "./supabaseClient";

const BARCODE_BUCKET = "attendance-barcode-images";

export const barcodeScanService = {
  async getCameraStatus(): Promise<HardwareDevice | null> {
    if (!isSupabaseConfigured) return null;

    const { data, error } = await supabase
      .from("hardware_devices")
      .select("*")
      .eq("device_type", "ESP32-CAM")
      .order("last_heartbeat", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) return null;

    return {
      id: data.id,
      deviceId: data.device_id,
      deviceName: data.device_name,
      deviceType: data.device_type,
      status: data.status,
      firmwareVersion: data.firmware_version || "v1.0.0",
      protocolVersion: data.protocol_version || "HTTPS-RGB565",
      lastHeartbeat: data.last_heartbeat || undefined,
      errorMessage: data.error_message || undefined,
    };
  },

  async getRecentScans(limit = 25): Promise<BarcodeScanRecord[]> {
    if (!isSupabaseConfigured) return [];

    const { data, error } = await supabase
      .from("barcode_scans")
      .select("*")
      .order("scan_timestamp", { ascending: false })
      .limit(limit);

    if (error) {
      throw new Error(`Failed to load barcode scans: ${error.message}`);
    }

    if (!data || data.length === 0) return [];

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

    return data.map((row: any) => ({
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
