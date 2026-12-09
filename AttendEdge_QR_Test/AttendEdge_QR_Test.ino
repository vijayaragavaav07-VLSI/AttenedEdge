
#include <Arduino.h>
#include <ESP32QRCodeReader.h>

ESP32QRCodeReader reader(CAMERA_MODEL_AI_THINKER);

void onQrCodeTask(void *pvParameters)
{
  struct QRCodeData qrCodeData;

  Serial.println("QR TASK IS RUNNING");

  while (true)
  {
    if (reader.receiveQrCode(&qrCodeData, 100))
    {
      Serial.println("Found QRCode");

      if (qrCodeData.valid)
      {
        Serial.print("Payload: ");
        Serial.println((const char *)qrCodeData.payload);
      }
      else
      {
        Serial.print("Invalid: ");
        Serial.println((const char *)qrCodeData.payload);
      }
    }

    vTaskDelay(100 / portTICK_PERIOD_MS);
  }
}

void setup()
{
  Serial.begin(115200);
  delay(2000);

  Serial.println();
  Serial.println("================================");
  Serial.println("AttendEdge QR Diagnostic");
  Serial.println("================================");

  reader.setDebug(true);

  QRCodeReaderSetupErr result = reader.setup();

  Serial.print("QR Setup Result: ");
  Serial.println((int)result);

  if (result != SETUP_OK)
  {
    Serial.println("QR CAMERA SETUP FAILED!");

    while (true)
    {
      delay(1000);
    }
  }

  Serial.println("QR Camera initialized successfully.");

  reader.beginOnCore(1);

  Serial.println("QR Reader started on Core 1.");

  xTaskCreate(
    onQrCodeTask,
    "onQrCode",
    4 * 1024,
    NULL,
    4,
    NULL
  );
}

void loop()
{
  delay(100);
}
