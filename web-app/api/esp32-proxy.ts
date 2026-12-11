// Vercel Serverless HTTPS Bridge for ESP32-CAM
// Proxies only allowlisted endpoints (/health, /capture, /stream) to the server-configured
// ESP32_CAM_TARGET_URL (e.g. a Cloudflare Tunnel URL) so the Vercel HTTPS frontend can
// communicate with the camera without Mixed Content blocks or SSRF risk.

const ALLOWED_ENDPOINTS = new Set(["health", "capture", "stream"]);

export default async function handler(req: any, res: any) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const endpoint = String(req.query?.endpoint || "health").trim().toLowerCase();
  if (!ALLOWED_ENDPOINTS.has(endpoint)) {
    res.status(400).json({ error: "Invalid ESP32-CAM endpoint" });
    return;
  }

  const targetBase = String(process.env.ESP32_CAM_TARGET_URL || "").trim().replace(/\/+$/, "");
  if (!targetBase) {
    res.status(503).json({
      error: "ESP32_CAM_TARGET_URL is not configured on the Vercel server.",
      hint: "Set ESP32_CAM_TARGET_URL to your secure tunnel URL (e.g. Cloudflare Tunnel) in Vercel Environment Variables.",
    });
    return;
  }

  const targetUrl = `${targetBase}/${endpoint}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), endpoint === "stream" ? 15000 : 5000);

  try {
    const upstream = await fetch(targetUrl, {
      method: "GET",
      signal: controller.signal,
    });

    const contentType = upstream.headers.get("content-type") || "application/octet-stream";
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "no-store");

    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.status(upstream.status).send(buffer);
  } catch (err: any) {
    res.status(502).json({
      error: "Failed to reach ESP32-CAM target from Vercel bridge.",
      detail: err?.message || "Upstream error",
    });
  } finally {
    clearTimeout(timeout);
  }
}
