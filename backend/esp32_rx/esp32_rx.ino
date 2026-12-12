// MINE GUARD - ESP32 RX gateway: RA-02 LoRa -> Wi-Fi -> backend
// Libraries: "LoRa" by Sandeep Mistry. ESP32 Arduino core provides the rest.
// Copy secrets.example.h to secrets.h and fill it in.

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <SPI.h>
#include <LoRa.h>
#include "secrets.h"

// RA-02 wiring (SCK 18, MISO 19, MOSI 23). Power the RA-02 from 3.3 V only.
#define LORA_SS    5
#define LORA_RST  14
#define LORA_DIO0  2
#define LORA_FREQ 433E6          // must match the TX
#define LORA_SYNC_WORD 0x12      // must match the TX

#define FIRMWARE_VERSION "rx-1.0.0"
#define MAX_PACKET 128
#define QUEUE_LEN 20
#define MAX_AGE_MS 10000         // old readings are dropped, not sent as "live"

struct Packet {
  char csv[MAX_PACKET];
  uint32_t receivedMs;
  bool sos;
};

QueueHandle_t packets;
WiFiClientSecure tls;

// SOS is the last CSV field. Update this if you change the field order.
bool isSos(const char *csv) {
  const char *last = strrchr(csv, ',');
  return last && atoi(last + 1) == 1;
}

int postPacket(const Packet &p) {
  HTTPClient http;
  http.setConnectTimeout(5000);
  http.setTimeout(8000);
  if (!http.begin(tls, API_URL)) return -1;
  http.addHeader("Content-Type", "text/csv");
  http.addHeader("x-device-id", DEVICE_ID);
  http.addHeader("x-device-token", DEVICE_TOKEN);
  http.addHeader("x-firmware-version", FIRMWARE_VERSION);
  int code = http.POST((uint8_t *)p.csv, strlen(p.csv));
  if (code > 0) Serial.printf("HTTP %d %s\n", code, http.getString().c_str());
  else Serial.printf("HTTP error: %s\n", http.errorToString(code).c_str());
  http.end();
  return code;
}

// Runs separately so that a slow network does not stop LoRa reception.
void senderTask(void *) {
  Packet p;
  uint32_t lastWifiTry = 0;
  for (;;) {
    if (WiFi.status() != WL_CONNECTED) {
      if (millis() - lastWifiTry > 10000) {
        lastWifiTry = millis();
        Serial.println("Connecting Wi-Fi...");
        WiFi.disconnect();
        WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
      }
      vTaskDelay(pdMS_TO_TICKS(250));
      continue;
    }
    if (xQueueReceive(packets, &p, pdMS_TO_TICKS(500)) != pdTRUE) continue;
    if (!p.sos && millis() - p.receivedMs > MAX_AGE_MS) continue;

    int code = postPacket(p);
    // An SOS is retried until the server has answered for it.
    bool retry = code <= 0 || code == 429 || code >= 500;
    if (p.sos && retry) {
      xQueueSendToFront(packets, &p, 0);
      vTaskDelay(pdMS_TO_TICKS(1000));
    }
  }
}

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  tls.setCACert(ROOT_CA);        // verifies that the server is really yours

  LoRa.setPins(LORA_SS, LORA_RST, LORA_DIO0);
  while (!LoRa.begin(LORA_FREQ)) {
    Serial.println("LoRa init failed, check wiring");
    delay(1000);
  }
  LoRa.setSyncWord(LORA_SYNC_WORD);
  LoRa.enableCrc();              // the TX must call LoRa.enableCrc() too

  packets = xQueueCreate(QUEUE_LEN, sizeof(Packet));
  xTaskCreatePinnedToCore(senderTask, "sender", 12288, nullptr, 1, nullptr, 0);
  Serial.println("Gateway ready");
}

void loop() {
  int size = LoRa.parsePacket();
  if (!size) { delay(2); return; }

  Packet p = {};
  int n = 0;
  while (LoRa.available()) {
    char c = (char)LoRa.read();
    if (c != '\r' && c != '\n' && n < MAX_PACKET - 1) p.csv[n++] = c;
  }
  if (size >= MAX_PACKET || n == 0) return;
  p.receivedMs = millis();
  p.sos = isSos(p.csv);
  Serial.printf("LoRa RSSI %d: %s\n", LoRa.packetRssi(), p.csv);

  if (uxQueueSpacesAvailable(packets) == 0) {   // full: drop the oldest
    Packet old;
    if (xQueueReceive(packets, &old, 0) == pdTRUE && old.sos && !p.sos) p = old;
  }
  if (p.sos) xQueueSendToFront(packets, &p, 0);
  else xQueueSend(packets, &p, 0);
}
