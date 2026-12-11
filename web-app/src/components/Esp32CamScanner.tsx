import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Wifi,
  WifiOff,
  Video,
  VideoOff,
  RefreshCw,
  Settings2,
  ScanBarcode,
  AlertTriangle,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import {
  Esp32CamConfig,
  Esp32HealthStatus,
  esp32CamService,
  resolveEsp32Endpoints,
} from "../services/esp32CamService";
import { decodeBarcodeFromCanvas } from "../utils/webBarcodeDecoder";
import { BarcodeScanRecord } from "../types";

export interface Esp32CapturePayload {
  decodedRoll: string;
  capturedDataUrl: string;
  deviceId: string;
}

interface Esp32CamScannerProps {
  onBarcodeCaptured: (payload: Esp32CapturePayload) => Promise<BarcodeScanRecord | null>;
  onHealthUpdate?: (health: Esp32HealthStatus) => void;
  onToast: (msg: string, type: "ok" | "warn" | "bad" | "info") => void;
}

type ConnectionState = "Disconnected" | "Connecting" | "Connected" | "Reconnecting" | "HTTPS Blocked";
type ScanningState =
  | "Idle"
  | "Monitoring Stream"
  | "Barcode Detected"
  | "Processing Student"
  | "Cooldown"
  | "Paused";

export const Esp32CamScanner: React.FC<Esp32CamScannerProps> = ({
  onBarcodeCaptured,
  onHealthUpdate,
  onToast,
}) => {
  const [config, setConfig] = useState<Esp32CamConfig>(() => esp32CamService.loadConfig());
  const [showConfig, setShowConfig] = useState<boolean>(false);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [connState, setConnState] = useState<ConnectionState>("Disconnected");
  const [scanState, setScanState] = useState<ScanningState>("Idle");
  const [streamNonce, setStreamNonce] = useState<number>(0);
  const [health, setHealth] = useState<Esp32HealthStatus | null>(null);
  const [streamError, setStreamError] = useState<string>("");
  const [lastResult, setLastResult] = useState<{
    roll: string;
    studentName?: string | null;
    status: string;
    imageUrl: string;
    ok: boolean;
    at: string;
  } | null>(null);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const isProcessingRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cooldownMapRef = useRef<Map<string, number>>(new Map());
  const corsFallbackRef = useRef<boolean>(false);

  const endpoints = resolveEsp32Endpoints(config);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    };
  }, []);

  const runHealthCheck = useCallback(
    async (cfg: Esp32CamConfig) => {
      const status = await esp32CamService.checkHealth(cfg);
      if (!isMountedRef.current) return status;
      setHealth(status);
      onHealthUpdate?.(status);
      return status;
    },
    [onHealthUpdate]
  );

  // Initial health check on mount
  useEffect(() => {
    runHealthCheck(config);
  }, []);

  const clearReconnectTimer = () => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  };

  const startCamera = useCallback(async () => {
    clearReconnectTimer();
    setStreamError("");
    corsFallbackRef.current = false;

    const currentEndpoints = resolveEsp32Endpoints(config);
    if (currentEndpoints.mixedContentRisk) {
      setConnState("HTTPS Blocked");
      setScanState("Idle");
      const msg =
        "HTTPS Mixed Content blocked: Vercel runs over HTTPS, so local HTTP ESP32-CAM streams require an HTTPS Tunnel/Proxy URL or local HTTP dev mode.";
      setStreamError(msg);
      onToast(msg, "warn");
      return;
    }

    setConnState("Connecting");
    setIsStreaming(true);
    setScanState("Monitoring Stream");
    setStreamNonce(Date.now());
    await runHealthCheck(config);
  }, [config, onToast, runHealthCheck]);

  const stopCamera = useCallback(() => {
    clearReconnectTimer();
    setIsStreaming(false);
    setConnState("Disconnected");
    setScanState("Idle");
    isProcessingRef.current = false;
    if (imgRef.current) {
      imgRef.current.src = "";
    }
  }, []);

  const scheduleReconnect = useCallback(() => {
    if (!config.autoReconnect || !isStreaming || !isMountedRef.current) return;
    clearReconnectTimer();
    setConnState("Reconnecting");
    setScanState("Paused");
    reconnectTimerRef.current = setTimeout(() => {
      if (!isMountedRef.current || !isStreaming) return;
      setStreamNonce(Date.now());
      runHealthCheck(config);
    }, config.reconnectDelayMs);
  }, [config, isStreaming, runHealthCheck]);

  // Automatic frame processing loop
  useEffect(() => {
    if (!isStreaming) return;

    const processNextFrame = async () => {
      if (!isMountedRef.current || !isStreaming || isProcessingRef.current) return;

      const img = imgRef.current;
      if (!img) return;

      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      let frameReady = false;

      if (!corsFallbackRef.current && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
        try {
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          // Probe pixel access to detect CORS canvas taint early
          ctx.getImageData(0, 0, 1, 1);
          frameReady = true;
        } catch {
          // Canvas tainted by CORS on MJPEG stream -> switch to /capture CORS fetch fallback
          corsFallbackRef.current = true;
        }
      }

      if (!frameReady && corsFallbackRef.current) {
        try {
          const capImg = await esp32CamService.fetchCaptureImage(config, 3000);
          if (!isMountedRef.current || !isStreaming) return;
          canvas.width = capImg.naturalWidth || capImg.width;
          canvas.height = capImg.naturalHeight || capImg.height;
          ctx.drawImage(capImg, 0, 0, canvas.width, canvas.height);
          frameReady = true;
        } catch {
          return;
        }
      }

      if (!frameReady) return;

      const decoded = await decodeBarcodeFromCanvas(canvas);
      if (!decoded || !isMountedRef.current || !isStreaming) return;

      const normalizedRoll = decoded.trim().toUpperCase();
      const now = Date.now();
      const lastSeen = cooldownMapRef.current.get(normalizedRoll) || 0;
      if (now - lastSeen < config.cooldownMs) {
        setScanState("Cooldown");
        return;
      }

      // Lock processing while handling this detected barcode
      isProcessingRef.current = true;
      cooldownMapRef.current.set(normalizedRoll, now);
      setScanState("Barcode Detected");

      try {
        const capturedDataUrl = canvas.toDataURL("image/jpeg", 0.9);
        setScanState("Processing Student");

        const savedScan = await onBarcodeCaptured({
          decodedRoll: normalizedRoll,
          capturedDataUrl,
          deviceId: health?.deviceId || "ESP32CAM-LIVE-01",
        });

        if (isMountedRef.current) {
          setLastResult({
            roll: normalizedRoll,
            studentName: savedScan?.studentName,
            status: savedScan?.processingStatus || "Processed",
            imageUrl: capturedDataUrl,
            ok: savedScan?.approvalStatus === "Approved",
            at: savedScan?.scanTime || new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }),
          });
        }
      } finally {
        isProcessingRef.current = false;
        if (isMountedRef.current && isStreaming) {
          setScanState("Monitoring Stream");
        }
      }
    };

    const timer = setInterval(processNextFrame, config.scanIntervalMs);
    return () => clearInterval(timer);
  }, [isStreaming, config, health?.deviceId, onBarcodeCaptured]);

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const saved = esp32CamService.saveConfig(config);
    setConfig(saved);
    setShowConfig(false);
    onToast("ESP32-CAM configuration saved.", "ok");
    runHealthCheck(saved);
    if (isStreaming) {
      setStreamNonce(Date.now());
    }
  };

  const streamSrc = isStreaming
    ? `${endpoints.streamUrl}${endpoints.streamUrl.includes("?") ? "&" : "?"}t=${streamNonce}`
    : "";

  const connBadgeClass =
    connState === "Connected"
      ? "ok"
      : connState === "Connecting" || connState === "Reconnecting"
      ? "warn"
      : connState === "HTTPS Blocked"
      ? "bad"
      : "muted";

  const scanBadgeClass =
    scanState === "Monitoring Stream"
      ? "info"
      : scanState === "Barcode Detected" || scanState === "Processing Student"
      ? "ok"
      : scanState === "Cooldown" || scanState === "Paused"
      ? "warn"
      : "muted";

  return (
    <div className="stack">
      {/* Status & Controls Bar */}
      <div className="row spread" style={{ flexWrap: "wrap", gap: "10px" }}>
        <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
          <span className={`badge ${connBadgeClass}`}>
            {connState === "Connected" ? <Wifi size={13} /> : <WifiOff size={13} />}
            {connState}
          </span>
          <span className={`badge ${scanBadgeClass}`}>
            <ScanBarcode size={13} />
            {scanState}
          </span>
          <span className="muted tiny">
            IP: <b>{endpoints.displayIp}</b>
            {health?.latencyMs !== undefined ? ` · ${health.latencyMs}ms` : ""}
          </span>
        </div>

        <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowConfig((v) => !v)}
          >
            <Settings2 size={14} /> {showConfig ? "Hide Config" : "Camera Config"}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => runHealthCheck(config)}
          >
            <RefreshCw size={14} /> Check Health
          </button>

          {!isStreaming ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={startCamera}
            >
              <Video size={15} /> Start Camera
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={stopCamera}
            >
              <VideoOff size={15} /> Stop Camera
            </button>
          )}
        </div>
      </div>

      {/* Mixed Content / Connection Warning */}
      {(endpoints.mixedContentRisk || streamError) && (
        <div className="notice" style={{ display: "flex", alignItems: "flex-start", gap: "8px" }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: "2px" }} />
          <div className="small">
            {streamError ||
              "This page is served over HTTPS, so browsers block direct HTTP camera streams (http://...). Configure an HTTPS Tunnel/Proxy URL in Camera Config or test on local HTTP dev."}
          </div>
        </div>
      )}

      {/* Configurable Endpoints Panel */}
      {showConfig && (
        <form
          onSubmit={handleSaveConfig}
          style={{
            padding: "12px",
            borderRadius: "10px",
            border: "1px solid var(--line)",
            background: "var(--bg-soft, #f8fafc)",
          }}
        >
          <div className="grid g3" style={{ gap: "10px", marginBottom: "10px" }}>
            <div>
              <label className="label" htmlFor="esp32-base-url">ESP32-CAM IP / Base URL</label>
              <input
                id="esp32-base-url"
                className="input"
                type="text"
                value={config.baseUrl}
                onChange={(e) => setConfig({ ...config, baseUrl: e.target.value })}
                placeholder="http://192.168.1.100"
              />
            </div>

            <div>
              <label className="label" htmlFor="esp32-cooldown">Duplicate Cooldown (ms)</label>
              <input
                id="esp32-cooldown"
                className="input"
                type="number"
                min={1000}
                step={500}
                value={config.cooldownMs}
                onChange={(e) => setConfig({ ...config, cooldownMs: Number(e.target.value) || 5000 })}
              />
            </div>

            <div>
              <label className="label" htmlFor="esp32-proxy-url">HTTPS Proxy / Bridge URL</label>
              <input
                id="esp32-proxy-url"
                className="input"
                type="text"
                value={config.proxyBaseUrl}
                onChange={(e) => setConfig({ ...config, proxyBaseUrl: e.target.value })}
                placeholder="/api/esp32-proxy"
              />
            </div>
          </div>

          <div className="row spread" style={{ flexWrap: "wrap", gap: "10px" }}>
            <div className="row" style={{ gap: "16px", flexWrap: "wrap" }}>
              <label className="row small" style={{ gap: "6px", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={config.autoReconnect}
                  onChange={(e) => setConfig({ ...config, autoReconnect: e.target.checked })}
                />
                Auto-reconnect on disconnect
              </label>

              <label className="row small" style={{ gap: "6px", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={config.useProxy}
                  onChange={(e) => setConfig({ ...config, useProxy: e.target.checked })}
                />
                Route via HTTPS Proxy
              </label>
            </div>

            <button type="submit" className="btn btn-primary btn-sm">
              Save Camera Settings
            </button>
          </div>
        </form>
      )}

      {/* Live Stream & Latest Auto-Detection Result */}
      {isStreaming ? (
        <div className="grid g2">
          <div style={{ position: "relative" }}>
            <img
              ref={imgRef}
              src={streamSrc}
              crossOrigin="anonymous"
              alt="ESP32-CAM Live Stream"
              onLoad={() => {
                if (!isMountedRef.current) return;
                setConnState("Connected");
                setStreamError("");
                if (!isProcessingRef.current) setScanState("Monitoring Stream");
              }}
              onError={() => {
                if (!isMountedRef.current || !isStreaming) return;
                setStreamError(`Lost connection to ESP32-CAM stream (${endpoints.streamUrl}).`);
                scheduleReconnect();
              }}
              style={{
                width: "100%",
                maxWidth: "460px",
                minHeight: "220px",
                objectFit: "cover",
                borderRadius: "10px",
                border: "1px solid var(--line)",
                background: "#0f172a",
                display: "block",
              }}
            />
            {connState === "Reconnecting" && (
              <div
                className="badge warn"
                style={{ position: "absolute", top: "10px", left: "10px" }}
              >
                <Loader2 size={13} /> Reconnecting to ESP32-CAM...
              </div>
            )}
          </div>

          <div className="stack">
            <div className="small">
              <b>Automatic Code 128 Detection Active:</b> Point a student&apos;s barcode at the ESP32-CAM lens. Frames are scanned every <b>{config.scanIntervalMs}ms</b> with a <b>{(config.cooldownMs / 1000).toFixed(1)}s</b> per-student cooldown.
            </div>
            <div className="muted tiny">
              Stream: <code>{endpoints.streamUrl}</code> · Capture: <code>{endpoints.captureUrl}</code>
            </div>

            {lastResult ? (
              <div
                style={{
                  padding: "10px",
                  borderRadius: "10px",
                  border: "1px solid var(--line)",
                  background: "var(--bg-soft, #f8fafc)",
                }}
              >
                <div className="row spread" style={{ marginBottom: "8px" }}>
                  <span className={`badge ${lastResult.ok ? "ok" : "warn"}`}>
                    <CheckCircle2 size={13} /> Barcode Detected: {lastResult.roll}
                  </span>
                  <span className="muted tiny">{lastResult.at} IST</span>
                </div>
                <div className="row" style={{ gap: "10px", alignItems: "center" }}>
                  <img
                    src={lastResult.imageUrl}
                    alt={`Captured frame ${lastResult.roll}`}
                    style={{
                      width: "96px",
                      height: "72px",
                      objectFit: "cover",
                      borderRadius: "6px",
                      border: "1px solid var(--line)",
                    }}
                  />
                  <div className="small">
                    <div><b>{lastResult.studentName || "Unknown Student"}</b></div>
                    <div className="muted tiny">{lastResult.status}</div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="muted small">
                Waiting for a Code 128 student barcode to enter the ESP32-CAM view...
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="muted small">
          Click <b>Start Camera</b> to connect to your AI Thinker ESP32-CAM MJPEG stream (<code>{endpoints.streamUrl}</code>) and automatically detect student Code 128 barcodes.
        </div>
      )}
    </div>
  );
};
