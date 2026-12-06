import React, { useEffect, useState } from "react";
import { Camera, RefreshCw, ScanBarcode, Image as ImageIcon, ShieldCheck, AlertCircle } from "lucide-react";
import { BarcodeDecodingStatus, BarcodeScanRecord, HardwareDevice, Student } from "../types";
import { barcodeScanService } from "../services/barcodeScanService";
import { studentService } from "../services/studentService";
import { attendanceService } from "../services/attendanceService";
import { decodeBarcodeFromImageUrl } from "../utils/webBarcodeDecoder";
import { isSupabaseConfigured } from "../services/supabaseClient";
import { Modal } from "../components/Modal";

interface BarcodeScanningPageProps {
  onToast: (msg: string, type: "ok" | "warn" | "bad" | "info") => void;
}

function getStatusBadgeClass(status: BarcodeDecodingStatus): string {
  switch (status) {
    case "Student verified":
      return "ok";
    case "Barcode detected":
    case "Image received":
      return "info";
    case "Duplicate scan":
      return "warn";
    case "Invalid barcode":
    case "Processing failed":
      return "bad";
    default:
      return "muted";
  }
}

export const BarcodeScanningPage: React.FC<BarcodeScanningPageProps> = ({ onToast }) => {
  const [scans, setScans] = useState<BarcodeScanRecord[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [camera, setCamera] = useState<HardwareDevice | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [decodingId, setDecodingId] = useState<string | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [previewScan, setPreviewScan] = useState<BarcodeScanRecord | null>(null);

  const decodeAndMarkPresent = async (
    scan: BarcodeScanRecord,
    roster: Student[],
    silent = false
  ): Promise<BarcodeScanRecord> => {
    if (!scan.signedImageUrl) return scan;
    setDecodingId(scan.scanId);
    try {
      const decoded = await decodeBarcodeFromImageUrl(scan.signedImageUrl);
      if (!decoded) {
        if (!silent) onToast("No readable Code 128 barcode detected in image.", "warn");
        return {
          ...scan,
          decodingStatus: "Invalid barcode",
          processingStatus: "No readable Code 128 barcode found",
        };
      }

      const matched = roster.find(
        (s) => s.rollNumber.toUpperCase() === decoded.toUpperCase() && s.isActive
      );

      if (!matched) {
        if (!silent) onToast(`Decoded '${decoded}', but not found in active student roster.`, "warn");
        return {
          ...scan,
          rollNumber: decoded,
          decodingStatus: "Invalid barcode",
          processingStatus: "Unknown or inactive student roll number",
        };
      }

      const existing = await attendanceService.getRecordsForDate(scan.scanDate);
      const alreadyPresent = Boolean(existing[matched.rollNumber]);

      if (!alreadyPresent) {
        await attendanceService.saveRecord({
          id: scan.id || scan.scanId,
          sessionId: scan.scanId,
          studentId: matched.id,
          rollNumber: matched.rollNumber,
          studentName: matched.name,
          semesterId: "sem-4",
          date: scan.scanDate,
          scanTime: scan.scanTime,
          scanTimestamp: scan.scanTimestamp,
          flipFlopBit: 1,
          hardwareSource: "esp32_cam",
          captureId: 0,
          fsmStatusCode: 4,
        });
        onToast(`Decoded ${matched.rollNumber} (${matched.name}) — marked Present!`, "ok");
      } else if (!silent) {
        onToast(`${matched.rollNumber} (${matched.name}) is already marked Present for ${scan.scanDate}.`, "info");
      }

      return {
        ...scan,
        studentId: matched.id,
        rollNumber: matched.rollNumber,
        studentName: matched.name,
        decodingStatus: "Student verified",
        approvalStatus: "Approved",
        processingStatus: alreadyPresent
          ? "Present (Already recorded)"
          : "Present (Decoded & Recorded)",
      };
    } catch (err: any) {
      if (!silent) onToast(err?.message || "Failed to decode barcode image.", "bad");
      return scan;
    } finally {
      setDecodingId(null);
    }
  };

  const handleReview = async (scan: BarcodeScanRecord, action: "approve" | "reject") => {
    setSubmittingId(scan.scanId);
    try {
      const res = await barcodeScanService.reviewScan(scan.scanId, action);
      onToast(
        action === "approve"
          ? `Approved ${scan.rollNumber}: attendance recorded.`
          : `Rejected scan ${scan.scanId}.`,
        action === "approve" ? "ok" : "info"
      );
      if (res.success) {
        await loadData();
      }
    } catch (err: any) {
      onToast(err?.message || "Failed to process faculty approval.", "bad");
    } finally {
      setSubmittingId(null);
    }
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [camData, scanRows, roster] = await Promise.all([
        barcodeScanService.getCameraStatus(),
        barcodeScanService.getRecentScans(25),
        studentService.getStudents(),
      ]);
      setCamera(camData);
      setStudents(roster);

      // Automatically decode any newly received scan images in the web browser and mark Present
      const processedScans = await Promise.all(
        scanRows.map(async (row) => {
          if (row.signedImageUrl && (!row.rollNumber || row.decodingStatus === "Image received")) {
            return await decodeAndMarkPresent(row, roster, true);
          }
          return row;
        })
      );
      setScans(processedScans);
    } catch (err: any) {
      onToast(err?.message || "Failed to load barcode scan history.", "bad");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const latest = scans[0] || null;
  const currentScannerStatus: BarcodeDecodingStatus = latest
    ? latest.decodingStatus
    : "Waiting for camera";

  const isCameraConnected = camera?.status === "Connected";

  return (
    <>
      {!isSupabaseConfigured && (
        <div className="notice" style={{ marginBottom: "16px" }}>
          <AlertCircle size={18} />
          <div>
            <b>Supabase Cloud Required for Live Barcode Ingestion</b>
            <br />
            Configure Supabase credentials to receive ESP32-CAM uploads, view signed Storage images, and inspect live scan history.
          </div>
        </div>
      )}

      <div className="grid g3" style={{ marginBottom: "16px" }}>
        <section className="card">
          <div className="row spread" style={{ marginBottom: "8px" }}>
            <span className="label">ESP32-CAM Status</span>
            <span className={`badge ${isCameraConnected ? "ok" : "muted"}`}>
              <Camera size={13} />
              {camera ? camera.status : "Waiting for camera"}
            </span>
          </div>
          <div className="small">
            <b>Device:</b> {camera?.deviceId || "ESP32CAM-GATE-01"}
          </div>
          <div className="muted tiny" style={{ marginTop: "4px" }}>
            Format: RGB565 (320 × 240) → 24-bit BMP
            {camera?.lastHeartbeat
              ? ` · Last heartbeat: ${new Date(camera.lastHeartbeat).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })} IST`
              : ""}
          </div>
        </section>

        <section className="card">
          <div className="row spread" style={{ marginBottom: "8px" }}>
            <span className="label">Barcode Scanner Status</span>
            <span className={`badge ${getStatusBadgeClass(currentScannerStatus)}`}>
              <ScanBarcode size={13} />
              {currentScannerStatus}
            </span>
          </div>
          <div className="small">
            <b>Decoder:</b> Code 128 (Server-side)
          </div>
          <div className="muted tiny" style={{ marginTop: "4px" }}>
            {latest
              ? `Last scan: ${latest.processingStatus}`
              : "Awaiting authenticated frame upload from ESP32-CAM."}
          </div>
        </section>

        <section className="card">
          <div className="row spread" style={{ marginBottom: "8px" }}>
            <span className="label">Storage & Attendance Gate</span>
            <span className="badge ok">
              <ShieldCheck size={13} />
              Private Bucket
            </span>
          </div>
          <div className="small">
            <b>Bucket:</b> <code>attendance-barcode-images</code>
          </div>
          <div className="muted tiny" style={{ marginTop: "4px" }}>
            Window: 08:00–08:35 IST · Faculty signed URLs only
          </div>
        </section>
      </div>

      <section className="card" style={{ marginBottom: "16px" }}>
        <div className="card-h">
          <h2>Latest Captured Barcode Scan</h2>
          <button className="btn btn-sm" onClick={loadData} disabled={loading}>
            <RefreshCw size={14} /> {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {latest ? (
          <div className="grid g2">
            <div>
              {latest.signedImageUrl ? (
                <img
                  src={latest.signedImageUrl}
                  alt={`Barcode capture ${latest.scanId}`}
                  style={{
                    width: "100%",
                    maxWidth: "360px",
                    borderRadius: "10px",
                    border: "1px solid var(--line)",
                    background: "#fcfbf9",
                    display: "block",
                  }}
                />
              ) : (
                <div className="empty">
                  <ImageIcon size={24} style={{ marginBottom: "6px" }} />
                  <b>Image preview unavailable</b>
                  Signed URL could not be generated for <code>{latest.imagePath}</code>.
                </div>
              )}
            </div>

            <dl className="kv">
              <dt>Roll Number</dt>
              <dd className="rollc">{latest.rollNumber || "Not decoded"}</dd>

              <dt>Student Name</dt>
              <dd><b>{latest.studentName || "Unknown / Unverified"}</b></dd>

              <dt>Scan Date</dt>
              <dd>{latest.scanDate}</dd>

              <dt>Scan Time (IST)</dt>
              <dd>{latest.scanTime} Asia/Kolkata</dd>

              <dt>Decoding Status</dt>
              <dd>
                <span className={`badge ${getStatusBadgeClass(latest.decodingStatus)}`}>
                  {latest.decodingStatus}
                </span>
              </dd>

              <dt>Processing Status</dt>
              <dd>{latest.processingStatus}</dd>

              <dt>Faculty Approval</dt>
              <dd>
                <span
                  className={`badge ${
                    latest.approvalStatus === "Approved"
                      ? "ok"
                      : latest.approvalStatus === "Rejected"
                      ? "bad"
                      : "warn"
                  }`}
                >
                  {latest.approvalStatus}
                </span>
                {latest.approvedByEmail && (
                  <span className="muted tiny" style={{ marginLeft: "8px" }}>
                    by {latest.approvedByEmail}
                  </span>
                )}
              </dd>

              {latest.signedImageUrl && latest.approvalStatus === "Pending" && (
                <>
                  <dt>Action</dt>
                  <dd className="row" style={{ gap: "8px" }}>
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={decodingId === latest.scanId}
                      onClick={async () => {
                        const updated = await decodeAndMarkPresent(latest, students, false);
                        setScans((prev) => prev.map((s) => (s.scanId === updated.scanId ? updated : s)));
                      }}
                    >
                      {decodingId === latest.scanId ? "Decoding..." : "Decode & Mark Present"}
                    </button>
                    {latest.decodingStatus === "Student verified" && (
                      <>
                        <button
                          className="btn btn-sm"
                          disabled={submittingId === latest.scanId}
                          onClick={() => handleReview(latest, "approve")}
                        >
                          Approve
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          disabled={submittingId === latest.scanId}
                          onClick={() => handleReview(latest, "reject")}
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </dd>
                </>
              )}

              <dt>Barcode Format</dt>
              <dd>{latest.barcodeFormat}</dd>

              <dt>Scan ID</dt>
              <dd className="mono">{latest.scanId}</dd>
            </dl>
          </div>
        ) : (
          <div className="empty">
            <b>Waiting for camera — No barcode scans recorded yet</b>
            Captured Code 128 images uploaded by the ESP32-CAM will appear here with student verification details.
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-h">
          <h2>Recent Barcode Scan History</h2>
          <span className="label">{scans.length} scans</span>
        </div>

        {scans.length > 0 ? (
          <div className="tbl-wrap">
            <table>
              <thead>
                <tr>
                  <th>Preview</th>
                  <th>Roll No.</th>
                  <th>Student Name</th>
                  <th>Date</th>
                  <th>Time (IST)</th>
                  <th>Decoding</th>
                  <th>Approval</th>
                  <th>Processing Result</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {scans.map((scan) => (
                  <tr key={scan.id}>
                    <td>
                      {scan.signedImageUrl ? (
                        <button
                          className="btn btn-sm"
                          onClick={() => setPreviewScan(scan)}
                          title="View full captured barcode image"
                        >
                          <ImageIcon size={14} /> View
                        </button>
                      ) : (
                        <span className="muted tiny">No preview</span>
                      )}
                    </td>
                    <td className="rollc">{scan.rollNumber || "—"}</td>
                    <td>{scan.studentName || "—"}</td>
                    <td>{scan.scanDate}</td>
                    <td>{scan.scanTime}</td>
                    <td>
                      <span className={`badge ${getStatusBadgeClass(scan.decodingStatus)}`}>
                        {scan.decodingStatus}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          scan.approvalStatus === "Approved"
                            ? "ok"
                            : scan.approvalStatus === "Rejected"
                            ? "bad"
                            : "warn"
                        }`}
                      >
                        {scan.approvalStatus}
                      </span>
                    </td>
                    <td>{scan.processingStatus}</td>
                    <td>
                      {scan.signedImageUrl && scan.approvalStatus === "Pending" ? (
                        <span className="row" style={{ gap: "6px" }}>
                          <button
                            className="btn btn-primary btn-sm"
                            disabled={decodingId === scan.scanId}
                            onClick={async () => {
                              const updated = await decodeAndMarkPresent(scan, students, false);
                              setScans((prev) => prev.map((s) => (s.scanId === updated.scanId ? updated : s)));
                            }}
                          >
                            {decodingId === scan.scanId ? "Decoding..." : "Decode & Mark Present"}
                          </button>
                          {scan.decodingStatus === "Student verified" && (
                            <button
                              className="btn btn-danger btn-sm"
                              disabled={submittingId === scan.scanId}
                              onClick={() => handleReview(scan, "reject")}
                            >
                              Reject
                            </button>
                          )}
                        </span>
                      ) : (
                        <span className="muted tiny">
                          {scan.approvedByEmail ? scan.approvedByEmail : scan.approvalStatus === "Approved" ? "Present" : "—"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <b>No scan history available</b>
            Scan records are stored in <code>barcode_scans</code> with private images in <code>attendance-barcode-images</code>.
          </div>
        )}
      </section>

      <Modal
        isOpen={Boolean(previewScan)}
        onClose={() => setPreviewScan(null)}
        title={`Barcode Capture — ${previewScan?.rollNumber || previewScan?.scanId || ""}`}
      >
        {previewScan && (
          <div className="stack">
            {previewScan.signedImageUrl && (
              <img
                src={previewScan.signedImageUrl}
                alt={`Scan ${previewScan.scanId}`}
                style={{ width: "100%", borderRadius: "10px", border: "1px solid var(--line)" }}
              />
            )}
            <dl className="kv">
              <dt>Student</dt>
              <dd>{previewScan.studentName || "Unverified"} ({previewScan.rollNumber || "N/A"})</dd>
              <dt>Timestamp (IST)</dt>
              <dd>{previewScan.scanDate} {previewScan.scanTime}</dd>
              <dt>Status</dt>
              <dd>{previewScan.decodingStatus} — {previewScan.processingStatus}</dd>
              <dt>Storage Path</dt>
              <dd className="mono">{previewScan.imagePath}</dd>
            </dl>
          </div>
        )}
      </Modal>
    </>
  );
};
