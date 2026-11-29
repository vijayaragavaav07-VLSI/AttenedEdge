# Hardware Architecture & RTC Integration Notice

## 1. Architecture Overview
- **FPGA Module**: Digilent Basys 3 (Xilinx Artix-7 `XC7A35T-1CPG236C`).
- **Verilog RTL Files**:
  - `Attendance_Controller.v`: 9-state autonomous controller managing 64-bit internal register array for 63 students (`25EV001`..`25EV063`).
  - `attendedge_Top.v`: Top module routing FTDI USB-UART, PMOD JA for ESP32-CAM, 16 LEDs, and 7-segment display.
  - `uart_rx.v` & `uart_tx.v`: 115,200 baud 8-N-1 UART transceivers at 100 MHz clock rate.
  - `Basys3_Master.xdc`: Master constraint mapping for Vivado.

## 2. Real-Time Clock (RTC) Reality & Authoritative Server Time
> [!IMPORTANT]
> The Digilent Basys 3 board does **not** have an onboard battery-backed Real-Time Clock (RTC) IC.
> In `attendedge_Top.v`, the clock divider (`one_sec_counter`) simulates an internal timer initialized to `08:15:00` upon reset or power-up.

### Critical System Rule:
- The FPGA's internal simulated timer is used solely for hardware-level demonstration and standalone register tests.
- **The FPGA does NOT independently validate actual real-world wall-clock time.**
- **The authoritative time check is strictly enforced on the server** via the Supabase Edge Function (`/record-attendance`) using NTP-synchronized trusted server time in `Asia/Kolkata` against the active semester's `opening_time` and `closing_time` (08:00 - 08:35 AM IST).
- Client-submitted or device-submitted timestamps are strictly ignored for authorization purposes.

## 3. Future Hardware RTC Integration Path
For standalone campus installations where the FPGA must independently verify physical time offline:
1. Connect an external **DS3231 I2C RTC Module** to PMOD Header JB:
   - JB1: SCL
   - JB2: SDA
   - JB VCC: 3.3V
   - JB GND: GND
2. Implement an I2C master controller in Verilog to periodically read seconds, minutes, and hours from the DS3231 battery-backed registers (`00h` to `02h`) instead of relying on the oscillator counter.
3. Alternatively, the ESP32-CAM can synchronize its internal RTC via SNTP over campus WiFi and transmit periodic sync time packets over UART to the FPGA.
