import http from "node:http";
import assert from "node:assert/strict";
import { createGatewayApp, loadGatewayConfig } from "./server.js";

const TEST_TOKEN = "test-strong-random-gateway-token-123456";
const FAKE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);

let upstreamStreamClosed = false;

// Mock ESP32-CAM port 80 (/health, /capture)
const mockCamHttp = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "online", device: "ESP32-CAM", ip: "10.54.82.254" }));
    return;
  }
  if (req.url === "/capture") {
    res.writeHead(200, { "Content-Type": "image/jpeg" });
    res.end(FAKE_JPEG);
    return;
  }
  res.writeHead(404);
  res.end();
});

// Mock ESP32-CAM port 81 (/stream)
const mockCamStream = http.createServer((req, res) => {
  if (req.url !== "/stream") {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, {
    "Content-Type": "multipart/x-mixed-replace;boundary=frame",
    "Cache-Control": "no-cache",
  });

  const sendFrame = () => {
    if (res.destroyed) return;
    res.write("--frame\r\nContent-Type: image/jpeg\r\nContent-Length: " + FAKE_JPEG.length + "\r\n\r\n");
    res.write(FAKE_JPEG);
    res.write("\r\n");
  };

  sendFrame();
  const timer = setInterval(sendFrame, 100);
  req.on("close", () => {
    clearInterval(timer);
    upstreamStreamClosed = true;
  });
});

await new Promise((r) => mockCamHttp.listen(0, "127.0.0.1", r));
await new Promise((r) => mockCamStream.listen(0, "127.0.0.1", r));

const httpPort = mockCamHttp.address().port;
const streamPort = mockCamStream.address().port;

const config = loadGatewayConfig({
  cameraIp: "127.0.0.1",
  cameraHttpPort: httpPort,
  cameraStreamPort: streamPort,
  gatewayPort: 0,
  gatewayToken: TEST_TOKEN,
  allowedOrigins: ["https://attened-edge.vercel.app", "http://localhost:5173"],
  healthTimeoutMs: 1500,
  captureTimeoutMs: 1500,
});

const app = createGatewayApp(config);
const gatewayServer = await new Promise((resolve) => {
  const srv = app.listen(0, "127.0.0.1", () => resolve(srv));
});
const gwPort = gatewayServer.address().port;
const baseUrl = `http://127.0.0.1:${gwPort}`;

try {
  // 1. Unauthorized without token
  const unauth = await fetch(`${baseUrl}/health`);
  assert.equal(unauth.status, 401, "Missing token must return 401");
  console.log("[PASS] Unauthorized request without token returns 401");

  // 2. Disallowed origin
  const badOrigin = await fetch(`${baseUrl}/health`, {
    headers: {
      Origin: "https://evil.example.com",
      Authorization: `Bearer ${TEST_TOKEN}`,
    },
  });
  assert.equal(badOrigin.status, 403, "Disallowed Origin must return 403");
  console.log("[PASS] Disallowed Origin returns 403");

  // 3. Allowed origin + Bearer token on /health
  const healthRes = await fetch(`${baseUrl}/health`, {
    headers: {
      Origin: "https://attened-edge.vercel.app",
      Authorization: `Bearer ${TEST_TOKEN}`,
    },
  });
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get("access-control-allow-origin"), "https://attened-edge.vercel.app");
  const healthJson = await healthRes.json();
  assert.equal(healthJson.status, "online");
  assert.equal(healthJson.gatewayOnline, true);
  console.log("[PASS] GET /health proxies upstream JSON and sets CORS for Vercel origin");

  // 4. GET /capture with ?token=... (image/jpeg preserved)
  const capRes = await fetch(`${baseUrl}/capture?token=${TEST_TOKEN}`, {
    headers: { Origin: "http://localhost:5173" },
  });
  assert.equal(capRes.status, 200);
  assert.equal(capRes.headers.get("content-type"), "image/jpeg");
  const capBuf = Buffer.from(await capRes.arrayBuffer());
  assert.deepEqual(capBuf, FAKE_JPEG);
  console.log("[PASS] GET /capture proxies JPEG image bytes and preserves Content-Type");

  // 5. GET /stream unbuffered MJPEG + client disconnect cleanup
  await new Promise((resolve, reject) => {
    const req = http.get(`${baseUrl}/stream?token=${TEST_TOKEN}`, (res) => {
      try {
        assert.equal(res.statusCode, 200);
        assert.ok(res.headers["content-type"]?.includes("multipart/x-mixed-replace;boundary=frame"));
        let received = Buffer.alloc(0);
        res.on("data", (chunk) => {
          received = Buffer.concat([received, chunk]);
          if (received.includes(FAKE_JPEG)) {
            req.destroy();
            setTimeout(() => {
              try {
                assert.equal(upstreamStreamClosed, true, "Upstream stream must close on client disconnect");
                console.log("[PASS] GET /stream streams MJPEG unbuffered and cleans up upstream on disconnect");
                resolve();
              } catch (e) {
                reject(e);
              }
            }, 150);
          }
        });
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", (err) => {
      if (err.code !== "ECONNRESET") reject(err);
    });
  });

  // 6. Offline camera returns safe 502 error
  await new Promise((r) => mockCamHttp.close(r));
  const offlineRes = await fetch(`${baseUrl}/health`, {
    headers: { Authorization: `Bearer ${TEST_TOKEN}` },
  });
  assert.equal(offlineRes.status, 502);
  const offlineJson = await offlineRes.json();
  assert.equal(offlineJson.cameraOnline, false);
  assert.ok(offlineJson.error.includes("offline or unreachable"));
  console.log("[PASS] Offline ESP32-CAM returns safe 502 error without crashing");

  console.log("\nAll camera-gateway tests passed (6/6)!");
} finally {
  gatewayServer.close();
  mockCamHttp.close();
  mockCamStream.close();
}
