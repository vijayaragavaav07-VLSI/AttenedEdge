# ESP32-CAM Hardware Interface & Protocol Guide

## 1. System Pipeline
```
[Student QR Badge]
       │ (Optical Scan)
       ▼
[AI-Thinker ESP32-CAM]
       │ (Extracts 6-bit index 0..62)
       │ (UART 115200 8N1 @ 3.3V)
       ▼
[Digilent Basys 3 FPGA] ──► 9-State Verilog FSM (Attendence_Controller.v)
       │                    ├── Check Time (08:00 - 08:35)
       │                    ├── Verify ID (< 63)
       │                    └── Check Duplicate (Flip-Flop Register Bit)
       ▼ (1-Byte Hardware Status Code)
[ESP32-CAM UART RX]
       │ (HTTPS POST + Device Secret)
       ▼
[Supabase Edge Function: /record-attendance]
       │ (Server Time Validation Asia/Kolkata + RLS + Calendar Check)
       ▼
[Supabase PostgreSQL: attendance_records]
       │ (Realtime Broadcast)
       ▼
[AttendEdge Web Application]
```

## 2. Pin Connections between Basys 3 and ESP32-CAM
| Basys 3 PMOD Header JA | Pin | ESP32-CAM Pin | Description |
|-------------------------|-----|---------------|-------------|
| JA1                     | J1  | GPIO 15 (TX)  | ESP32-CAM TX -> Basys 3 FPGA RX |
| JA2                     | L2  | GPIO 14 (RX)  | Basys 3 FPGA TX -> ESP32-CAM RX |
| JA GND                  | -   | GND           | Common Ground |
| JA VCC                  | -   | 3V3           | 3.3V Logic Level (Do not use 5V on PMOD) |

## 3. UART Framing Protocol
- **Baud Rate**: 115,200 baud
- **Data Bits**: 8
- **Parity**: None
- **Stop Bits**: 1 (8N1)
- **Clock Divider (FPGA)**: `100,000,000 / 115,200 = 868` clock cycles per bit

### TX Byte from ESP32-CAM to FPGA:
```
[ Bit 7 | Bit 6 | Bit 5 | Bit 4 | Bit 3 | Bit 2 | Bit 1 | Bit 0 ]
  0       0       Student Hardware Index (0 to 62)
```

### RX Reply Byte from FPGA to ESP32-CAM:
```
[ Bit 7 | Bit 6 | Bit 5 | Bit 4 | Bit 3 | Bit 2 | Bit 1 | Bit 0 ]
  0       0       0       0       0       FSM Status Code:
                                            000 = No status / Idle
                                            001 = Already Present (Duplicate)
                                            010 = Invalid Student ID
                                            011 = Outside Attendance Window
                                            100 = Attendance Recorded (0 -> 1)
```
