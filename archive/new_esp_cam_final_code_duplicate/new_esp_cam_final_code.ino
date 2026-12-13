
#include <Arduino.h>
#include <WiFi.h>
#include "esp_camera.h"
#include "esp_http_server.h"
#include "img_converters.h"

// ==========================================
// ATTENDEDGE ESP32-CAM CONFIGURATION
// ==========================================

// Replace with your mobile hotspot credentials
const char* WIFI_SSID = "Vijay";
const char* WIFI_PASSWORD = "62511005";

#define DEVICE_ID "ESP32CAM-GATE-01"

// ==========================================
// AI THINKER ESP32-CAM PIN CONFIGURATION
// ==========================================

// Camera sensor: GC2145 (PID 0x2145)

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

// ==========================================
// HTTP SERVER HANDLES
// ==========================================

httpd_handle_t apiServer = NULL;
httpd_handle_t streamServer = NULL;

const char* STREAM_CONTENT_TYPE =
  "multipart/x-mixed-replace;boundary=frame";

// ==========================================
// CORS HEADERS
// ==========================================

void setCorsHeaders(httpd_req_t *req) {
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Methods",
                     "GET, OPTIONS");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Headers",
                     "Content-Type, Authorization");
}

// ==========================================
// CAMERA INITIALIZATION
// ==========================================

bool initializeCamera() {

  camera_config_t config;

  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;

  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;

  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;

  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;

  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;

  config.xclk_freq_hz = 20000000;

  // IMPORTANT:
  // GC2145 does not provide native JPEG output.
  // Capture RGB565 and convert to JPEG in software.
  config.pixel_format = PIXFORMAT_RGB565;

  if (psramFound()) {
    config.frame_size = FRAMESIZE_VGA;
    config.fb_location = CAMERA_FB_IN_PSRAM;
  } else {
    config.frame_size = FRAMESIZE_QVGA;
    config.fb_location = CAMERA_FB_IN_DRAM;
  }

  config.jpeg_quality = 12;
  config.fb_count = 1;
  config.grab_mode = CAMERA_GRAB_LATEST;

  esp_err_t err = esp_camera_init(&config);

  if (err != ESP_OK) {
    Serial.printf("CAMERA INIT FAILED: 0x%x\n", err);
    return false;
  }

  sensor_t *sensor = esp_camera_sensor_get();

  if (sensor != NULL) {
    Serial.printf("CAMERA SENSOR PID: 0x%04X\n",
                  sensor->id.PID);
  }

  Serial.println("CAMERA INITIALIZED SUCCESSFULLY");

  return true;
}

// ==========================================
// RGB565 TO JPEG CONVERSION
// ==========================================

bool convertFrameToJPEG(
  camera_fb_t *fb,
  uint8_t **jpgBuffer,
  size_t *jpgLength
) {

  if (fb == NULL) {
    return false;
  }

  return fmt2jpg(
    fb->buf,
    fb->len,
    fb->width,
    fb->height,
    PIXFORMAT_RGB565,
    80,
    jpgBuffer,
    jpgLength
  );
}

// ==========================================
// HEALTH ENDPOINT
// GET /health
// PORT 80
// ==========================================

static esp_err_t healthHandler(httpd_req_t *req) {

  setCorsHeaders(req);

  String ip = WiFi.localIP().toString();

  char response[300];

  snprintf(
    response,
    sizeof(response),
    "{"
      "\"status\":\"online\","
      "\"device\":\"%s\","
      "\"camera\":\"GC2145\","
      "\"sensor_pid\":\"0x2145\","
      "\"format\":\"RGB565\","
      "\"ip\":\"%s\""
    "}",
    DEVICE_ID,
    ip.c_str()
  );

  httpd_resp_set_type(req, "application/json");

  return httpd_resp_send(req, response, HTTPD_RESP_USE_STRLEN);
}

// ==========================================
// CAPTURE ENDPOINT
// GET /capture
// PORT 80
// ==========================================

static esp_err_t captureHandler(httpd_req_t *req) {

  setCorsHeaders(req);

  camera_fb_t *fb = esp_camera_fb_get();

  if (fb == NULL) {
    httpd_resp_send_err(
      req,
      HTTPD_500_INTERNAL_SERVER_ERROR,
      "Camera capture failed"
    );
    return ESP_FAIL;
  }

  uint8_t *jpgBuffer = NULL;
  size_t jpgLength = 0;

  bool converted = convertFrameToJPEG(
    fb,
    &jpgBuffer,
    &jpgLength
  );

  esp_camera_fb_return(fb);

  if (!converted || jpgBuffer == NULL) {

    httpd_resp_send_err(
      req,
      HTTPD_500_INTERNAL_SERVER_ERROR,
      "JPEG conversion failed"
    );

    return ESP_FAIL;
  }

  httpd_resp_set_type(req, "image/jpeg");

  esp_err_t result = httpd_resp_send(
    req,
    (const char *)jpgBuffer,
    jpgLength
  );

  free(jpgBuffer);

  return result;
}

// ==========================================
// LIVE MJPEG STREAM
// GET /stream
// PORT 81
// ==========================================

static esp_err_t streamHandler(httpd_req_t *req) {

  setCorsHeaders(req);

  httpd_resp_set_type(req, STREAM_CONTENT_TYPE);

  httpd_resp_set_hdr(
    req,
    "Cache-Control",
    "no-cache"
  );

  httpd_resp_set_hdr(
    req,
    "Access-Control-Allow-Origin",
    "*"
  );

  while (true) {

    camera_fb_t *fb = esp_camera_fb_get();

    if (fb == NULL) {
      Serial.println("STREAM: CAMERA FRAME FAILED");
      return ESP_FAIL;
    }

    uint8_t *jpgBuffer = NULL;
    size_t jpgLength = 0;

    bool converted = convertFrameToJPEG(
      fb,
      &jpgBuffer,
      &jpgLength
    );

    esp_camera_fb_return(fb);

    if (!converted || jpgBuffer == NULL) {
      Serial.println("STREAM: JPEG CONVERSION FAILED");
      return ESP_FAIL;
    }

    char header[128];

    int headerLength = snprintf(
      header,
      sizeof(header),
      "--frame\r\n"
      "Content-Type: image/jpeg\r\n"
      "Content-Length: %u\r\n\r\n",
      (unsigned int)jpgLength
    );

    esp_err_t result = httpd_resp_send_chunk(
      req,
      header,
      headerLength
    );

    if (result == ESP_OK) {
      result = httpd_resp_send_chunk(
        req,
        (const char *)jpgBuffer,
        jpgLength
      );
    }

    if (result == ESP_OK) {
      result = httpd_resp_send_chunk(
        req,
        "\r\n",
        2
      );
    }

    free(jpgBuffer);

    if (result != ESP_OK) {
      Serial.println("STREAM CLIENT DISCONNECTED");
      break;
    }

    delay(30);
  }

  return ESP_OK;
}

// ==========================================
// START HTTP API SERVER - PORT 80
// ==========================================

void startApiServer() {

  httpd_config_t config = HTTPD_DEFAULT_CONFIG();

  config.server_port = 80;
  config.ctrl_port = 32768;
  config.max_uri_handlers = 8;

  httpd_uri_t healthUri = {
    .uri = "/health",
    .method = HTTP_GET,
    .handler = healthHandler,
    .user_ctx = NULL
  };

  httpd_uri_t captureUri = {
    .uri = "/capture",
    .method = HTTP_GET,
    .handler = captureHandler,
    .user_ctx = NULL
  };

  if (httpd_start(&apiServer, &config) == ESP_OK) {

    httpd_register_uri_handler(apiServer, &healthUri);
    httpd_register_uri_handler(apiServer, &captureUri);

    Serial.println("API SERVER STARTED ON PORT 80");

  } else {

    Serial.println("API SERVER START FAILED");
  }
}

// ==========================================
// START STREAM SERVER - PORT 81
// ==========================================

void startStreamServer() {

  httpd_config_t config = HTTPD_DEFAULT_CONFIG();

  config.server_port = 81;
  config.ctrl_port = 32769;
  config.max_uri_handlers = 4;

  httpd_uri_t streamUri = {
    .uri = "/stream",
    .method = HTTP_GET,
    .handler = streamHandler,
    .user_ctx = NULL
  };

  if (httpd_start(&streamServer, &config) == ESP_OK) {

    httpd_register_uri_handler(streamServer, &streamUri);

    Serial.println("STREAM SERVER STARTED ON PORT 81");

  } else {

    Serial.println("STREAM SERVER START FAILED");
  }
}

// ==========================================
// WIFI CONNECTION
// ==========================================

bool connectWiFi() {

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  Serial.println("CONNECTING TO WIFI.....");

  int attempts = 0;

  while (WiFi.status() != WL_CONNECTED && attempts < 40) {

    delay(500);
    Serial.print(".");

    attempts++;
  }

  Serial.println();

  if (WiFi.status() != WL_CONNECTED) {

    Serial.println("WIFI CONNECTION FAILED");
    return false;
  }

  Serial.println("WIFI CONNECTED");

  Serial.print("CAMERA IP: ");
  Serial.println(WiFi.localIP());

  return true;
}

// ==========================================
// SETUP
// ==========================================

void setup() {

  Serial.begin(115200);
  delay(1000);

  Serial.println();
  Serial.println("================================");
  Serial.println("ATTENDEDGE ESP32-CAM STARTING");
  Serial.println("================================");

  if (psramFound()) {
    Serial.println("PSRAM FOUND");
  } else {
    Serial.println("PSRAM NOT FOUND");
  }

  Serial.println("INITIALIZING CAMERA...");

  if (!initializeCamera()) {

    Serial.println("CAMERA INITIALIZATION FAILED");

    while (true) {
      delay(1000);
    }
  }

  if (!connectWiFi()) {

    Serial.println("CHECK WIFI CREDENTIALS");

    while (true) {
      delay(1000);
    }
  }

  startApiServer();
  startStreamServer();

  Serial.println();
  Serial.println("================================");
  Serial.println("ATTENDEDGE CAMERA READY");
  Serial.println("================================");

  Serial.print("HEALTH: http://");
  Serial.print(WiFi.localIP());
  Serial.println("/health");

  Serial.print("CAPTURE: http://");
  Serial.print(WiFi.localIP());
  Serial.println("/capture");

  Serial.print("STREAM: http://");
  Serial.print(WiFi.localIP());
  Serial.println(":81/stream");

  Serial.println("================================");
}

// ==========================================
// MAIN LOOP
// ==========================================

void loop() {

  if (WiFi.status() != WL_CONNECTED) {

    Serial.println("WIFI DISCONNECTED - RECONNECTING");

    WiFi.reconnect();

    delay(5000);
  } else {

    delay(1000);
  }
}
