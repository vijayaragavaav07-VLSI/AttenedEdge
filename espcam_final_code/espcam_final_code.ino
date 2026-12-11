
/*
=========================================================
 PROJECT : ATTENDEDGE AUTOMATIC ATTENDANCE SYSTEM
 BOARD   : AI THINKER ESP32-CAM
 SENSOR  : OV2640
 CORE    : ESP32 Arduino 3.x

 API SERVER:
   http://CAMERA_IP/health
   http://CAMERA_IP/capture

 STREAM SERVER:
   http://CAMERA_IP:81/stream

 IMAGE FORMAT:
   Camera RGB565 -> JPEG conversion -> Web Application

 Barcode decoding is performed by AttendEdge.
=========================================================
*/

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <esp_camera.h>
#include <esp_http_server.h>
#include "img_converters.h"

// =======================================================
// 1. WIFI & SUPABASE HEARTBEAT SETTINGS
// =======================================================

const char* WIFI_SSID = "Vijay";
const char* WIFI_PASSWORD = "62511005";

// Replace <YOUR_PROJECT_REF> with your Supabase project reference ID.
// NEVER put the Supabase service_role key in ESP32 firmware!
// The Edge Function verifies DEVICE_KEY (SHA-256) against hardware_devices.api_key_hash.
const char* SUPABASE_HEARTBEAT_URL = "https://<YOUR_PROJECT_REF>.supabase.co/functions/v1/esp32-heartbeat";
const char* DEVICE_ID              = "ESP32CAM-GATE-01";
const char* DEVICE_KEY             = "YOUR_DEVICE_SECRET_KEY";
const char* FIRMWARE_VERSION       = "v1.3.0";

const unsigned long HEARTBEAT_INTERVAL_MS = 10000UL; // 10 seconds

// =======================================================
// 2. AI THINKER ESP32-CAM PIN CONFIGURATION
// =======================================================

#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27

#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5

#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

// =======================================================
// 3. HTTP SERVER HANDLES
// =======================================================

httpd_handle_t apiServer = NULL;
httpd_handle_t streamServer = NULL;

// =======================================================
// 4. INITIALIZE CAMERA
// RGB565 DIAGNOSTIC MODE
// =======================================================

bool initializeCamera() {

  camera_config_t config = {};

  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;

  // Data pins
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;

  // Camera control pins
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;

  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;

  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;

  // Camera settings
  config.xclk_freq_hz = 20000000;

  // RGB565 instead of JPEG
  config.pixel_format = PIXFORMAT_RGB565;

  // One frame buffer
  config.fb_count = 1;

  if (psramFound()) {

    Serial.println("PSRAM FOUND");

    config.frame_size = FRAMESIZE_VGA;
    config.fb_location = CAMERA_FB_IN_PSRAM;
    config.grab_mode = CAMERA_GRAB_LATEST;

  } else {

    Serial.println("PSRAM NOT FOUND");

    config.frame_size = FRAMESIZE_QVGA;
    config.fb_location = CAMERA_FB_IN_DRAM;
    config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;
  }

  Serial.println("INITIALIZING CAMERA...");

  esp_err_t result = esp_camera_init(&config);

  if (result != ESP_OK) {

    Serial.printf(
      "CAMERA INITIALIZATION FAILED: 0x%x\n",
      result
    );

    return false;
  }

  // Identify detected sensor
  sensor_t* sensor = esp_camera_sensor_get();

  if (sensor != NULL) {

    Serial.printf(
      "CAMERA SENSOR PID: 0x%04X\n",
      sensor->id.PID
    );
  }

  Serial.println("CAMERA INITIALIZED SUCCESSFULLY");

  return true;
}

// =======================================================
// 5. HEALTH API
// GET /health
// PORT 80
// =======================================================

static esp_err_t healthHandler(httpd_req_t* request) {

  String ip = WiFi.localIP().toString();

  String response =
    "{\"status\":\"online\","
    "\"device\":\"ESP32-CAM\","
    "\"deviceId\":\"" + String(DEVICE_ID) + "\","
    "\"camera\":\"OV2640\","
    "\"format\":\"RGB565\","
    "\"firmware\":\"" + String(FIRMWARE_VERSION) + "\","
    "\"ip\":\"" + ip + "\"}";

  httpd_resp_set_type(
    request,
    "application/json"
  );

  httpd_resp_set_hdr(
    request,
    "Access-Control-Allow-Origin",
    "*"
  );

  httpd_resp_set_hdr(
    request,
    "Cache-Control",
    "no-store"
  );

  return httpd_resp_send(
    request,
    response.c_str(),
    response.length()
  );
}

// =======================================================
// 6. CAPTURE IMAGE AND CONVERT TO JPEG
// GET /capture
// PORT 80
// =======================================================

static esp_err_t captureHandler(httpd_req_t* request) {

  Serial.println("CAPTURE REQUEST RECEIVED");

  camera_fb_t* frame = esp_camera_fb_get();

  if (frame == NULL) {

    Serial.println("CAMERA FRAME FAILED");

    httpd_resp_send_500(request);

    return ESP_FAIL;
  }

  uint8_t* jpgBuffer = NULL;
  size_t jpgLength = 0;

  bool converted = fmt2jpg(
    frame->buf,
    frame->len,
    frame->width,
    frame->height,
    frame->format,
    80,
    &jpgBuffer,
    &jpgLength
  );

  esp_camera_fb_return(frame);

  if (!converted || jpgBuffer == NULL) {

    Serial.println("JPEG CONVERSION FAILED");

    if (jpgBuffer != NULL) {
      free(jpgBuffer);
    }

    httpd_resp_send_500(request);

    return ESP_FAIL;
  }

  httpd_resp_set_type(
    request,
    "image/jpeg"
  );

  httpd_resp_set_hdr(
    request,
    "Access-Control-Allow-Origin",
    "*"
  );

  httpd_resp_set_hdr(
    request,
    "Cache-Control",
    "no-store"
  );

  esp_err_t result = httpd_resp_send(
    request,
    (const char*)jpgBuffer,
    jpgLength
  );

  free(jpgBuffer);

  Serial.println("JPEG IMAGE SENT");

  return result;
}

// =======================================================
// 7. LIVE VIDEO STREAM
// GET /stream
// PORT 81
// =======================================================

static esp_err_t streamHandler(httpd_req_t* request) {

  static const char* contentType =
    "multipart/x-mixed-replace;boundary=frame";

  static const char* boundary =
    "\r\n--frame\r\n";

  char partHeader[80];

  httpd_resp_set_type(
    request,
    contentType
  );

  httpd_resp_set_hdr(
    request,
    "Access-Control-Allow-Origin",
    "*"
  );

  httpd_resp_set_hdr(
    request,
    "Cache-Control",
    "no-cache"
  );

  Serial.println("STREAM CLIENT CONNECTED");

  esp_err_t result = ESP_OK;

  while (true) {

    // Capture RGB565 frame
    camera_fb_t* frame = esp_camera_fb_get();

    if (frame == NULL) {

      Serial.println("STREAM FRAME FAILED");

      result = ESP_FAIL;

      break;
    }

    // Convert RGB565 frame into JPEG
    uint8_t* jpgBuffer = NULL;
    size_t jpgLength = 0;

    bool converted = fmt2jpg(
      frame->buf,
      frame->len,
      frame->width,
      frame->height,
      frame->format,
      80,
      &jpgBuffer,
      &jpgLength
    );

    esp_camera_fb_return(frame);

    if (!converted || jpgBuffer == NULL) {

      Serial.println("STREAM JPEG CONVERSION FAILED");

      if (jpgBuffer != NULL) {
        free(jpgBuffer);
      }

      result = ESP_FAIL;

      break;
    }

    // Send frame boundary
    result = httpd_resp_send_chunk(
      request,
      boundary,
      strlen(boundary)
    );

    // Prepare JPEG header
    if (result == ESP_OK) {

      int headerLength = snprintf(
        partHeader,
        sizeof(partHeader),
        "Content-Type: image/jpeg\r\n"
        "Content-Length: %u\r\n\r\n",
        (unsigned int)jpgLength
      );

      result = httpd_resp_send_chunk(
        request,
        partHeader,
        headerLength
      );
    }

    // Send JPEG image
    if (result == ESP_OK) {

      result = httpd_resp_send_chunk(
        request,
        (const char*)jpgBuffer,
        jpgLength
      );
    }

    // Release JPEG memory
    free(jpgBuffer);

    if (result != ESP_OK) {

      break;
    }

    // Reduce processing load
    vTaskDelay(pdMS_TO_TICKS(100));
  }

  Serial.println("STREAM CLIENT DISCONNECTED");

  return result;
}

// =======================================================
// 8. START API SERVER
// PORT 80
// =======================================================

void startAPIServer() {

  httpd_config_t config = HTTPD_DEFAULT_CONFIG();

  config.server_port = 80;
  config.ctrl_port = 32768;
  config.max_uri_handlers = 4;
  config.stack_size = 8192;

  if (httpd_start(&apiServer, &config) == ESP_OK) {

    httpd_uri_t healthURI = {};

    healthURI.uri = "/health";
    healthURI.method = HTTP_GET;
    healthURI.handler = healthHandler;

    httpd_uri_t captureURI = {};

    captureURI.uri = "/capture";
    captureURI.method = HTTP_GET;
    captureURI.handler = captureHandler;

    httpd_register_uri_handler(
      apiServer,
      &healthURI
    );

    httpd_register_uri_handler(
      apiServer,
      &captureURI
    );

    Serial.println("API SERVER STARTED ON PORT 80");

  } else {

    Serial.println("API SERVER START FAILED");
  }
}

// =======================================================
// 9. START STREAM SERVER
// PORT 81
// =======================================================

void startStreamServer() {

  httpd_config_t config = HTTPD_DEFAULT_CONFIG();

  config.server_port = 81;
  config.ctrl_port = 32769;
  config.max_uri_handlers = 2;
  config.stack_size = 8192;

  if (httpd_start(&streamServer, &config) == ESP_OK) {

    httpd_uri_t streamURI = {};

    streamURI.uri = "/stream";
    streamURI.method = HTTP_GET;
    streamURI.handler = streamHandler;

    httpd_register_uri_handler(
      streamServer,
      &streamURI
    );

    Serial.println("STREAM SERVER STARTED ON PORT 81");

  } else {

    Serial.println("STREAM SERVER START FAILED");
  }
}

// =======================================================
// 10. WIFI CONNECTION
// =======================================================

void connectWiFi() {

  WiFi.mode(WIFI_STA);

  WiFi.setSleep(false);

  WiFi.begin(
    WIFI_SSID,
    WIFI_PASSWORD
  );

  Serial.print("CONNECTING TO WIFI");

  unsigned long startTime = millis();

  while (
    WiFi.status() != WL_CONNECTED &&
    millis() - startTime < 30000
  ) {

    delay(500);

    Serial.print(".");
  }

  Serial.println();

  if (WiFi.status() != WL_CONNECTED) {

    Serial.println("WIFI CONNECTION FAILED");

    return;
  }

  Serial.println("WIFI CONNECTED");

  Serial.print("CAMERA IP: ");

  Serial.println(WiFi.localIP());
}

// =======================================================
// 11. START SERVERS AFTER WIFI
// =======================================================

void startServers() {

  if (WiFi.status() != WL_CONNECTED) {
    return;
  }

  if (apiServer == NULL) {
    startAPIServer();
  }

  delay(200);

  if (streamServer == NULL) {
    startStreamServer();
  }
}

// =======================================================
// 11B. OUTBOUND HTTPS HEARTBEAT TO SUPABASE
// =======================================================

unsigned long lastHeartbeatAttempt = 0;
uint32_t consecutiveHeartbeatFailures = 0;

bool sendHeartbeat() {

  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[HEARTBEAT] Skipped: Wi-Fi disconnected.");
    return false;
  }

  if (String(SUPABASE_HEARTBEAT_URL).indexOf("<YOUR_PROJECT_REF>") >= 0) {
    Serial.println("[HEARTBEAT] Skipped: Configure SUPABASE_HEARTBEAT_URL first.");
    return false;
  }

  WiFiClientSecure client;
  // For production hardening, replace setInsecure() with client.setCACert(SUPABASE_ROOT_CA).
  client.setInsecure();

  HTTPClient https;
  https.setTimeout(5000);

  if (!https.begin(client, SUPABASE_HEARTBEAT_URL)) {
    consecutiveHeartbeatFailures++;
    Serial.printf("[HEARTBEAT] HTTPS begin() failed (failures=%lu)\n", (unsigned long)consecutiveHeartbeatFailures);
    return false;
  }

  https.addHeader("Content-Type", "application/json");
  https.addHeader("x-device-id", DEVICE_ID);
  https.addHeader("x-device-key", DEVICE_KEY);

  String payload =
    "{\"deviceId\":\"" + String(DEVICE_ID) + "\","
    "\"ip\":\"" + WiFi.localIP().toString() + "\","
    "\"firmwareVersion\":\"" + String(FIRMWARE_VERSION) + "\","
    "\"rssi\":" + String(WiFi.RSSI()) + "}";

  int httpCode = https.POST(payload);

  if (httpCode >= 200 && httpCode < 300) {
    consecutiveHeartbeatFailures = 0;
    String respBody = https.getString();
    Serial.printf("[HEARTBEAT] OK (%d): %s\n", httpCode, respBody.c_str());
    https.end();
    return true;
  }

  consecutiveHeartbeatFailures++;
  if (httpCode > 0) {
    String errBody = https.getString();
    Serial.printf("[HEARTBEAT] HTTP Error %d (failures=%lu): %s\n",
      httpCode, (unsigned long)consecutiveHeartbeatFailures, errBody.c_str());
  } else {
    Serial.printf("[HEARTBEAT] Connection failed: %s (failures=%lu)\n",
      https.errorToString(httpCode).c_str(), (unsigned long)consecutiveHeartbeatFailures);
  }

  https.end();
  return false;
}

// =======================================================
// 12. SETUP
// =======================================================

void setup() {

  Serial.begin(115200);

  delay(1000);

  Serial.println();

  Serial.println("================================");

  Serial.println("ATTENDEDGE ESP32-CAM STARTING");

  Serial.println("================================");

  // Initialize camera first
  if (!initializeCamera()) {

    Serial.println("CAMERA INITIALIZATION ERROR");

    Serial.println("CHECK SENSOR AND CONNECTION");

    while (true) {
      delay(1000);
    }
  }

  // Connect WiFi
  connectWiFi();

  // Start HTTP servers
  startServers();

  // Send initial heartbeat immediately after Wi-Fi + servers are ready
  if (WiFi.status() == WL_CONNECTED) {
    sendHeartbeat();
    lastHeartbeatAttempt = millis();
  }

  Serial.println();

  Serial.println("================================");

  Serial.println("ATTENDEDGE CAMERA READY");

  Serial.println("================================");

  if (WiFi.status() == WL_CONNECTED) {

    Serial.print("HEALTH: http://");

    Serial.print(WiFi.localIP());

    Serial.println("/health");

    Serial.print("CAPTURE: http://");

    Serial.print(WiFi.localIP());

    Serial.println("/capture");

    Serial.print("STREAM: http://");

    Serial.print(WiFi.localIP());

    Serial.println(":81/stream");
  }

  Serial.println("================================");
}

// =======================================================
// 13. MAIN LOOP
// =======================================================

unsigned long lastWiFiCheck = 0;

void loop() {

  if (millis() - lastWiFiCheck >= 5000) {

    lastWiFiCheck = millis();

    if (WiFi.status() != WL_CONNECTED) {

      Serial.println("WIFI DISCONNECTED");

      WiFi.reconnect();

    } else {

      // Restart servers if Wi-Fi was reconnected
      startServers();
    }
  }

  if (millis() - lastHeartbeatAttempt >= HEARTBEAT_INTERVAL_MS) {

    lastHeartbeatAttempt = millis();

    sendHeartbeat();
  }

  delay(10);
}
