
/*
  AttendEdge - ESP32-CAM Initial Hardware Test
  Board: AI Thinker ESP32-CAM
  Programmer: CP2102 USB-to-TTL
  Serial Baud Rate: 115200

  Purpose:
  - Verify ESP32-CAM startup
  - Verify serial communication
  - Verify the board can run an uploaded sketch

  This is NOT the QR scanning program yet.
*/

#include <Arduino.h>

void setup() {
  Serial.begin(115200);

  // Allow serial interface to initialize
  delay(1500);

  Serial.println();
  Serial.println("================================");
  Serial.println("       AttendEdge System");
  Serial.println("   ESP32-CAM Hardware Test");
  Serial.println("================================");
  Serial.println("ESP32-CAM boot successful.");
  Serial.println("Serial communication initialized.");
  Serial.println("Board: AI Thinker ESP32-CAM");
  Serial.println("Status: READY");
  Serial.println("================================");
}

void loop() {
  Serial.println("AttendEdge ESP32-CAM is running...");
  delay(2000);
}
