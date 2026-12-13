// Modular ESP32-CAM & ESP32 DevKit USB Type-C Integration Service
// Supports local Wi-Fi HTTP endpoints (/stream, /capture, /health) and
// production HTTPS proxy/tunnel routing for Vercel deployments.

export interface Esp32CamConfig {
  baseUrl: string; // e.g. http://192.168.1.100 or https://cam-tunnel.example.com
  proxyBaseUrl: string; // e.g. /api/esp32-proxy or https://<tunnel>.trycloudflare.com
  gatewayToken?: string; // Optional bearer/query token for HTTPS camera gateway
  useProxy: boolean;
  cooldownMs: number;
  scanIntervalMs: number;
  autoReconnect: boolean;
  reconnectDelayMs: number;
}

export interface Esp32HealthStatus {
  cameraOnline: boolean;
  controllerOnline: boolean;
  hardwareConnected: boolean;
  ipAddress: string;
  deviceId: string;
  controllerBoard: string;
  firmwareVersion?: string;
  rssi?: number;
  latencyMs?: number;
  checkedAt: string;
  rawResponse?: unknown;
  error?: string;
}

const CONFIG_STORAGE_KEY = "attendedge_esp32_cam_config_v1";

function getEnvString(key: string, fallback: string): string {
  try {
    const env = (import.meta as any)?.env;
    return (env && typeof env[key] === "string" && env[key].trim()) || fallback;
  } catch {
    return fallback;
  }
}

export const DEFAULT_ESP32_CONFIG: Esp32CamConfig = {
  baseUrl: getEnvString("VITE_ESP32_CAM_URL", "http://192.168.1.100"),
  proxyBaseUrl: getEnvString("VITE_ESP32_CAM_PROXY_URL", "/api/esp32-proxy"),
  gatewayToken: getEnvString("VITE_ESP32_GATEWAY_TOKEN", ""),
  useProxy: getEnvString("VITE_ESP32_CAM_USE_PROXY", "false").toLowerCase() === "true",
  cooldownMs: 5000,
  scanIntervalMs: 450,
  autoReconnect: true,
  reconnectDelayMs: 3000,
};

export function normalizeBaseUrl(raw: string): string {
  let trimmed = String(raw || "").trim().replace(/\/+$/, "");
  if (!trimmed) return DEFAULT_ESP32_CONFIG.baseUrl;
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `http://${trimmed}`;
  }
  return trimmed;
}

export function extractHostLabel(rawUrl: string): string {
  try {
    const u = new URL(normalizeBaseUrl(rawUrl));
    return u.host || rawUrl;
  } catch {
    return rawUrl;
  }
}

export function isMixedContentBlocked(targetUrl: string): boolean {
  if (typeof window === "undefined") return false;
  return window.location.protocol === "https:" && /^http:\/\//i.test(targetUrl);
}

export interface ResolvedEsp32Endpoints {
  streamUrl: string;
  captureUrl: string;
  healthUrl: string;
  displayIp: string;
  mixedContentRisk: boolean;
}

export function resolveEsp32Endpoints(config: Esp32CamConfig): ResolvedEsp32Endpoints {
  const cleanBase = normalizeBaseUrl(config.baseUrl);
  const displayIp = extractHostLabel(cleanBase);

  if (config.useProxy) {
    const proxyBase = (config.proxyBaseUrl || "/api/esp32-proxy").trim().replace(/\/+$/, "");
    const isExternalGateway = /^https?:\/\//i.test(proxyBase);
    if (isExternalGateway) {
      const token = (config.gatewayToken || "").trim();
      const streamTokenQuery = token ? `?token=${encodeURIComponent(token)}` : "";
      return {
        streamUrl: `${proxyBase}/stream${streamTokenQuery}`,
        captureUrl: `${proxyBase}/capture`,
        healthUrl: `${proxyBase}/health`,
        displayIp: `${displayIp} (via HTTPS Gateway)`,
        mixedContentRisk: isMixedContentBlocked(proxyBase),
      };
    }

    const sep = proxyBase.includes("?") ? "&" : "?";
    return {
      streamUrl: `${proxyBase}${sep}endpoint=stream`,
      captureUrl: `${proxyBase}${sep}endpoint=capture`,
      healthUrl: `${proxyBase}${sep}endpoint=health`,
      displayIp: `${displayIp} (via HTTPS Proxy)`,
      mixedContentRisk: false,
    };
  }

  let apiBase = cleanBase;
  let streamBase = `${cleanBase}:81`;
  try {
    const parsed = new URL(cleanBase);
    const protocol = parsed.protocol || "http:";
    const host = parsed.hostname;
    const apiPort = parsed.port && parsed.port !== "81" ? `:${parsed.port}` : "";
    apiBase = `${protocol}//${host}${apiPort}`;
    streamBase = `${protocol}//${host}:81`;
  } catch {
    // Fallback to string construction if URL parsing fails
  }

  return {
    streamUrl: `${streamBase}/stream`,
    captureUrl: `${apiBase}/capture`,
    healthUrl: `${apiBase}/health`,
    displayIp,
    mixedContentRisk: isMixedContentBlocked(apiBase),
  };
}

export const esp32CamService = {
  loadConfig(): Esp32CamConfig {
    try {
      const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
      if (!raw) return { ...DEFAULT_ESP32_CONFIG };
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_ESP32_CONFIG,
        ...parsed,
        baseUrl: normalizeBaseUrl(parsed.baseUrl || DEFAULT_ESP32_CONFIG.baseUrl),
        cooldownMs: Math.max(1000, Number(parsed.cooldownMs) || DEFAULT_ESP32_CONFIG.cooldownMs),
        scanIntervalMs: Math.max(200, Number(parsed.scanIntervalMs) || DEFAULT_ESP32_CONFIG.scanIntervalMs),
        reconnectDelayMs: Math.max(1000, Number(parsed.reconnectDelayMs) || DEFAULT_ESP32_CONFIG.reconnectDelayMs),
      };
    } catch {
      return { ...DEFAULT_ESP32_CONFIG };
    }
  },

  saveConfig(config: Esp32CamConfig): Esp32CamConfig {
    const sanitized: Esp32CamConfig = {
      ...config,
      baseUrl: normalizeBaseUrl(config.baseUrl),
      cooldownMs: Math.max(1000, Number(config.cooldownMs) || 5000),
      scanIntervalMs: Math.max(200, Number(config.scanIntervalMs) || 450),
      reconnectDelayMs: Math.max(1000, Number(config.reconnectDelayMs) || 3000),
    };
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore storage quota errors
    }
    return sanitized;
  },

  async checkHealth(config: Esp32CamConfig, timeoutMs = 3500): Promise<Esp32HealthStatus> {
    const endpoints = resolveEsp32Endpoints(config);
    const checkedAt = new Date().toISOString();

    if (endpoints.mixedContentRisk) {
      return {
        cameraOnline: false,
        controllerOnline: false,
        hardwareConnected: false,
        ipAddress: endpoints.displayIp,
        deviceId: "ESP32CAM-GATE-01",
        controllerBoard: "ESP32 DevKit USB Type-C",
        checkedAt,
        error:
          "Browser blocked HTTP camera access from HTTPS page. Enable HTTPS Proxy/Tunnel URL or run locally via HTTP.",
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const start = performance.now();
    const headers: Record<string, string> = {};
    if (config.useProxy && config.gatewayToken?.trim()) {
      headers["Authorization"] = `Bearer ${config.gatewayToken.trim()}`;
    }

    try {
      const res = await fetch(endpoints.healthUrl, {
        method: "GET",
        mode: "cors",
        cache: "no-store",
        headers,
        signal: controller.signal,
      });
      const latencyMs = Math.round(performance.now() - start);

      if (!res.ok) {
        let gatewayError = `Health endpoint returned HTTP ${res.status}`;
        try {
          const errBody = await res.json();
          if (errBody?.error) gatewayError = String(errBody.error);
        } catch {
          // Ignore non-JSON error body
        }
        return {
          cameraOnline: false,
          controllerOnline: false,
          hardwareConnected: false,
          ipAddress: endpoints.displayIp,
          deviceId: "ESP32CAM-LIVE-01",
          controllerBoard: "ESP32 DevKit USB Type-C",
          latencyMs,
          checkedAt,
          error: gatewayError,
        };
      }

      let payload: any = {};
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        payload = await res.json();
      } else {
        const text = await res.text();
        try {
          payload = JSON.parse(text);
        } catch {
          payload = { status: text || "ok" };
        }
      }

      const cameraOnline =
        payload.status === "online" ||
        payload.status === "ok" ||
        (typeof payload.camera === "string" ? payload.camera.length > 0 : Boolean(payload.camera)) ||
        payload.online === true;
      const controllerOnline =
        payload.controllerOnline !== undefined
          ? Boolean(payload.controllerOnline)
          : Boolean(payload.devkitOnline);

      return {
        cameraOnline,
        controllerOnline,
        hardwareConnected: cameraOnline || controllerOnline,
        ipAddress: payload.ip || endpoints.displayIp,
        deviceId: payload.deviceId || "ESP32CAM-GATE-01",
        controllerBoard: payload.controllerBoard || "ESP32 DevKit USB Type-C",
        firmwareVersion: payload.firmware || payload.firmwareVersion,
        rssi: typeof payload.rssi === "number" ? payload.rssi : undefined,
        latencyMs,
        checkedAt,
        rawResponse: payload,
      };
    } catch (err: any) {
      const isAbort = err?.name === "AbortError";
      const rawMsg = String(err?.message || "");
      const isNetworkOrCors =
        err?.name === "TypeError" || /failed to fetch|networkerror|load failed/i.test(rawMsg);
      return {
        cameraOnline: false,
        controllerOnline: false,
        hardwareConnected: false,
        ipAddress: endpoints.displayIp,
        deviceId: "ESP32CAM-GATE-01",
        controllerBoard: "ESP32 DevKit USB Type-C",
        checkedAt,
        error: isAbort
          ? `Camera health check timed out after ${timeoutMs}ms (${endpoints.healthUrl})`
          : isNetworkOrCors
          ? `Network or CORS error reaching ${endpoints.healthUrl}. Verify ESP32-CAM power, Wi-Fi subnet, and HTTP/HTTPS mode.`
          : rawMsg || `Unable to reach ESP32-CAM at ${endpoints.healthUrl}`,
      };
    } finally {
      clearTimeout(timer);
    }
  },

  async fetchCaptureImage(config: Esp32CamConfig, timeoutMs = 4000): Promise<HTMLImageElement> {
    const endpoints = resolveEsp32Endpoints(config);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const headers: Record<string, string> = {};
    if (config.useProxy && config.gatewayToken?.trim()) {
      headers["Authorization"] = `Bearer ${config.gatewayToken.trim()}`;
    }

    try {
      const sep = endpoints.captureUrl.includes("?") ? "&" : "?";
      const res = await fetch(`${endpoints.captureUrl}${sep}t=${Date.now()}`, {
        method: "GET",
        mode: "cors",
        cache: "no-store",
        headers,
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Capture endpoint failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Invalid image frame from /capture"));
          el.src = objUrl;
        });
        return img;
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    } finally {
      clearTimeout(timer);
    }
  },
};
