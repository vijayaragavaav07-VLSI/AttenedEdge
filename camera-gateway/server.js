import http from "node:http";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";

dotenv.config();

function parseAllowedOrigins(raw) {
  return String(raw || "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

function constantTimeMatch(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided), "utf8");
  const b = Buffer.from(String(expected), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sanitizeCameraIp(rawIp) {
  const cleaned = String(rawIp || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "");
  if (!cleaned) {
    throw new Error("CAMERA_IP must be configured (e.g. 10.54.82.254).");
  }
  return cleaned;
}

export function loadGatewayConfig(overrides = {}) {
  const cameraIp = sanitizeCameraIp(overrides.cameraIp ?? process.env.CAMERA_IP ?? "10.54.82.254");
  const cameraHttpPort = Number(overrides.cameraHttpPort ?? process.env.CAMERA_HTTP_PORT ?? 80);
  const cameraStreamPort = Number(overrides.cameraStreamPort ?? process.env.CAMERA_STREAM_PORT ?? 81);
  const gatewayPort = Number(overrides.gatewayPort ?? process.env.GATEWAY_PORT ?? 8787);
  const gatewayToken = String(overrides.gatewayToken ?? process.env.GATEWAY_TOKEN ?? "").trim();
  const allowedOrigins = overrides.allowedOrigins
    ? overrides.allowedOrigins
    : parseAllowedOrigins(
        process.env.ALLOWED_ORIGINS || "https://attened-edge.vercel.app,http://localhost:5173"
      );

  if (!gatewayToken || gatewayToken === "replace-with-strong-random-token" || gatewayToken.length < 16) {
    throw new Error(
      "GATEWAY_TOKEN must be set to a strong random token (>= 16 chars) in .env."
    );
  }

  return {
    cameraIp,
    cameraHttpPort,
    cameraStreamPort,
    gatewayPort,
    gatewayToken,
    allowedOrigins,
    healthTimeoutMs: Math.max(1000, Number(overrides.healthTimeoutMs ?? process.env.HEALTH_TIMEOUT_MS ?? 4000)),
    captureTimeoutMs: Math.max(1000, Number(overrides.captureTimeoutMs ?? process.env.CAPTURE_TIMEOUT_MS ?? 6000)),
    rateLimitWindowMs: Math.max(1000, Number(overrides.rateLimitWindowMs ?? process.env.RATE_LIMIT_WINDOW_MS ?? 60000)),
    rateLimitMax: Math.max(10, Number(overrides.rateLimitMax ?? process.env.RATE_LIMIT_MAX ?? 120)),
  };
}

export function createGatewayApp(config) {
  const app = express();
  app.disable("x-powered-by");

  // Fixed upstream targets built strictly from CAMERA_IP (never an arbitrary-URL proxy)
  const upstreamHealthUrl = `http://${config.cameraIp}:${config.cameraHttpPort}/health`;
  const upstreamCaptureUrl = `http://${config.cameraIp}:${config.cameraHttpPort}/capture`;
  const upstreamStreamUrl = `http://${config.cameraIp}:${config.cameraStreamPort}/stream`;

  const allowedSet = new Set(config.allowedOrigins);

  // Origin validation + CORS headers
  app.use((req, res, next) => {
    const origin = req.headers.origin ? String(req.headers.origin).replace(/\/+$/, "") : "";
    if (origin && !allowedSet.has(origin)) {
      res.status(403).json({ error: "Origin not allowed." });
      return;
    }
    next();
  });

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, "");
        if (allowedSet.has(normalized)) return callback(null, true);
        return callback(new Error("Origin not allowed"));
      },
      methods: ["GET", "OPTIONS"],
      allowedHeaders: ["Authorization", "X-Gateway-Token", "Content-Type"],
      maxAge: 600,
    })
  );

  // Rate limiting for /health and /capture
  const apiLimiter = rateLimit({
    windowMs: config.rateLimitWindowMs,
    max: config.rateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests to camera gateway. Please slow down." },
  });

  // Authentication middleware:
  // Supports Authorization: Bearer <token>, X-Gateway-Token: <token>, or
  // temporary prototype ?token=<token> query param for <img src="..."> MJPEG/JPEG elements.
  function requireGatewayAuth(req, res, next) {
    const authHeader = String(req.headers.authorization || "");
    const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const headerToken = String(req.headers["x-gateway-token"] || "").trim();
    const queryToken = typeof req.query?.token === "string" ? req.query.token.trim() : "";

    const candidate = bearerToken || headerToken || queryToken;
    if (!constantTimeMatch(candidate, config.gatewayToken)) {
      res.status(401).json({ error: "Unauthorized: invalid or missing gateway token." });
      return;
    }
    next();
  }

  // Minimal safe request logging (never logs query strings or auth headers)
  app.use((req, _res, next) => {
    console.log(`[gateway] ${req.method} ${req.path}`);
    next();
  });

  // 1. GET /health
  app.get("/health", apiLimiter, requireGatewayAuth, async (_req, res) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.healthTimeoutMs);

    try {
      const upstream = await fetch(upstreamHealthUrl, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });

      const contentType = upstream.headers.get("content-type") || "";
      let payload;
      if (contentType.includes("application/json")) {
        payload = await upstream.json();
      } else {
        const text = await upstream.text();
        try {
          payload = JSON.parse(text);
        } catch {
          payload = { status: upstream.ok ? "online" : "error", raw: text };
        }
      }

      res.setHeader("Cache-Control", "no-store");
      if (!upstream.ok) {
        res.status(502).json({
          cameraOnline: false,
          gatewayOnline: true,
          error: `ESP32-CAM /health returned HTTP ${upstream.status}`,
          upstream: payload,
        });
        return;
      }

      res.status(200).json({
        ...payload,
        gatewayOnline: true,
      });
    } catch (err) {
      const isTimeout = err?.name === "AbortError";
      res.status(isTimeout ? 504 : 502).json({
        cameraOnline: false,
        gatewayOnline: true,
        error: isTimeout
          ? `ESP32-CAM /health timed out after ${config.healthTimeoutMs}ms.`
          : "ESP32-CAM is offline or unreachable on local network.",
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // 2. GET /capture
  app.get("/capture", apiLimiter, requireGatewayAuth, async (_req, res) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.captureTimeoutMs);

    try {
      const upstream = await fetch(upstreamCaptureUrl, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });

      if (!upstream.ok) {
        res.status(502).json({ error: `ESP32-CAM /capture returned HTTP ${upstream.status}` });
        return;
      }

      const contentType = upstream.headers.get("content-type") || "image/jpeg";
      const arrayBuf = await upstream.arrayBuffer();
      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "no-store");
      res.status(200).send(Buffer.from(arrayBuf));
    } catch (err) {
      const isTimeout = err?.name === "AbortError";
      res.status(isTimeout ? 504 : 502).json({
        error: isTimeout
          ? `ESP32-CAM /capture timed out after ${config.captureTimeoutMs}ms.`
          : "ESP32-CAM is offline or unreachable for capture.",
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // 3. GET /stream — unbuffered MJPEG pass-through with disconnect cleanup
  app.get("/stream", requireGatewayAuth, (req, res) => {
    let closed = false;
    let upstreamResRef = null;

    const upstreamReq = http.get(upstreamStreamUrl, (upstreamRes) => {
      upstreamResRef = upstreamRes;
      if (closed) {
        upstreamRes.destroy();
        return;
      }

      if (upstreamRes.statusCode && upstreamRes.statusCode >= 400) {
        res.status(502).json({
          error: `ESP32-CAM /stream returned HTTP ${upstreamRes.statusCode}`,
        });
        upstreamRes.resume();
        return;
      }

      const contentType =
        upstreamRes.headers["content-type"] || "multipart/x-mixed-replace;boundary=frame";
      res.status(200);
      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");

      upstreamRes.pipe(res);

      upstreamRes.on("error", () => {
        if (!res.headersSent) {
          res.status(502).json({ error: "ESP32-CAM stream interrupted." });
        } else {
          res.end();
        }
      });
    });

    upstreamReq.setTimeout(config.healthTimeoutMs + 4000, () => {
      if (!res.headersSent) {
        upstreamReq.destroy();
        res.status(504).json({ error: "Timed out connecting to ESP32-CAM /stream." });
      }
    });

    upstreamReq.on("error", () => {
      if (!closed && !res.headersSent) {
        res.status(502).json({ error: "ESP32-CAM /stream is offline or unreachable." });
      }
    });

    const cleanup = () => {
      if (closed) return;
      closed = true;
      upstreamReq.destroy();
      if (upstreamResRef) upstreamResRef.destroy();
    };

    req.on("close", cleanup);
    res.on("close", cleanup);
  });

  return app;
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const config = loadGatewayConfig();
  const app = createGatewayApp(config);
  app.listen(config.gatewayPort, "127.0.0.1", () => {
    console.log(
      `[AttendEdge Camera Gateway] Listening on http://127.0.0.1:${config.gatewayPort} -> ESP32-CAM ${config.cameraIp}`
    );
  });
}
