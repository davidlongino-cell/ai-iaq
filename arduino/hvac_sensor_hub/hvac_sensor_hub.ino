// ============================================================
//  AI IAQ — Arduino HVAC Sensor Hub
//  Board: Arduino UNO R4 WiFi (ABX00087)
//  Reads: CT clamp, DS18B20, DHT22, pressure transducers
//  Sends: WiFi POST to server + BLE for phone relay
// ============================================================

#include "config.h"
#include <WiFiS3.h>
#include <ArduinoHttpClient.h>
#include <ArduinoJson.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <DHT.h>

#if ENABLE_BLE
#include <ArduinoBLE.h>
#endif

OneWire oneWire(PIN_DS18B20);
DallasTemperature ds18b20(&oneWire);
DHT dht(PIN_DHT22, DHT22);

struct SensorData {
  float ds18b20Temps[MAX_DS18B20];
  int ds18b20Count;
  float dhtTempF;
  float dhtHumidity;
  float ctAmps;
  float ctWatts;
  float pressure1Psi;
  float pressure2Psi;
  bool dhtValid;
  unsigned long timestamp;
};

SensorData latestData;
unsigned long lastPollMs = 0;
unsigned long lastWifiSendMs = 0;

#if ENABLE_BLE
BLEService sensorService(BLE_SERVICE_UUID);
BLECharacteristic sensorDataChar("19b10001-e8f2-537e-4f6c-d104768a1214",
  BLERead | BLENotify, 512);
BLECharacteristic configChar("19b10002-e8f2-537e-4f6c-d104768a1214",
  BLERead | BLEWrite, 256);
#endif

// ---- CT Clamp Reading (non-invasive current sensor) ----
float readCTClamp() {
  long sumSq = 0;
  for (int i = 0; i < CT_SAMPLES; i++) {
    int raw = analogRead(PIN_CT_CLAMP);
    float centered = raw - CT_ADC_MIDPOINT;
    sumSq += (long)(centered * centered);
  }
  float rmsAdc = sqrt((float)sumSq / CT_SAMPLES);
  float rmsVolts = (rmsAdc / CT_ADC_RESOLUTION) * CT_VOLTAGE_REF;
  float rmsAmps = (rmsVolts / CT_BURDEN_OHMS) * CT_RATIO;
  if (rmsAmps < 0.15) rmsAmps = 0.0;
  return rmsAmps;
}

// ---- Pressure Transducer Reading ----
float readPressure(int pin) {
  int raw = analogRead(pin);
  float voltage = (raw / CT_ADC_RESOLUTION) * CT_VOLTAGE_REF;
  if (voltage < PRESSURE_MIN_V) return 0.0;
  if (voltage > PRESSURE_MAX_V) voltage = PRESSURE_MAX_V;
  float psi = ((voltage - PRESSURE_MIN_V) / (PRESSURE_MAX_V - PRESSURE_MIN_V))
              * (PRESSURE_MAX_PSI - PRESSURE_MIN_PSI) + PRESSURE_MIN_PSI;
  return psi;
}

// ---- Read All Sensors ----
void readAllSensors() {
  latestData.timestamp = millis();

#if ENABLE_DS18B20
  ds18b20.requestTemperatures();
  latestData.ds18b20Count = min((int)ds18b20.getDeviceCount(), MAX_DS18B20);
  for (int i = 0; i < latestData.ds18b20Count; i++) {
    float tC = ds18b20.getTempCByIndex(i);
    latestData.ds18b20Temps[i] = (tC != DEVICE_DISCONNECTED_C) ? (tC * 9.0 / 5.0) + 32.0 : -999.0;
  }
#else
  latestData.ds18b20Count = 0;
#endif

#if ENABLE_DHT22
  float h = dht.readHumidity();
  float tF = dht.readTemperature(true);
  if (!isnan(h) && !isnan(tF)) {
    latestData.dhtTempF = tF;
    latestData.dhtHumidity = h;
    latestData.dhtValid = true;
  } else {
    latestData.dhtValid = false;
  }
#else
  latestData.dhtValid = false;
#endif

#if ENABLE_CT_CLAMP
  latestData.ctAmps = readCTClamp();
  latestData.ctWatts = latestData.ctAmps * MAINS_VOLTAGE;
#else
  latestData.ctAmps = 0;
  latestData.ctWatts = 0;
#endif

#if ENABLE_PRESSURE_1
  latestData.pressure1Psi = readPressure(PIN_PRESSURE_1);
#else
  latestData.pressure1Psi = 0;
#endif

#if ENABLE_PRESSURE_2
  latestData.pressure2Psi = readPressure(PIN_PRESSURE_2);
#else
  latestData.pressure2Psi = 0;
#endif
}

// ---- Build JSON Payload ----
String buildJsonPayload() {
  JsonDocument doc;
  doc["deviceId"] = DEVICE_ID;
  doc["deviceType"] = "arduino_r4";

  JsonObject ct = doc["ctClamp"].to<JsonObject>();
  ct["amps"] = round(latestData.ctAmps * 100.0) / 100.0;
  ct["watts"] = round(latestData.ctWatts * 10.0) / 10.0;

  JsonArray sensors = doc["sensors"].to<JsonArray>();
  int sensorId = 0;

  for (int i = 0; i < latestData.ds18b20Count; i++) {
    if (latestData.ds18b20Temps[i] > -900) {
      JsonObject s = sensors.add<JsonObject>();
      s["id"] = sensorId++;
      s["type"] = "temperature";
      s["source"] = "ds18b20";
      s["label"] = String("DS18B20 #") + String(i);
      s["tF"] = round(latestData.ds18b20Temps[i] * 10.0) / 10.0;
      s["tC"] = round(((latestData.ds18b20Temps[i] - 32.0) * 5.0 / 9.0) * 10.0) / 10.0;
    }
  }

  if (latestData.dhtValid) {
    JsonObject st = sensors.add<JsonObject>();
    st["id"] = 200;
    st["type"] = "temperature";
    st["source"] = "dht22";
    st["label"] = "DHT22 Temp";
    st["tF"] = round(latestData.dhtTempF * 10.0) / 10.0;
    st["tC"] = round(((latestData.dhtTempF - 32.0) * 5.0 / 9.0) * 10.0) / 10.0;

    JsonObject sh = sensors.add<JsonObject>();
    sh["id"] = 300;
    sh["type"] = "humidity";
    sh["source"] = "dht22";
    sh["label"] = "DHT22 Humidity";
    sh["rh"] = round(latestData.dhtHumidity * 10.0) / 10.0;
  }

#if ENABLE_PRESSURE_1
  {
    JsonObject sp = sensors.add<JsonObject>();
    sp["id"] = 400;
    sp["type"] = "pressure";
    sp["source"] = "transducer";
    sp["label"] = "Pressure 1";
    sp["psi"] = round(latestData.pressure1Psi * 10.0) / 10.0;
  }
#endif

#if ENABLE_PRESSURE_2
  {
    JsonObject sp = sensors.add<JsonObject>();
    sp["id"] = 401;
    sp["type"] = "pressure";
    sp["source"] = "transducer";
    sp["label"] = "Pressure 2";
    sp["psi"] = round(latestData.pressure2Psi * 10.0) / 10.0;
  }
#endif

  String output;
  serializeJson(doc, output);
  return output;
}

// ---- Send Data via WiFi ----
void sendViaWifi() {
#if ENABLE_WIFI
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[WiFi] Not connected, skipping send");
    return;
  }

  String payload = buildJsonPayload();
  Serial.print("[WiFi] Sending ");
  Serial.print(payload.length());
  Serial.println(" bytes");

  WiFiSSLClient sslClient;
  HttpClient http(sslClient, "hvacpro.replit.app", 443);

  http.beginRequest();
  http.post("/api/arduino/readings");
  http.sendHeader("Content-Type", "application/json");
  http.sendHeader("Content-Length", payload.length());
  if (strlen(API_KEY) > 0) {
    http.sendHeader("X-API-Key", API_KEY);
  }
  http.beginBody();
  http.print(payload);
  http.endRequest();

  int statusCode = http.responseStatusCode();
  String response = http.responseBody();
  Serial.print("[WiFi] Response: ");
  Serial.print(statusCode);
  Serial.print(" ");
  Serial.println(response.substring(0, 100));
#endif
}

// ---- BLE Setup & Update ----
#if ENABLE_BLE
void setupBLE() {
  if (!BLE.begin()) {
    Serial.println("[BLE] Failed to start");
    return;
  }
  BLE.setLocalName(BLE_DEVICE_NAME);
  BLE.setAdvertisedService(sensorService);
  sensorService.addCharacteristic(sensorDataChar);
  sensorService.addCharacteristic(configChar);
  BLE.addService(sensorService);
  BLE.advertise();
  Serial.println("[BLE] Advertising as: " BLE_DEVICE_NAME);
}

void updateBLE() {
  BLE.poll();
  String payload = buildJsonPayload();
  sensorDataChar.writeValue(payload.c_str(), payload.length());

  if (configChar.written()) {
    String newConfig = String((const char*)configChar.value(), configChar.valueLength());
    Serial.print("[BLE] Config received: ");
    Serial.println(newConfig);
  }
}
#endif

// ---- WiFi Connect ----
void connectWifi() {
#if ENABLE_WIFI
  Serial.print("[WiFi] Connecting to ");
  Serial.println(WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 20) {
    delay(500);
    Serial.print(".");
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("\n[WiFi] Connected! IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("\n[WiFi] Connection failed — will use BLE only");
  }
#endif
}

// ---- Serial Monitor Print ----
void printReadings() {
  Serial.println("\n===== SENSOR READINGS =====");

  for (int i = 0; i < latestData.ds18b20Count; i++) {
    Serial.print("DS18B20 #");
    Serial.print(i);
    Serial.print(": ");
    if (latestData.ds18b20Temps[i] > -900) {
      Serial.print(latestData.ds18b20Temps[i], 1);
      Serial.println(" °F");
    } else {
      Serial.println("DISCONNECTED");
    }
  }

  if (latestData.dhtValid) {
    Serial.print("DHT22 Temp: ");
    Serial.print(latestData.dhtTempF, 1);
    Serial.print(" °F | Humidity: ");
    Serial.print(latestData.dhtHumidity, 1);
    Serial.println(" %");
  }

  Serial.print("CT Clamp: ");
  Serial.print(latestData.ctAmps, 2);
  Serial.print(" A (");
  Serial.print(latestData.ctWatts, 1);
  Serial.println(" W)");

#if ENABLE_PRESSURE_1
  Serial.print("Pressure 1: ");
  Serial.print(latestData.pressure1Psi, 1);
  Serial.println(" PSI");
#endif

#if ENABLE_PRESSURE_2
  Serial.print("Pressure 2: ");
  Serial.print(latestData.pressure2Psi, 1);
  Serial.println(" PSI");
#endif

  Serial.println("===========================");
}

// ---- Setup ----
void setup() {
  Serial.begin(115200);
  delay(2000);
  Serial.println("\n=============================");
  Serial.println("  AI IAQ — HVAC Sensor Hub");
  Serial.println("  Arduino UNO R4 WiFi");
  Serial.println("=============================\n");

#if ENABLE_DS18B20
  ds18b20.begin();
  Serial.print("[DS18B20] Found ");
  Serial.print(ds18b20.getDeviceCount());
  Serial.println(" sensor(s)");
#endif

#if ENABLE_DHT22
  dht.begin();
  Serial.println("[DHT22] Initialized");
#endif

  analogReadResolution(12);

  connectWifi();

#if ENABLE_BLE
  setupBLE();
#endif

  Serial.println("\n[Ready] Polling every " + String(POLL_INTERVAL_MS / 1000) + "s\n");
}

// ---- Main Loop ----
void loop() {
  unsigned long now = millis();

  if (now - lastPollMs >= POLL_INTERVAL_MS) {
    lastPollMs = now;
    readAllSensors();
    printReadings();

#if ENABLE_WIFI
    sendViaWifi();
#endif

#if ENABLE_BLE
    updateBLE();
#endif
  }

#if ENABLE_BLE
  BLE.poll();
#endif

#if ENABLE_WIFI
  if (WiFi.status() != WL_CONNECTED && (now - lastWifiSendMs > 30000)) {
    lastWifiSendMs = now;
    connectWifi();
  }
#endif

  delay(10);
}
