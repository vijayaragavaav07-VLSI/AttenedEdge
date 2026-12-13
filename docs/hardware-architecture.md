# AttendEdge — Hardware Architecture

## 1. Hardware Components

| Component | Details |
| --- | --- |
| **Camera Board** | **AI-Thinker ESP32-CAM** (ESP32-S with PSRAM) |
| **Camera Sensor (Confirmed)** | **GalaxyCore GC2145** (`PID: 0x2145`) — confirmed in [gc2145_esp32cam.ino](file:///c:/AttenedEdge/hardware/esp32-cam/firmware/gc2145_esp32cam/gc2145_esp32cam.ino); also compatible with **OV2640** in [espcam_final_code.ino](file:///c:/AttenedEdge/espcam_final_code/espcam_final_code.ino) |
| **USB-to-TTL Programmer** | **CP2102** USB-to-UART Bridge (or ESP32-CAM-MB) |
| **Controller / FPGA Target** | **ESP32 DevKit** / **Digilent Basys 3 FPGA** (Artix-7 XC7A35T, documented in legacy/reference Verilog pipeline) |

## 2. Power Supply Requirements
- **Voltage**: **5V DC** (regulated, minimum **1A–2A** recommended) connected to the `5V` and `GND` pins.
- **Important**: Under-powered USB ports or 3.3V-only supply during Wi-Fi + camera initialization frequently cause brownout resets (`Brownout detector was triggered`) or failed camera init.

## 3. AI-Thinker ESP32-CAM Pin Connections

### Camera Sensor Pinout (Internal to AI-Thinker Board)
| Signal | GPIO | Signal | GPIO |
| --- | --- | --- | --- |
| `PWDN` | `32` | `RESET` | `-1` (NC) |
| `XCLK` | `0` | `SIOD (SDA)` | `26` |
| `SIOC (SCL)` | `27` | `VSYNC` | `25` |
| `HREF` | `23` | `PCLK` | `22` |
| `Y2 (D0)` | `5` | `Y3 (D1)` | `18` |
| `Y4 (D2)` | `19` | `Y5 (D3)` | `21` |
| `Y6 (D4)` | `36` | `Y7 (D5)` | `39` |
| `Y8 (D6)` | `34` | `Y9 (D7)` | `35` |

### CP2102 USB-to-TTL Programmer Wiring
| CP2102 Pin | ESP32-CAM Pin | Notes |
| --- | --- | --- |
| `5V` | `5V` | Use stable 5V supply |
| `GND` | `GND` | Common ground |
| `TXD` | `U0R` (GPIO 3) | Programmer TX → ESP32 RX |
| `RXD` | `U0T` (GPIO 1) | Programmer RX → ESP32 TX |
| *(Flash Mode)* | `IO0` → `GND` | **Connect `IO0` to `GND` only while flashing**; remove jumper & press `RST` to run |

## 4. Firmware Architecture & Processing Pipeline

1. **Camera Initialization (`initializeCamera`)**:
   - `xclk_freq_hz = 20000000` (20 MHz)
   - `pixel_format = PIXFORMAT_RGB565` — **GC2145 does not output hardware JPEG**, so frames are captured in `RGB565`.
   - With PSRAM detected: `FRAMESIZE_VGA` (`640×480`), `CAMERA_FB_IN_PSRAM`, `CAMERA_GRAB_LATEST`. Without PSRAM: `FRAMESIZE_QVGA` (`320×240`), `CAMERA_FB_IN_DRAM`.
   - Reads `esp_camera_sensor_get()->id.PID` and prints `0x2145` (GC2145) to Serial Monitor.
2. **Wi-Fi Connection & Dynamic IP Retrieval**:
   - Connects in `WIFI_STA` mode using configured SSID/password.
   - **Important**: The camera IP is assigned dynamically by your router/hotspot DHCP (e.g., `10.54.82.254`). Always open **Arduino Serial Monitor at `115200` baud** after reset to read the printed IP address and enter it in AttendEdge's **Camera IP / URL** bar.
3. **Capture & Software JPEG Conversion (`fmt2jpg`)**:
   - Calls `esp_camera_fb_get()`, converts the `RGB565` buffer to JPEG using `fmt2jpg(..., 80, &jpgBuffer, &jpgLength)`, returns the framebuffer immediately (`esp_camera_fb_return(frame)`), and sends the JPEG bytes.

## 5. Firmware HTTP Endpoints

| Endpoint | Port | Method | Response |
| --- | --- | --- | --- |
| `/health` | `80` | `GET` | `application/json` (`status: "online"`, `deviceId`, `camera`, `format`, `ip`) with `Access-Control-Allow-Origin: *` |
| `/capture` | `80` | `GET` | `image/jpeg` single snapshot with `Access-Control-Allow-Origin: *` |
| `/stream` | `81` | `GET` | `multipart/x-mixed-replace;boundary=frame` continuous MJPEG stream |

## 6. Hardware Testing Procedure
1. Remove the `IO0`–`GND` jumper, power the ESP32-CAM with 5V, and open **Serial Monitor (`115200` baud)**.
2. Confirm `PSRAM FOUND`, `CAMERA SENSOR PID: 0x2145` (or `0x2642`), and note the printed IP (e.g., `10.54.82.254`).
3. Verify in Chrome on the same Wi-Fi/hotspot:
   - `http://<CAMERA_IP>/health` → JSON status
   - `http://<CAMERA_IP>/capture` → single JPEG image
   - `http://<CAMERA_IP>:81/stream` → live MJPEG video stream
