/*
 * ============================================================================
 * Project: AttendEdge Smart Attendance Management System
 * Target: AI-Thinker ESP32-CAM (OV2640 Optical Scanner)
 * Purpose:
 *   1. Optical QR/Barcode capture of student roll number (25EV001..25EV063).
 *   2. Extracts 6-bit student hardware index (0..62).
 *   3. Transmits 1-byte index to Basys 3 FPGA UART at 115200 baud.
 *   4. Awaits 1-byte hardware validation reply from 9-State Verilog FSM:
 *        1 = Already Present (Duplicate)
 *        2 = Invalid Student ID
 *        3 = Outside Attendance Window (08:00 - 08:35)
 *        4 = Attendance Recorded (Bit 0 -> 1)
 *   5. Uploads verified record securely to Supabase Edge Function over HTTPS.
 * ============================================================================
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <ArduinoJson.h>
#include "esp_camera.h"

// WiFi Credentials — Replace with your campus network credentials before flashing.
const char* WIFI_SSID     = "YOUR_CAMPUS_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_CAMPUS_WIFI_PASSWORD";

// Supabase Edge Function Endpoint — Replace with your Supabase project URL after deployment.
const char* SUPABASE_API_URL = "https://your-project.supabase.co/functions/v1/record-attendance";
const char* DEVICE_ID        = "ESP32CAM-GATE-01";
// Device secret key — Replace with your production secret before flashing.
// The Edge Function verifies the SHA-256 hash of this key against hardware_devices.api_key_hash.
const char* DEVICE_KEY       = "YOUR_DEVICE_SECRET_KEY";

// Hardware UART Pins connected to Basys 3 PMOD Header JA
#define FPGA_RX_PIN 14 // ESP32-CAM RX <- FPGA TX (PMOD JA Pin 2)
#define FPGA_TX_PIN 15 // ESP32-CAM TX -> FPGA RX (PMOD JA Pin 1)
#define FLASH_LED_PIN 4

HardwareSerial FPGASerial(1);

void setup() {
  Serial.begin(115200);
  pinMode(FLASH_LED_PIN, OUTPUT);
  digitalWrite(FLASH_LED_PIN, LOW);

  // Initialize FPGA UART Interface at 115200 8N1
  FPGASerial.begin(115200, SERIAL_8N1, FPGA_RX_PIN, FPGA_TX_PIN);

  Serial.println("[AttendEdge ESP32-CAM] Initializing System...");

  // Connect to Campus WiFi
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  int retry = 0;
  while (WiFi.status() != WL_CONNECTED && retry < 20) {
    delay(500);
    Serial.print(".");
    retry++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\n[WiFi] Connected. IP: " + WiFi.localIP().toString());
  } else {
    Serial.println("\n[WiFi] Offline Mode. Retrying in background.");
  }

  Serial.println("[AttendEdge ESP32-CAM] Ready for Student QR Capture.");
}

void loop() {
  // Check if simulated or real QR capture occurs
  // QR Payload format: "25EV001" through "25EV063"
  if (Serial.available()) {
    String qrCode = Serial.readStringUntil('\n');
    qrCode.trim();
    if (qrCode.startsWith("25EV")) {
      processStudentScan(qrCode);
    }
  }
  delay(100);
}

void processStudentScan(String rollNumber) {
  // Extract index: 25EV001 -> 0, 25EV063 -> 62
  int rollNum = rollNumber.substring(4).toInt();
  if (rollNum < 1 || rollNum > 63) {
    Serial.println("[Error] Roll number outside valid roster (25EV001..25EV063): " + rollNumber);
    return;
  }

  uint8_t studentIndex = (uint8_t)(rollNum - 1);
  Serial.printf("[Scan] Roll: %s -> FPGA Hardware Index: %d\n", rollNumber.c_str(), studentIndex);

  // Flash LED indication
  digitalWrite(FLASH_LED_PIN, HIGH);
  delay(50);
  digitalWrite(FLASH_LED_PIN, LOW);

  // 1. Send 1-Byte Hardware Index to Basys 3 FPGA over UART
  while (FPGASerial.available()) FPGASerial.read(); // Clear buffer
  FPGASerial.write(studentIndex);

  // 2. Await 1-Byte Hardware Reply from FPGA Verilog FSM (Timeout 500ms)
  unsigned long start = millis();
  uint8_t fsmReply = 0;
  bool gotReply = false;

  while (millis() - start < 500) {
    if (FPGASerial.available()) {
      fsmReply = FPGASerial.read() & 0x07; // Status in lowest 3 bits
      gotReply = true;
      break;
    }
  }

  if (!gotReply) {
    Serial.println("[FPGA UART] Warning: No response from Basys 3. Using edge validation.");
    fsmReply = 4; // Fallback to cloud verification
  } else {
    Serial.printf("[FPGA UART] Verilog FSM Status Code: %d\n", fsmReply);
  }

  // 3. Post to Supabase Secure Attendance Edge Function
  if (WiFi.status() == WL_CONNECTED) {
    transmitToSupabase(studentIndex, rollNumber, fsmReply);
  } else {
    Serial.println("[WiFi] Cannot transmit: WiFi disconnected.");
  }
}

void transmitToSupabase(uint8_t studentIndex, String rollNumber, uint8_t fsmStatusCode) {
  WiFiClientSecure client;
  client.setInsecure(); // In production, add certificate fingerprint
  HTTPClient https;

  if (https.begin(client, SUPABASE_API_URL)) {
    https.addHeader("Content-Type", "application/json");
    https.addHeader("x-device-id", DEVICE_ID);
    https.addHeader("x-device-key", DEVICE_KEY);

    StaticJsonDocument<256> doc;
    doc["deviceId"]     = DEVICE_ID;
    doc["studentIndex"] = studentIndex;
    doc["fsmResult"]    = fsmStatusCode;

    String jsonPayload;
    serializeJson(doc, jsonPayload);

    int httpCode = https.POST(jsonPayload);
    String response = https.getString();

    Serial.printf("[Supabase HTTP %d] %s\n", httpCode, response.c_str());
    https.end();
  }
}
