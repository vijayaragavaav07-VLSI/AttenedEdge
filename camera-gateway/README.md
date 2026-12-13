# AttendEdge ESP32-CAM HTTPS Gateway

Local Node.js + Express gateway that bridges the deployed HTTPS AttendEdge frontend (`https://attened-edge.vercel.app`) to your local-network ESP32-CAM (`http://10.54.82.254`) via a Cloudflare Tunnel without modifying ESP32-CAM firmware.

## Endpoints Exposed

- `GET /health` -> proxies `http://<CAMERA_IP>:80/health`
- `GET /capture` -> proxies `http://<CAMERA_IP>:80/capture` (preserves `image/jpeg`)
- `GET /stream` -> pipes `http://<CAMERA_IP>:81/stream` unbuffered (preserves `multipart/x-mixed-replace` boundary and cleans up upstream connections on client disconnect)

## 1. Install Dependencies

```powershell
cd C:\AttenedEdge\camera-gateway
npm install
```

## 2. Configure Environment

Copy `.env.example` to `.env` and generate a strong random `GATEWAY_TOKEN`:

```powershell
copy .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Edit `.env` and paste the generated token into `GATEWAY_TOKEN=...`.
Never commit `.env` to Git.

## 3. Start the Gateway

Double-click `start-gateway.bat` or run:

```powershell
cd C:\AttenedEdge\camera-gateway
npm start
```

The gateway listens on `http://127.0.0.1:8787`.

## 4. Start Cloudflare Quick Tunnel

In a second terminal, expose the local gateway over HTTPS:

```powershell
cloudflared tunnel --url http://localhost:8787
```

Copy the generated `https://....trycloudflare.com` URL.

## 5. Configure Vercel Environment Variables

In your Vercel project settings (and optionally `web-app/.env.production.local` for local preview testing), set:

- `VITE_ESP32_CAM_PROXY_URL` = `https://<your-tunnel>.trycloudflare.com`
- `VITE_ESP32_GATEWAY_TOKEN` = `<your GATEWAY_TOKEN from .env>`
- `VITE_ESP32_CAM_USE_PROXY` = `true` (optional; or toggle **Route via HTTPS Gateway / Proxy** in Camera Config)

Redeploy on Vercel after setting these variables. Note that Quick Tunnel URLs change each time `cloudflared` restarts; for a permanent URL, use a named Cloudflare Tunnel.

## Security Notes (Prototype vs. Production)

- **Prototype query-string token (`?token=...`)**: Supported on `/capture` and `/stream` so standard browser `<img src="...">` elements can render the MJPEG stream without custom headers. Because query strings are visible to browser users, browser history, and tunnel logs, treat `GATEWAY_TOKEN` as a **temporary prototype shared key**, not a long-term production secret.
- **Production upgrade path**: Replace or supplement `requireGatewayAuth` in `server.js` with **Supabase JWT verification** (validating the faculty user's Bearer JWT against Supabase) or **Cloudflare Access** Zero Trust policies in front of the tunnel.
- `/health` and `/capture` also accept `Authorization: Bearer <token>` and `X-Gateway-Token: <token>` headers.
