import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

type ConnectionState =
  | "Disconnected"
  | "Connecting"
  | "Connected"
  | "Reconnecting"
  | "Stream Error"
  | "HTTPS Blocked";

const MAX_RECONNECT_ATTEMPTS = 5;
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
  const [ipDraft, setIpDraft] = useState<string>(() => esp32CamService.loadConfig().baseUrl);
  const [showConfig, setShowConfig] = useState<boolean>(false);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [checkingHealth, setCheckingHealth] = useState<boolean>(false);
  const [testingCapture, setTestingCapture] = useState<boolean>(false);
  const [connState, setConnState] = useState<ConnectionState>("Disconnected");
  const [scanState, setScanState] = useState<ScanningState>("Idle");
  const [streamNonce, setStreamNonce] = useState<number>(0);
  const [health, setHealth] = useState<Esp32HealthStatus | null>(null);
  const [streamError, setStreamError] = useState<string>("");
  const [capturePreview, setCapturePreview] = useState<{
    imageUrl: string;
    decoded: string | null;
    at: string;
  } | null>(null);
  const [lastResult, setLastResult] = useState<{
    roll: string;
    studentName?: string | null;
    status: string;
    imageUrl: string;
    ok: boolean;
    at: string;
  } | null>(null);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isProcessingRef = useRef<boolean>(false);
  const isFetchingFrameRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);
  const isStreamingRef = useRef<boolean>(false);
  const connStateRef = useRef<ConnectionState>("Disconnected");
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptsRef = useRef<number>(0);
  const scanIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cooldownMapRef = useRef<Map<string, number>>(new Map());
  const corsFallbackRef = useRef<boolean>(false);

  const configRef = useRef<Esp32CamConfig>(config);
  configRef.current = config;
  const deviceIdRef = useRef<string>(health?.deviceId || "ESP32CAM-LIVE-01");
  deviceIdRef.current = health?.deviceId || "ESP32CAM-LIVE-01";
  const onBarcodeCapturedRef = useRef(onBarcodeCaptured);
  onBarcodeCapturedRef.current = onBarcodeCaptured;
  const onHealthUpdateRef = useRef(onHealthUpdate);
  onHealthUpdateRef.current = onHealthUpdate;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  useEffect(() => {
    isStreamingRef.current = isStreaming;
  }, [isStreaming]);

  useEffect(() => {
    connStateRef.current = connState;
  }, [connState]);

  const endpoints = useMemo(
    () => resolveEsp32Endpoints(config),
    [config.baseUrl, config.proxyBaseUrl, config.gatewayToken, config.useProxy]
  );

  const safeDisplayUrl = (url: string) => url.replace(/([?&]token=)[^&]+/i, "$1***");

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (scanIntervalRef.current) clearInterval(scanIntervalRef.current);
    };
  }, []);

  const runHealthCheck = useCallback(
    async (cfg: Esp32CamConfig) => {
      const targetEndpoints = resolveEsp32Endpoints(cfg);
      if (targetEndpoints.mixedContentRisk) {
        const blockedStatus: Esp32HealthStatus = {
          cameraOnline: false,
          controllerOnline: false,
          hardwareConnected: false,
          ipAddress: targetEndpoints.displayIp,
          deviceId: "ESP32CAM-GATE-01",
          controllerBoard: "ESP32 DevKit USB Type-C",
          checkedAt: new Date().toISOString(),
          error:
            "HTTPS Mixed Content blocked: deployed HTTPS pages cannot directly call HTTP camera URLs (http://...). Use local HTTP dev for direct testing or an HTTPS proxy/tunnel.",
        };
        if (isMountedRef.current) {
          setHealth(blockedStatus);
          setConnState("HTTPS Blocked");
          setStreamError(blockedStatus.error || "");
          onHealthUpdateRef.current?.(blockedStatus);
        }
        return blockedStatus;
      }

      setCheckingHealth(true);
      try {
        const status = await esp32CamService.checkHealth(cfg);
        if (!isMountedRef.current) return status;
        setHealth(status);
        onHealthUpdateRef.current?.(status);
        // Only reflect /health in connState when the live stream is not active;
        // while streaming, connState must reflect actual stream status, not /health.
        if (!isStreamingRef.current) {
          if (status.cameraOnline) {
            setConnState("Connected");
            setStreamError("");
          } else {
            setConnState("Disconnected");
            setStreamError(status.error || `ESP32-CAM health check failed (${targetEndpoints.healthUrl}).`);
          }
        }
        return status;
      } finally {
        if (isMountedRef.current) {
          setCheckingHealth(false);
        }
      }
    },
    []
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

  const clearScanTimer = () => {
    if (scanIntervalRef.current) {
      clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
  };

  const startCamera = useCallback(async () => {
    clearReconnectTimer();
    clearScanTimer();
    setStreamError("");
    corsFallbackRef.current = false;
    reconnectAttemptsRef.current = 0;

    const currentConfig = configRef.current;
    const currentEndpoints = resolveEsp32Endpoints(currentConfig);
    if (currentEndpoints.mixedContentRisk) {
      setConnState("HTTPS Blocked");
      setScanState("Idle");
      const msg =
        "HTTPS Mixed Content blocked: Vercel runs over HTTPS, so local HTTP ESP32-CAM streams require an HTTPS Tunnel/Proxy URL or local HTTP dev mode.";
      setStreamError(msg);
      onToastRef.current(msg, "warn");
      return;
    }

    setConnState("Connecting");
    const status = await runHealthCheck(currentConfig);
    if (!isMountedRef.current) return;
    if (!status.cameraOnline) {
      isStreamingRef.current = false;
      setIsStreaming(false);
      setConnState("Disconnected");
      setScanState("Idle");
      onToastRef.current(status.error || "ESP32-CAM /health check failed. Camera not started.", "bad");
      return;
    }

    isStreamingRef.current = true;
    setIsStreaming(true);
    setConnState("Connecting");
    setScanState("Monitoring Stream");
    setStreamNonce((n) => n + 1);
  }, [runHealthCheck]);

  const stopCamera = useCallback(() => {
    clearReconnectTimer();
    clearScanTimer();
    isStreamingRef.current = false;
    reconnectAttemptsRef.current = 0;
    isProcessingRef.current = false;
    isFetchingFrameRef.current = false;
    setIsStreaming(false);
    setScanState("Idle");
    setStreamError("");
    setConnState((prev) => (prev === "HTTPS Blocked" ? prev : health?.cameraOnline ? "Connected" : "Disconnected"));
  }, [health?.cameraOnline]);

  const testCapture = useCallback(async () => {
    const currentEndpoints = resolveEsp32Endpoints(config);
    if (currentEndpoints.mixedContentRisk) {
      const msg = "HTTPS Mixed Content blocked: cannot fetch HTTP /capture from an HTTPS page.";
      setStreamError(msg);
      onToast(msg, "warn");
      return;
    }

    setTestingCapture(true);
    try {
      const capImg = await esp32CamService.fetchCaptureImage(config, 4500);
      const canvas = document.createElement("canvas");
      canvas.width = capImg.naturalWidth || capImg.width;
      canvas.height = capImg.naturalHeight || capImg.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Unable to initialize 2D canvas for capture.");
      ctx.drawImage(capImg, 0, 0, canvas.width, canvas.height);
      const decoded = await decodeBarcodeFromCanvas(canvas);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
      setCapturePreview({
        imageUrl: dataUrl,
        decoded,
        at: new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }),
      });
      setStreamError("");
      onToast(
        decoded
          ? `Capture OK — Decoded Code 128: ${decoded}`
          : "Capture OK — Image received (no Code 128 barcode detected).",
        decoded ? "ok" : "info"
      );
    } catch (err: any) {
      const msg = err?.message || `Failed to fetch ${currentEndpoints.captureUrl}`;
      setStreamError(msg);
      onToast(msg, "bad");
    } finally {
      setTestingCapture(false);
    }
  }, [config, onToast]);

  const scheduleReconnect = useCallback(() => {
    const currentConfig = configRef.current;
    if (!currentConfig.autoReconnect || !isStreamingRef.current || !isMountedRef.current) return;
    if (reconnectTimerRef.current) return;

    reconnectAttemptsRef.current += 1;
    if (reconnectAttemptsRef.current > MAX_RECONNECT_ATTEMPTS) {
      const currentEndpoints = resolveEsp32Endpoints(currentConfig);
      setConnState("Stream Error");
      setScanState("Paused");
      setStreamError(
        `Live stream failed after ${MAX_RECONNECT_ATTEMPTS} reconnect attempts (${currentEndpoints.streamUrl}). Check ESP32-CAM power/Wi-Fi and click Start Camera to retry.`
      );
      return;
    }

    const delayMs = Math.min(
      currentConfig.reconnectDelayMs * Math.pow(2, reconnectAttemptsRef.current - 1),
      15000
    );
    setConnState("Reconnecting");
    setScanState("Paused");
    reconnectTimerRef.current = setTimeout(() => {
      reconnectTimerRef.current = null;
      if (!isMountedRef.current || !isStreamingRef.current) return;
      setStreamNonce((n) => n + 1);
    }, delayMs);
  }, []);

  // Automatic frame processing loop
  useEffect(() => {
    if (!isStreaming) return;

    const processNextFrame = async () => {
      if (
        !isMountedRef.current ||
        !isStreamingRef.current ||
        isProcessingRef.current ||
        isFetchingFrameRef.current
      ) {
        return;
      }

      const img = imgRef.current;
      if (!img) return;
      if (connStateRef.current !== "Connected" && img.naturalWidth === 0) return;

      const currentConfig = configRef.current;
      if (!scanCanvasRef.current) {
        scanCanvasRef.current = document.createElement("canvas");
      }
      const canvas = scanCanvasRef.current;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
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
        isFetchingFrameRef.current = true;
        try {
          const capImg = await esp32CamService.fetchCaptureImage(currentConfig, 3000);
          if (!isMountedRef.current || !isStreamingRef.current) return;
          canvas.width = capImg.naturalWidth || capImg.width;
          canvas.height = capImg.naturalHeight || capImg.height;
          ctx.drawImage(capImg, 0, 0, canvas.width, canvas.height);
          frameReady = true;
        } catch {
          return;
        } finally {
          isFetchingFrameRef.current = false;
        }
      }

      if (!frameReady) return;

      const decoded = await decodeBarcodeFromCanvas(canvas);
      if (!decoded || !isMountedRef.current || !isStreamingRef.current) return;

      const normalizedRoll = decoded.trim().toUpperCase();
      const now = Date.now();
      const lastSeen = cooldownMapRef.current.get(normalizedRoll) || 0;
      if (now - lastSeen < currentConfig.cooldownMs) {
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

        const savedScan = await onBarcodeCapturedRef.current({
          decodedRoll: normalizedRoll,
          capturedDataUrl,
          deviceId: deviceIdRef.current,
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
        if (isMountedRef.current && isStreamingRef.current) {
          setScanState("Monitoring Stream");
        }
      }
    };

    clearScanTimer();
    scanIntervalRef.current = setInterval(processNextFrame, config.scanIntervalMs);
    return () => clearScanTimer();
  }, [isStreaming, config.scanIntervalMs]);

  const applyIpChange = (e?: React.FormEvent) => {
    e?.preventDefault();
    const saved = esp32CamService.saveConfig({ ...config, baseUrl: ipDraft });
    setConfig(saved);
    setIpDraft(saved.baseUrl);
    onToast(`ESP32-CAM IP updated to ${saved.baseUrl}`, "ok");
    runHealthCheck(saved);
    if (isStreaming) {
      reconnectAttemptsRef.current = 0;
      clearReconnectTimer();
      setConnState("Connecting");
      setStreamNonce((n) => n + 1);
    }
  };

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const saved = esp32CamService.saveConfig({ ...config, baseUrl: ipDraft });
    setConfig(saved);
    setIpDraft(saved.baseUrl);
    setShowConfig(false);
    onToast("ESP32-CAM configuration saved.", "ok");
    runHealthCheck(saved);
    if (isStreaming) {
      reconnectAttemptsRef.current = 0;
      clearReconnectTimer();
      setConnState("Connecting");
      setStreamNonce((n) => n + 1);
    }
  };

  const connBadgeClass =
    connState === "Connected"
      ? "ok"
      : connState === "Connecting" || connState === "Reconnecting"
      ? "warn"
      : connState === "HTTPS Blocked" || connState === "Stream Error"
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
            disabled={checkingHealth}
            onClick={() => runHealthCheck(config)}
          >
            <RefreshCw size={14} /> {checkingHealth ? "Checking..." : "Check Health"}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            disabled={testingCapture}
            onClick={testCapture}
          >
            <ScanBarcode size={14} /> {testingCapture ? "Capturing..." : "Test Capture"}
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

      {/* Always-accessible Quick IP Bar */}
      <form
        onSubmit={applyIpChange}
        className="row"
        style={{
          gap: "8px",
          flexWrap: "wrap",
          alignItems: "center",
          padding: "10px 12px",
          borderRadius: "10px",
          border: "1px solid var(--line)",
          background: "var(--bg-soft, #f8fafc)",
        }}
      >
        <label className="label" htmlFor="esp32-quick-ip" style={{ margin: 0 }}>
          Camera IP / URL
        </label>
        <input
          id="esp32-quick-ip"
          className="input"
          type="text"
          value={ipDraft}
          onChange={(e) => setIpDraft(e.target.value)}
          placeholder="http://10.54.82.254"
          style={{ flex: "1 1 200px", maxWidth: "320px", minWidth: "160px" }}
        />
        <button type="submit" className="btn btn-primary btn-sm">
          Change IP
        </button>
      </form>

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
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "10px", marginBottom: "10px" }}>
            <div>
              <label className="label" htmlFor="esp32-base-url">ESP32-CAM IP / Base URL</label>
              <input
                id="esp32-base-url"
                className="input"
                type="text"
                value={ipDraft}
                onChange={(e) => setIpDraft(e.target.value)}
                placeholder="http://10.54.82.254"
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
              <label className="label" htmlFor="esp32-proxy-url">HTTPS Gateway / Proxy URL</label>
              <input
                id="esp32-proxy-url"
                className="input"
                type="text"
                value={config.proxyBaseUrl}
                onChange={(e) => setConfig({ ...config, proxyBaseUrl: e.target.value })}
                placeholder="/api/esp32-proxy or https://....trycloudflare.com"
              />
            </div>

            <div>
              <label className="label" htmlFor="esp32-gateway-token">Gateway Token (Prototype)</label>
              <input
                id="esp32-gateway-token"
                className="input"
                type="password"
                value={config.gatewayToken || ""}
                onChange={(e) => setConfig({ ...config, gatewayToken: e.target.value })}
                placeholder="Optional gateway token"
              />
            </div>
          </div>

          <div className="row" style={{ flexWrap: "wrap", gap: "12px", justifyContent: "space-between" }}>
            <button type="submit" className="btn btn-primary btn-sm">
              Save Camera Settings
            </button>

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
          </div>
        </form>
      )}

      {/* Live Stream & Latest Auto-Detection Result */}
      {isStreaming ? (
        <div className="grid g2">
          <div style={{ position: "relative" }}>
            <img
              key={streamNonce}
              ref={imgRef}
              src={endpoints.streamUrl}
              alt="ESP32-CAM Live Stream"
              onLoad={() => {
                if (!isMountedRef.current || !isStreamingRef.current) return;
                clearReconnectTimer();
                reconnectAttemptsRef.current = 0;
                setConnState("Connected");
                setStreamError("");
                if (!isProcessingRef.current) setScanState("Monitoring Stream");
              }}
              onError={() => {
                if (!isMountedRef.current || !isStreamingRef.current) return;
                setStreamError(
                  `Stream error on ${endpoints.streamUrl}. Ensure ESP32-CAM port 81 /stream is reachable on your network and not blocked by firewall or Mixed Content.`
                );
                if (configRef.current.autoReconnect) {
                  scheduleReconnect();
                } else {
                  setConnState("Stream Error");
                  setScanState("Paused");
                }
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
              Stream: <code>{safeDisplayUrl(endpoints.streamUrl)}</code> · Capture: <code>{safeDisplayUrl(endpoints.captureUrl)}</code>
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
          Click <b>Start Camera</b> to connect to your AI Thinker ESP32-CAM MJPEG stream (<code>{safeDisplayUrl(endpoints.streamUrl)}</code>) and automatically detect student Code 128 barcodes.
        </div>
      )}

      {/* Live /health & /capture Diagnostics */}
      {health && (
        <div
          style={{
            padding: "10px 12px",
            borderRadius: "10px",
            border: "1px solid var(--line)",
            background: "var(--bg-soft, #f8fafc)",
          }}
        >
          <div className="row spread" style={{ marginBottom: "6px" }}>
            <span className="label">ESP32-CAM /health Response ({endpoints.healthUrl})</span>
            <span className="muted tiny">
              Checked {new Date(health.checkedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })} IST
              {health.latencyMs !== undefined ? ` · ${health.latencyMs}ms` : ""}
            </span>
          </div>
          {health.rawResponse ? (
            <pre
              className="tiny"
              style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" }}
            >
              {JSON.stringify(health.rawResponse)}
            </pre>
          ) : (
            <div className="tiny" style={{ color: "var(--bad, #dc2626)" }}>
              {health.error || "No response from /health"}
            </div>
          )}
        </div>
      )}

      {capturePreview && (
        <div
          style={{
            padding: "10px 12px",
            borderRadius: "10px",
            border: "1px solid var(--line)",
            background: "var(--bg-soft, #f8fafc)",
          }}
        >
          <div className="row spread" style={{ marginBottom: "6px" }}>
            <span className="label">Capture Test ({endpoints.captureUrl})</span>
            <span className="muted tiny">{capturePreview.at} IST</span>
          </div>
          <div className="row" style={{ gap: "10px", alignItems: "center" }}>
            <img
              src={capturePreview.imageUrl}
              alt="ESP32-CAM /capture test"
              style={{
                width: "120px",
                height: "90px",
                objectFit: "cover",
                borderRadius: "6px",
                border: "1px solid var(--line)",
              }}
            />
            <div className="small">
              <b>Code 128 Decode:</b>{" "}
              {capturePreview.decoded ? capturePreview.decoded : "No barcode detected in captured frame"}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
