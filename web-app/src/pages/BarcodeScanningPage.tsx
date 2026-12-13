import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Camera, RefreshCw, ScanBarcode, Image as ImageIcon, ShieldCheck, Video, VideoOff, Calendar, Upload } from "lucide-react";
import { BarcodeDecodingStatus, BarcodeScanRecord, HardwareDevice, Semester, Student } from "../types";
import { barcodeScanService, evaluateDeviceHeartbeat } from "../services/barcodeScanService";
import { studentService } from "../services/studentService";
import { attendanceService } from "../services/attendanceService";
import { decodeBarcodeFromCanvas, decodeBarcodeFromImageUrl } from "../utils/webBarcodeDecoder";
import { Modal } from "../components/Modal";
import { Esp32CamScanner, Esp32CapturePayload } from "../components/Esp32CamScanner";
import { Esp32HealthStatus } from "../services/esp32CamService";

interface BarcodeScanningPageProps {
  semester: Semester | null;
  onToast: (msg: string, type: "ok" | "warn" | "bad" | "info") => void;
}

function normalizeHms(t: string): string {
  const s = String(t || "").trim();
  if (/^\d{2}:\d{2}$/.test(s)) return `${s}:00`;
  return s.slice(0, 8);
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

export const BarcodeScanningPage: React.FC<BarcodeScanningPageProps> = ({ semester, onToast }) => {
  const todayStr = attendanceService.getTodayString();
  const [scans, setScans] = useState<BarcodeScanRecord[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [camera, setCamera] = useState<HardwareDevice | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [heartbeatNowMs, setHeartbeatNowMs] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState<boolean>(true);
  const [decodingId, setDecodingId] = useState<string | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [previewScan, setPreviewScan] = useState<BarcodeScanRecord | null>(null);
  const [selectedDay, setSelectedDay] = useState<string>(todayStr);
  const [uploadingFile, setUploadingFile] = useState<boolean>(false);

  // Camera Source Selector ("laptop" | "upload" | "esp32")
  const [cameraSource, setCameraSource] = useState<"laptop" | "upload" | "esp32">("laptop");
  const [esp32Health, setEsp32Health] = useState<Esp32HealthStatus | null>(null);

  // Laptop Camera State
  const [isLaptopCamOpen, setIsLaptopCamOpen] = useState<boolean>(false);
  const [camError, setCamError] = useState<string>("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const laptopCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isLaptopScanningRef = useRef<boolean>(false);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastAutoRollRef = useRef<{ roll: string; ts: number } | null>(null);

  const openTimeHms = normalizeHms(semester?.openingTime || "08:00:00");
  const closeTimeHms = normalizeHms(semester?.closingTime || "08:35:00");
  const isTimeInWindow = (hms: string) => {
    const t = normalizeHms(hms);
    return t >= openTimeHms && t <= closeTimeHms;
  };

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

  const refreshCameraStatus = async () => {
    try {
      const camData = await barcodeScanService.getCameraStatus();
      setCamera(camData);
      setCameraError(null);
    } catch (err: any) {
      setCameraError(err?.message || "Failed to fetch ESP32-CAM heartbeat from Supabase.");
    } finally {
      setHeartbeatNowMs(Date.now());
    }
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [, scanRows, roster] = await Promise.all([
        refreshCameraStatus(),
        barcodeScanService.getRecentScans(100),
        studentService.getStudents(),
      ]);
      setStudents(roster);

      const processedScans = await Promise.all(
        scanRows.map(async (row) => {
          if (row.signedImageUrl && (!row.rollNumber || row.decodingStatus === "Image received")) {
            return await decodeAndMarkPresent(row, roster, true);
          }
          return row;
        })
      );
      setScans(processedScans);

      // Keep selectedDay if it has scans, otherwise jump to latest scan day or today
      if (processedScans.length > 0 && !processedScans.some((s) => s.scanDate === selectedDay)) {
        setSelectedDay(processedScans[0].scanDate);
      }
    } catch (err: any) {
      onToast(err?.message || "Failed to load barcode scan history.", "bad");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const heartbeatTimer = setInterval(() => {
      refreshCameraStatus();
    }, 5000);
    return () => {
      clearInterval(heartbeatTimer);
      stopLaptopCamera();
    };
  }, []);

  // Laptop Camera Controls
  const stopLaptopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsLaptopCamOpen(false);
  };

  const startLaptopCamera = async () => {
    setCamError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      const msg = "Laptop camera API is not supported in this browser or requires HTTPS.";
      setCamError(msg);
      onToast(msg, "bad");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setIsLaptopCamOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch (err: any) {
      const msg = err?.message || "Camera permission denied or no webcam found.";
      setCamError(msg);
      onToast(msg, "bad");
    }
  };

  // Shared verification, time-window, duplicate check, and attendance recording pipeline
  const processCapturedBarcode = async ({
    decodedRoll,
    capturedDataUrl,
    deviceId,
    scanPrefix,
    sourceLabel,
    imagePathOverride,
  }: {
    decodedRoll: string | null;
    capturedDataUrl: string;
    deviceId: string;
    scanPrefix: string;
    sourceLabel: string;
    imagePathOverride?: string;
  }): Promise<BarcodeScanRecord> => {
    const scanDate = attendanceService.getTodayString();
    const scanTime = attendanceService.getCurrentTimeString();
    const scanTimestamp = new Date().toISOString();
    const scanId = `${scanPrefix}-${scanDate}-${Date.now()}`;

    let rollNumber: string | null = decodedRoll;
    let studentName: string | null = null;
    let studentId: string | null = null;
    let decodingStatus: BarcodeDecodingStatus = "Invalid barcode";
    let approvalStatus: "Pending" | "Approved" | "Rejected" = "Rejected";
    let processingStatus = `No readable Code 128 barcode found (${sourceLabel})`;

    if (!decodedRoll) {
      onToast(`Could not detect a Code 128 barcode (${sourceLabel}).`, "warn");
    } else {
      const matched = students.find(
        (s) => s.rollNumber.toUpperCase() === decodedRoll.toUpperCase() && s.isActive
      );
      if (!matched) {
        processingStatus = "Unknown or inactive student roll number";
        onToast(`Decoded '${decodedRoll}', not found in 63-student roster.`, "warn");
      } else {
        studentId = matched.id;
        rollNumber = matched.rollNumber;
        studentName = matched.name;
        decodingStatus = "Student verified";

        if (!isTimeInWindow(scanTime)) {
          approvalStatus = "Pending";
          processingStatus = `Outside window (${openTimeHms.slice(0, 5)}–${closeTimeHms.slice(0, 5)} IST)`;
          onToast(
            `Decoded ${matched.rollNumber} (${matched.name}), but ${scanTime.slice(0, 5)} is outside ${openTimeHms.slice(0, 5)}–${closeTimeHms.slice(0, 5)} IST. Update limit in Settings to record.`,
            "warn"
          );
        } else {
          const existing = await attendanceService.getRecordsForDate(scanDate);
          const alreadyPresent = Boolean(existing[matched.rollNumber]);
          if (!alreadyPresent) {
            await attendanceService.saveRecord({
              id: scanId,
              sessionId: scanId,
              studentId: matched.id,
              rollNumber: matched.rollNumber,
              studentName: matched.name,
              semesterId: semester?.id || "sem-4",
              date: scanDate,
              scanTime,
              scanTimestamp,
              flipFlopBit: 1,
              hardwareSource: "esp32_cam",
              captureId: 0,
              fsmStatusCode: 4,
            });
            processingStatus = `Present (${sourceLabel} Recorded)`;
            onToast(`${sourceLabel}: ${matched.rollNumber} (${matched.name}) marked Present!`, "ok");
          } else {
            processingStatus = "Present (Already recorded today)";
            onToast(`${matched.rollNumber} (${matched.name}) is already marked Present today.`, "info");
          }
          approvalStatus = "Approved";
        }
      }
    }

    const newScan: BarcodeScanRecord = {
      id: scanId,
      scanId,
      studentId,
      rollNumber,
      studentName,
      imagePath: imagePathOverride || `local/${scanDate}/${scanId}.jpg`,
      signedImageUrl: capturedDataUrl,
      scanDate,
      scanTime,
      scanTimestamp,
      barcodeFormat: "Code 128",
      decodingStatus,
      deviceId,
      processingStatus,
      approvalStatus,
    };

    barcodeScanService.saveLocalScan(newScan);
    setSelectedDay(scanDate);
    setScans((prev) => [newScan, ...prev]);
    return newScan;
  };

  const handleEsp32Capture = async (payload: Esp32CapturePayload): Promise<BarcodeScanRecord | null> => {
    return processCapturedBarcode({
      decodedRoll: payload.decodedRoll,
      capturedDataUrl: payload.capturedDataUrl,
      deviceId: payload.deviceId,
      scanPrefix: "ESP32",
      sourceLabel: "ESP32-CAM",
    });
  };

  const captureFromLaptopCamera = async (manual = true) => {
    if (!manual && isLaptopScanningRef.current) return;
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      if (manual) onToast("Camera frame is not ready yet.", "warn");
      return;
    }

    isLaptopScanningRef.current = true;
    try {
      if (!laptopCanvasRef.current) {
        laptopCanvasRef.current = document.createElement("canvas");
      }
      const canvas = laptopCanvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const decoded = await decodeBarcodeFromCanvas(canvas);

      if (!decoded) {
        if (manual) onToast("No Code 128 barcode detected in camera frame. Hold steady and try again.", "warn");
        return;
      }

      // Cooldown for auto-scan so the same card doesn't spam captures every 450ms
      const nowMs = Date.now();
      if (!manual && lastAutoRollRef.current?.roll === decoded && nowMs - lastAutoRollRef.current.ts < 4000) {
        return;
      }
      lastAutoRollRef.current = { roll: decoded, ts: nowMs };

      const capturedDataUrl = canvas.toDataURL("image/jpeg", 0.85);
      await processCapturedBarcode({
        decodedRoll: decoded,
        capturedDataUrl,
        deviceId: "LAPTOP-CAMERA",
        scanPrefix: "LAPTOP",
        sourceLabel: "Laptop Camera",
      });
    } finally {
      isLaptopScanningRef.current = false;
    }
  };

  // Upload Barcode Image from File Explorer
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadingFile(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Failed to read selected image file."));
        reader.readAsDataURL(file);
      });

      const decoded = await decodeBarcodeFromImageUrl(dataUrl);
      const scanDate = attendanceService.getTodayString();
      await processCapturedBarcode({
        decodedRoll: decoded,
        capturedDataUrl: dataUrl,
        deviceId: "FILE-UPLOAD",
        scanPrefix: "UPLOAD",
        sourceLabel: "Uploaded Image",
        imagePathOverride: `local/${scanDate}/${file.name}`,
      });
    } catch (err: any) {
      onToast(err?.message || "Failed to scan uploaded image.", "bad");
    } finally {
      setUploadingFile(false);
    }
  };

  // Continuous auto-scan loop while laptop camera is open
  useEffect(() => {
    if (!isLaptopCamOpen) return;
    const interval = setInterval(() => {
      captureFromLaptopCamera(false);
    }, 450);
    return () => clearInterval(interval);
  }, [isLaptopCamOpen, students]);

  // Day-by-Day grouping
  const dayCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of scans) {
      counts[s.scanDate] = (counts[s.scanDate] || 0) + 1;
    }
    if (!counts[todayStr]) counts[todayStr] = 0;
    return counts;
  }, [scans, todayStr]);

  const availableDays = useMemo(
    () => Object.keys(dayCounts).sort((a, b) => b.localeCompare(a)),
    [dayCounts]
  );

  const dayScans = useMemo(
    () => scans.filter((s) => s.scanDate === selectedDay),
    [scans, selectedDay]
  );

  const latest = dayScans[0] || null;
  const currentScannerStatus: BarcodeDecodingStatus = latest
    ? latest.decodingStatus
    : "Waiting for camera";

  const heartbeatEval = evaluateDeviceHeartbeat(camera?.lastHeartbeat, heartbeatNowMs);
  const displayCameraBadge = isLaptopCamOpen
    ? { label: "Laptop Camera Active", cls: "ok" }
    : esp32Health?.cameraOnline
    ? { label: "Connected", cls: "ok" }
    : esp32Health?.error
    ? { label: "Disconnected", cls: "bad" }
    : cameraError
    ? { label: "Database Error", cls: "bad" }
    : { label: "Not Checked", cls: "muted" };

  return (
    <>
      <div className="grid g3" style={{ marginBottom: "16px" }}>
        <section className="card">
          <div className="row spread" style={{ marginBottom: "8px" }}>
            <span className="label">Camera Status</span>
            <span className={`badge ${displayCameraBadge.cls}`}>
              <Camera size={13} />
              {displayCameraBadge.label}
            </span>
          </div>
          <div className="small">
            <b>Device ID:</b>{" "}
            {isLaptopCamOpen
              ? "LAPTOP-CAMERA"
              : esp32Health?.deviceId || camera?.deviceId || "ESP32CAM-GATE-01"}
            {esp32Health?.cameraOnline && esp32Health.ipAddress
              ? ` (${esp32Health.ipAddress})`
              : camera?.lastIp
              ? ` (${camera.lastIp})`
              : ""}
          </div>
          <div className="muted tiny" style={{ marginTop: "4px" }}>
            {cameraError ? (
              <span style={{ color: "var(--bad, #dc2626)" }}>{cameraError}</span>
            ) : isLaptopCamOpen ? (
              "Live browser Code 128 scanning active"
            ) : esp32Health?.cameraOnline ? (
              `Live /health verified${esp32Health.latencyMs !== undefined ? ` (${esp32Health.latencyMs}ms)` : ""}`
            ) : esp32Health?.error ? (
              <span style={{ color: "var(--bad, #dc2626)" }}>{esp32Health.error}</span>
            ) : heartbeatEval.lastHeartbeatIst ? (
              `Last DB heartbeat: ${heartbeatEval.lastHeartbeatIst} (${heartbeatEval.ageSeconds}s ago) · Run Check Health for live status`
            ) : (
              "Select ESP32-CAM Live Scanner and click Check Health to verify live connection"
            )}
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
            <b>Decoder:</b> Code 128 (Web + Server)
          </div>
          <div className="muted tiny" style={{ marginTop: "4px" }}>
            {latest
              ? `Selected day (${selectedDay}): ${latest.processingStatus}`
              : `No scans recorded for ${selectedDay}.`}
          </div>
        </section>

        <section className="card">
          <div className="row spread" style={{ marginBottom: "8px" }}>
            <span className="label">Day-by-Day Storage</span>
            <span className="badge ok">
              <ShieldCheck size={13} />
              Private Bucket
            </span>
          </div>
          <div className="small">
            <b>Bucket:</b> <code>attendance-barcode-images</code>
          </div>
          <div className="muted tiny" style={{ marginTop: "4px" }}>
            Window: <b>{openTimeHms.slice(0, 5)}–{closeTimeHms.slice(0, 5)} IST</b> ·{" "}
            <Link to="/settings">Change in Settings</Link>
          </div>
        </section>
      </div>

      {/* 3-Source Barcode Scanner Panel: Laptop Camera | Image Upload | ESP32-CAM Live Scanner */}
      <section className="card" style={{ marginBottom: "16px" }}>
        <div className="card-h" style={{ flexWrap: "wrap", gap: "10px" }}>
          <h2>Barcode Scanner Sources</h2>
          <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className={`btn btn-sm ${cameraSource === "laptop" ? "btn-primary" : ""}`}
              onClick={() => setCameraSource("laptop")}
            >
              <Video size={14} /> Laptop Camera
            </button>
            <button
              type="button"
              className={`btn btn-sm ${cameraSource === "upload" ? "btn-primary" : ""}`}
              onClick={() => setCameraSource("upload")}
            >
              <Upload size={14} /> Image Upload
            </button>
            <button
              type="button"
              className={`btn btn-sm ${cameraSource === "esp32" ? "btn-primary" : ""}`}
              onClick={() => setCameraSource("esp32")}
            >
              <Camera size={14} /> ESP32-CAM Live Scanner
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          onChange={handleFileUpload}
        />

        {cameraSource === "laptop" && (
          <div className="stack">
            <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
              {!isLaptopCamOpen ? (
                <button className="btn btn-primary btn-sm" onClick={startLaptopCamera}>
                  <Video size={15} /> Start Laptop Camera
                </button>
              ) : (
                <>
                  <button className="btn btn-primary btn-sm" onClick={() => captureFromLaptopCamera(true)}>
                    <ScanBarcode size={15} /> Capture &amp; Scan
                  </button>
                  <button className="btn btn-danger btn-sm" onClick={stopLaptopCamera}>
                    <VideoOff size={15} /> Stop Camera
                  </button>
                </>
              )}
            </div>

            {camError && <div className="notice">{camError}</div>}

            {isLaptopCamOpen ? (
              <div className="grid g2">
                <div>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    style={{
                      width: "100%",
                      maxWidth: "420px",
                      borderRadius: "10px",
                      border: "1px solid var(--line)",
                      background: "#000",
                      display: "block",
                    }}
                  />
                </div>
                <div className="stack">
                  <div className="small">
                    <b>Auto-Scan Active:</b> Hold a student&apos;s Code 128 ID barcode in front of your laptop camera.
                  </div>
                  <div className="muted small">
                    When decoded, the image is saved under today&apos;s date (<b>{todayStr}</b>) and the student is automatically marked <b>Present</b>.
                  </div>
                </div>
              </div>
            ) : (
              <div className="muted small">
                Click <b>Start Laptop Camera</b> to scan Code 128 student barcodes directly using your laptop webcam and save captures to today&apos;s date ({todayStr}).
              </div>
            )}
          </div>
        )}

        {cameraSource === "upload" && (
          <div className="stack">
            <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
              <button
                className="btn btn-primary btn-sm"
                disabled={uploadingFile}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={15} /> {uploadingFile ? "Scanning Image..." : "Upload Image from File Explorer"}
              </button>
            </div>
            <div className="muted small">
              Select a barcode image file (PNG, JPG, BMP) from your computer. AttendEdge will decode the Code 128 roll number, check the attendance window (<b>{openTimeHms.slice(0, 5)}–{closeTimeHms.slice(0, 5)} IST</b>), and record attendance.
            </div>
          </div>
        )}

        {cameraSource === "esp32" && (
          <Esp32CamScanner
            onBarcodeCaptured={handleEsp32Capture}
            onHealthUpdate={setEsp32Health}
            onToast={onToast}
          />
        )}
      </section>

      {/* Day Selector */}
      <section className="card" style={{ marginBottom: "16px" }}>
        <div className="card-h">
          <h2><Calendar size={17} style={{ verticalAlign: "text-bottom", marginRight: "6px" }} />Browse Scans by Day</h2>
          <input
            type="date"
            className="input"
            style={{ width: "auto", minHeight: "34px", padding: "4px 10px" }}
            value={selectedDay}
            onChange={(e) => setSelectedDay(e.target.value)}
            aria-label="Select scan date"
          />
        </div>
        <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
          {availableDays.map((day) => (
            <button
              key={day}
              type="button"
              className={`btn btn-sm ${selectedDay === day ? "btn-primary" : ""}`}
              onClick={() => setSelectedDay(day)}
            >
              {day} ({dayCounts[day]})
            </button>
          ))}
        </div>
      </section>

      <section className="card" style={{ marginBottom: "16px" }}>
        <div className="card-h">
          <h2>Latest Captured Barcode Scan ({selectedDay})</h2>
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

              <dt>Source Device</dt>
              <dd>{latest.deviceId}</dd>
            </dl>
          </div>
        ) : (
          <div className="empty">
            <b>No barcode scans recorded for {selectedDay}</b>
            Click another day above or scan using your laptop camera / ESP32-CAM.
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-h">
          <h2>Barcode Scan History — {selectedDay}</h2>
          <span className="label">{dayScans.length} scans</span>
        </div>

        {dayScans.length > 0 ? (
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
                {dayScans.map((scan) => (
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
            <b>No scan history for {selectedDay}</b>
            Scans captured on this date will appear here when selected.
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
