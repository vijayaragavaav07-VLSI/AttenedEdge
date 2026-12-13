# AI-Thinker ESP32-CAM Firmware

- **Confirmed Sensor**: GalaxyCore **GC2145** (`PID: 0x2145`) — captures `PIXFORMAT_RGB565` and converts to JPEG in software via `fmt2jpg`.
- **Firmware Sketch**: [gc2145_esp32cam.ino](file:///c:/AttenedEdge/hardware/esp32-cam/firmware/gc2145_esp32cam/gc2145_esp32cam.ino)
- **Endpoints**:
  - `GET /health` (Port `80`)
  - `GET /capture` (Port `80`)
  - `GET /stream` (Port `81`, `multipart/x-mixed-replace;boundary=frame`)

See [docs/hardware-architecture.md](file:///c:/AttenedEdge/docs/hardware-architecture.md) for wiring, CP2102 flashing steps, and Serial Monitor IP retrieval.
