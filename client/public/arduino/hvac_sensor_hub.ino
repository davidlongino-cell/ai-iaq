// ============================================================
//  AI IAQ — Arduino HVAC Sensor Hub
//  Board: Arduino UNO R4 WiFi (ABX00087)
//  Reads: CT clamp, DS18B20, DHT22, BMP280, pressure transducers
//  Sends: WiFi POST to server + BLE for phone relay
//  Config: Set via BLE from the AI IAQ app (stored in EEPROM)
//         OR hardcode in config.h for standalone use
// ============================================================

#include "config.h"
#include <WiFiS3.h>
#include <ArduinoHttpClient.h>
#include <ArduinoJson.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <DHT.h>
#include <EEPROM.h>
#include <Wire.h>
#include <Adafruit_BMP280.h>

#if ENABLE_BLE
#include <ArduinoBLE.h>
#endif

OneWire oneWire(PIN_DS18B20);
DallasTemperature ds18b20(&oneWire);
DHT dht(PIN_DHT22, DHT22);
Adafruit_BMP280 bmp280;

bool ds18b20Found = false;
bool dhtFound = false;
bool bmp280Found = false;

// Runtime config — loaded from EEPROM or config.h
struct RuntimeConfig {
  char ssid[64];
  char password[64];
  char deviceId[64];
  char serverHost[64];
  bool configured;
};

RuntimeConfig rtConfig;

struct SensorData {
  float ds18b20Temps[MAX_DS18B20];
  int ds18b20Count;
  float dhtTempF;
  float dhtHumidity;
  float ctAmps;
  float ctWatts;
  float pressure1Psi;
  float pressure2Psi;
  float supplyStaticInWC;
  bool supplyStaticValid;
  float returnStaticInWC;
  bool returnStaticValid;
  float bmpTempF;
  float bmpPressureHpa;
  float bmpAltitudeM;
  bool bmpValid;
  bool dhtValid;
  unsigned long timestamp;
};

SensorData latestData;
unsigned long lastPollMs = 0;
unsigned long lastWifiSendMs = 0;
bool wifiConnected = false;

#if ENABLE_BLE
BLEService sensorService(BLE_SERVICE_UUID);
BLECharacteristic sensorDataChar("19b10001-e8f2-537e-4f6c-d104768a1214",
  BLERead | BLENotify, 512);
BLECharacteristic configChar("19b10002-e8f2-537e-4f6c-d104768a1214",
  BLERead | BLEWrite, 512);
BLECharacteristic statusChar("19b10003-e8f2-537e-4f6c-d104768a1214",
  BLERead | BLENotify, 256);
#endif

// ============================================================
//  EEPROM Config Management
// ============================================================

void loadConfigFromEEPROM() {
  strncpy(rtConfig.ssid, WIFI_SSID, 63);
  strncpy(rtConfig.password, WIFI_PASSWORD, 63);
  strncpy(rtConfig.deviceId, DEVICE_ID, 63);
  strncpy(rtConfig.serverHost, SERVER_HOST, 63);

  uint32_t magic;
  EEPROM.get(EEPROM_MAGIC_ADDR, magic);

  if (magic == EEPROM_MAGIC_VALUE) {
    Serial.println("[config] EEPROM has saved config");
    char eeSsid[64] = {0}, eePass[64] = {0}, eeDevId[64] = {0}, eeServer[64] = {0};
    for (int i = 0; i < 64; i++) eeSsid[i] = EEPROM.read(EEPROM_SSID_ADDR + i);
    for (int i = 0; i < 64; i++) eePass[i] = EEPROM.read(EEPROM_PASS_ADDR + i);
    for (int i = 0; i < 64; i++) eeDevId[i] = EEPROM.read(EEPROM_DEVICEID_ADDR + i);
    for (int i = 0; i < 64; i++) eeServer[i] = EEPROM.read(EEPROM_SERVER_ADDR + i);
    if (strlen(WIFI_SSID) == 0 && strlen(eeSsid) > 0) strncpy(rtConfig.ssid, eeSsid, 63);
    if (strlen(WIFI_PASSWORD) == 0 && strlen(eePass) > 0) strncpy(rtConfig.password, eePass, 63);
    if (strlen(DEVICE_ID) == 0 && strlen(eeDevId) > 0) strncpy(rtConfig.deviceId, eeDevId, 63);
    if (strlen(SERVER_HOST) == 0 && strlen(eeServer) > 0) strncpy(rtConfig.serverHost, eeServer, 63);
  } else {
    Serial.println("[config] No EEPROM config found");
  }

  rtConfig.configured = strlen(rtConfig.ssid) > 0;
  Serial.println("[config] Active config:");
  Serial.print("  SSID: "); Serial.println(rtConfig.ssid);
  Serial.print("  DeviceID: "); Serial.println(rtConfig.deviceId);
  Serial.print("  Server: "); Serial.println(rtConfig.serverHost);
}

void saveConfigToEEPROM() {
  uint32_t magic = EEPROM_MAGIC_VALUE;
  EEPROM.put(EEPROM_MAGIC_ADDR, magic);
  for (int i = 0; i < 64; i++) EEPROM.write(EEPROM_SSID_ADDR + i, rtConfig.ssid[i]);
  for (int i = 0; i < 64; i++) EEPROM.write(EEPROM_PASS_ADDR + i, rtConfig.password[i]);
  for (int i = 0; i < 64; i++) EEPROM.write(EEPROM_DEVICEID_ADDR + i, rtConfig.deviceId[i]);
  for (int i = 0; i < 64; i++) EEPROM.write(EEPROM_SERVER_ADDR + i, rtConfig.serverHost[i]);
  Serial.println("[EEPROM] Config saved!");
}

void clearEEPROMConfig() {
  uint32_t zero = 0;
  EEPROM.put(EEPROM_MAGIC_ADDR, zero);
  memset(rtConfig.ssid, 0, 64);
  memset(rtConfig.password, 0, 64);
  memset(rtConfig.deviceId, 0, 64);
  memset(rtConfig.serverHost, 0, 64);
  rtConfig.configured = false;
  Serial.println("[EEPROM] Config cleared!");
}

// ============================================================
//  CT Clamp Reading (non-invasive current sensor)
// ============================================================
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
  if (rmsAmps < 0.5) rmsAmps = 0.0;
  return rmsAmps;
}

// ============================================================
//  Pressure Transducer Reading (generic 0-500 PSI)
// ============================================================
float readPressure(int pin) {
  int raw = analogRead(pin);
  float voltage = (raw / CT_ADC_RESOLUTION) * CT_VOLTAGE_REF;
  if (voltage < PRESSURE_MIN_V) return 0.0;
  if (voltage > PRESSURE_MAX_V) voltage = PRESSURE_MAX_V;
  float psi = ((voltage - PRESSURE_MIN_V) / (PRESSURE_MAX_V - PRESSURE_MIN_V))
              * (PRESSURE_MAX_PSI - PRESSURE_MIN_PSI) + PRESSURE_MIN_PSI;
  return psi;
}

// ============================================================
//  MPXV7002DP Differential Pressure (static pressure in inWC)
//  Output: 0.5V = -2kPa, 2.5V = 0kPa, 4.5V = +2kPa
//  Auto-zero: samples at startup with no pressure applied
// ============================================================
#if ENABLE_MPXV7002DP_SUPPLY || ENABLE_MPXV7002DP_RETURN

float supplyZeroOffset = 0.0;
float returnZeroOffset = 0.0;
bool staticCalibrated = false;

float readRawStaticVoltage(int pin) {
  long sum = 0;
  for (int i = 0; i < 64; i++) {
    sum += analogRead(pin);
    delayMicroseconds(100);
  }
  float avgRaw = (float)sum / 64.0;
  return (avgRaw / CT_ADC_RESOLUTION) * CT_VOLTAGE_REF;
}

float readStaticPressure(int pin, float zeroOffset) {
  float voltage = readRawStaticVoltage(pin);
  float kPa = (voltage - MPXV7002DP_V_ZERO - zeroOffset) * MPXV7002DP_KPA_PER_V;
  float inWC = kPa * KPA_TO_INWC;
  return inWC;
}

void calibrateStaticPressure() {
#if MPXV7002DP_AUTO_ZERO
  Serial.println("[CAL] Calibrating static pressure sensors (no pressure applied)...");
  float supplySum = 0;
  float returnSum = 0;
  for (int i = 0; i < MPXV7002DP_ZERO_SAMPLES; i++) {
#if ENABLE_MPXV7002DP_SUPPLY
    supplySum += readRawStaticVoltage(PIN_MPXV7002DP_SUPPLY);
#endif
#if ENABLE_MPXV7002DP_RETURN
    returnSum += readRawStaticVoltage(PIN_MPXV7002DP_RETURN);
#endif
    delay(10);
  }
#if ENABLE_MPXV7002DP_SUPPLY
  float supplyAvgV = supplySum / MPXV7002DP_ZERO_SAMPLES;
  supplyZeroOffset = supplyAvgV - MPXV7002DP_V_ZERO;
  Serial.print("[CAL] Supply zero voltage: ");
  Serial.print(supplyAvgV, 4);
  Serial.print("V  offset: ");
  Serial.print(supplyZeroOffset, 4);
  Serial.println("V");
#endif
#if ENABLE_MPXV7002DP_RETURN
  float returnAvgV = returnSum / MPXV7002DP_ZERO_SAMPLES;
  returnZeroOffset = returnAvgV - MPXV7002DP_V_ZERO;
  Serial.print("[CAL] Return zero voltage: ");
  Serial.print(returnAvgV, 4);
  Serial.print("V  offset: ");
  Serial.print(returnZeroOffset, 4);
  Serial.println("V");
#endif
  staticCalibrated = true;
  Serial.println("[CAL] Static pressure calibration complete.");
#else
  staticCalibrated = true;
#endif
}

#endif

// ============================================================
//  Read All Sensors
// ============================================================
void readAllSensors() {
  latestData.timestamp = millis();

  if (ds18b20Found) {
    ds18b20.requestTemperatures();
    latestData.ds18b20Count = min((int)ds18b20.getDeviceCount(), MAX_DS18B20);
    for (int i = 0; i < latestData.ds18b20Count; i++) {
      float tC = ds18b20.getTempCByIndex(i);
      latestData.ds18b20Temps[i] = (tC != DEVICE_DISCONNECTED_C) ? (tC * 9.0 / 5.0) + 32.0 : -999.0;
    }
  } else {
    latestData.ds18b20Count = 0;
  }

  if (dhtFound) {
    float h = dht.readHumidity();
    float tF = dht.readTemperature(true);
    if (!isnan(h) && !isnan(tF)) {
      latestData.dhtTempF = tF;
      latestData.dhtHumidity = h;
      latestData.dhtValid = true;
    } else {
      latestData.dhtValid = false;
    }
  } else {
    latestData.dhtValid = false;
  }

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

#if ENABLE_MPXV7002DP_SUPPLY
  latestData.supplyStaticInWC = readStaticPressure(PIN_MPXV7002DP_SUPPLY, supplyZeroOffset);
  latestData.supplyStaticValid = staticCalibrated;
#else
  latestData.supplyStaticInWC = 0;
  latestData.supplyStaticValid = false;
#endif

#if ENABLE_MPXV7002DP_RETURN
  latestData.returnStaticInWC = readStaticPressure(PIN_MPXV7002DP_RETURN, returnZeroOffset);
  latestData.returnStaticValid = staticCalibrated;
#else
  latestData.returnStaticInWC = 0;
  latestData.returnStaticValid = false;
#endif

  if (bmp280Found) {
    float tC = bmp280.readTemperature();
    float pHpa = bmp280.readPressure() / 100.0;
    float alt = bmp280.readAltitude(1013.25);
    if (!isnan(tC) && !isnan(pHpa)) {
      latestData.bmpTempF = (tC * 9.0 / 5.0) + 32.0;
      latestData.bmpPressureHpa = pHpa;
      latestData.bmpAltitudeM = alt;
      latestData.bmpValid = true;
    } else {
      latestData.bmpValid = false;
    }
  } else {
    latestData.bmpValid = false;
  }
}

// ============================================================
//  Build JSON Payload
// ============================================================
String buildJsonPayload() {
  JsonDocument doc;
  doc["deviceId"] = rtConfig.deviceId;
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
    sp["label"] = "Suction PSI";
    sp["psi"] = round(latestData.pressure1Psi * 10.0) / 10.0;
  }
#endif

#if ENABLE_PRESSURE_2
  {
    JsonObject sp = sensors.add<JsonObject>();
    sp["id"] = 401;
    sp["type"] = "pressure";
    sp["source"] = "transducer";
    sp["label"] = "Discharge PSI";
    sp["psi"] = round(latestData.pressure2Psi * 10.0) / 10.0;
  }
#endif

#if ENABLE_MPXV7002DP_SUPPLY
  if (latestData.supplyStaticValid) {
    JsonObject sp = sensors.add<JsonObject>();
    sp["id"] = 600;
    sp["type"] = "static_pressure";
    sp["source"] = "mpxv7002dp";
#if ENABLE_MPXV7002DP_RETURN
    sp["label"] = "Supply Static";
#else
    sp["label"] = "Total Static";
#endif
    sp["inWC"] = round(latestData.supplyStaticInWC * 1000.0) / 1000.0;
    sp["kPa"] = round((latestData.supplyStaticInWC / KPA_TO_INWC) * 1000.0) / 1000.0;
  }
#endif

#if ENABLE_MPXV7002DP_RETURN
  if (latestData.returnStaticValid) {
    JsonObject sp = sensors.add<JsonObject>();
    sp["id"] = 601;
    sp["type"] = "static_pressure";
    sp["source"] = "mpxv7002dp";
    sp["label"] = "Return Static";
    sp["inWC"] = round(latestData.returnStaticInWC * 1000.0) / 1000.0;
    sp["kPa"] = round((latestData.returnStaticInWC / KPA_TO_INWC) * 1000.0) / 1000.0;
  }
#endif

  if (latestData.bmpValid) {
    JsonObject bt = sensors.add<JsonObject>();
    bt["id"] = 500;
    bt["type"] = "temperature";
    bt["source"] = "bmp280";
    bt["label"] = "BMP280 Temp";
    bt["tF"] = round(latestData.bmpTempF * 10.0) / 10.0;
    bt["tC"] = round(((latestData.bmpTempF - 32.0) * 5.0 / 9.0) * 10.0) / 10.0;

    JsonObject bp = sensors.add<JsonObject>();
    bp["id"] = 501;
    bp["type"] = "barometric";
    bp["source"] = "bmp280";
    bp["label"] = "Barometric Pressure";
    bp["hPa"] = round(latestData.bmpPressureHpa * 10.0) / 10.0;
    bp["inHg"] = round((latestData.bmpPressureHpa * 0.02953) * 100.0) / 100.0;

    JsonObject ba = sensors.add<JsonObject>();
    ba["id"] = 502;
    ba["type"] = "altitude";
    ba["source"] = "bmp280";
    ba["label"] = "Altitude";
    ba["meters"] = round(latestData.bmpAltitudeM * 10.0) / 10.0;
    ba["feet"] = round((latestData.bmpAltitudeM * 3.28084) * 10.0) / 10.0;
  }

  String output;
  serializeJson(doc, output);
  return output;
}

// ============================================================
//  Send Data via WiFi to server
// ============================================================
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

  int statusCode = -1;
  String response = "";

  for (int attempt = 0; attempt < 2 && statusCode < 0; attempt++) {
    if (attempt > 0) {
      Serial.println("[WiFi] Retrying...");
      delay(1000);
    }
    WiFiSSLClient sslClient;
    HttpClient http(sslClient, rtConfig.serverHost, 443);
    http.setHttpResponseTimeout(10000);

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

    statusCode = http.responseStatusCode();
    if (statusCode > 0) {
      response = http.responseBody();
    }
    http.stop();
    sslClient.stop();
  }

  Serial.print("[WiFi] Response: ");
  Serial.print(statusCode);
  Serial.print(" ");
  Serial.println(response.substring(0, 100));

#if ENABLE_MPXV7002DP_SUPPLY || ENABLE_MPXV7002DP_RETURN
  if (statusCode == 200 && response.indexOf("\"recalibrate\":true") >= 0) {
    Serial.println("[WiFi] Server requested recalibration");
    calibrateStaticPressure();
  }
#endif
#endif
}

// ============================================================
//  BLE Setup, Config Handling, & Status Updates
// ============================================================
#if ENABLE_BLE

String buildStatusJson() {
  JsonDocument doc;
  doc["configured"] = rtConfig.configured;
  doc["wifi_connected"] = (WiFi.status() == WL_CONNECTED);
  doc["ssid"] = rtConfig.ssid;
  doc["device_id"] = rtConfig.deviceId;
  doc["server"] = rtConfig.serverHost;
  doc["uptime_s"] = millis() / 1000;
  doc["ds18b20_found"] = ds18b20Found;
  doc["ds18b20_count"] = latestData.ds18b20Count;
  doc["dht_found"] = dhtFound;
  doc["dht_valid"] = latestData.dhtValid;
  doc["bmp280_found"] = bmp280Found;
  doc["ct_amps"] = round(latestData.ctAmps * 100.0) / 100.0;

  if (WiFi.status() == WL_CONNECTED) {
    doc["ip"] = WiFi.localIP().toString();
    doc["rssi"] = WiFi.RSSI();
  }

  String output;
  serializeJson(doc, output);
  return output;
}

void handleBLEConfig() {
  if (!configChar.written()) return;

  String raw = String((const char*)configChar.value(), configChar.valueLength());
  Serial.print("[BLE] Config received: ");
  Serial.println(raw);

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, raw);
  if (err) {
    Serial.print("[BLE] JSON parse error: ");
    Serial.println(err.c_str());
    String errResp = "{\"error\":\"Invalid JSON\"}";
    statusChar.writeValue(errResp.c_str(), errResp.length());
    return;
  }

  const char* cmd = doc["cmd"] | "";

  if (strcmp(cmd, "configure") == 0) {
    const char* ssid = doc["ssid"] | "";
    const char* pass = doc["password"] | "";
    const char* devId = doc["device_id"] | "";
    const char* server = doc["server"] | "hvacpro.replit.app";

    if (strlen(ssid) == 0) {
      String resp = "{\"error\":\"SSID required\"}";
      statusChar.writeValue(resp.c_str(), resp.length());
      return;
    }

    strncpy(rtConfig.ssid, ssid, 63);
    strncpy(rtConfig.password, pass, 63);
    strncpy(rtConfig.deviceId, devId, 63);
    strncpy(rtConfig.serverHost, server, 63);
    rtConfig.configured = true;

    saveConfigToEEPROM();

    Serial.println("[BLE] Config saved — connecting to WiFi...");
    String resp = "{\"ok\":true,\"msg\":\"Saved. Connecting...\"}";
    statusChar.writeValue(resp.c_str(), resp.length());

    // Try connecting immediately
    WiFi.disconnect();
    delay(500);
    WiFi.begin(rtConfig.ssid, rtConfig.password);

    int attempts = 0;
    while (WiFi.status() != WL_CONNECTED && attempts < 20) {
      delay(500);
      Serial.print(".");
      attempts++;
    }

    if (WiFi.status() == WL_CONNECTED) {
      Serial.print("\n[WiFi] Connected! IP: ");
      Serial.println(WiFi.localIP());
      String ok = "{\"ok\":true,\"wifi\":true,\"ip\":\"" + WiFi.localIP().toString() + "\"}";
      statusChar.writeValue(ok.c_str(), ok.length());
    } else {
      Serial.println("\n[WiFi] Failed to connect");
      String fail = "{\"ok\":true,\"wifi\":false,\"msg\":\"WiFi failed\"}";
      statusChar.writeValue(fail.c_str(), fail.length());
    }

  } else if (strcmp(cmd, "reset") == 0) {
    clearEEPROMConfig();
    WiFi.disconnect();
    String resp = "{\"ok\":true,\"msg\":\"Config cleared\"}";
    statusChar.writeValue(resp.c_str(), resp.length());
    Serial.println("[BLE] Factory reset done");

  } else if (strcmp(cmd, "status") == 0) {
    String status = buildStatusJson();
    statusChar.writeValue(status.c_str(), status.length());
    Serial.print("[BLE] Status sent: ");
    Serial.println(status);

  } else {
    String resp = "{\"error\":\"Unknown cmd: " + String(cmd) + "\"}";
    statusChar.writeValue(resp.c_str(), resp.length());
  }
}

void setupBLE() {
  if (!BLE.begin()) {
    Serial.println("[BLE] Failed to start");
    return;
  }
  BLE.setLocalName(BLE_DEVICE_NAME);
  BLE.setAdvertisedService(sensorService);
  sensorService.addCharacteristic(sensorDataChar);
  sensorService.addCharacteristic(configChar);
  sensorService.addCharacteristic(statusChar);
  BLE.addService(sensorService);
  BLE.advertise();
  Serial.println("[BLE] Advertising as: " BLE_DEVICE_NAME);
}

void updateBLE() {
  BLE.poll();
  String payload = buildJsonPayload();
  sensorDataChar.writeValue(payload.c_str(), payload.length());
  handleBLEConfig();
}
#endif

// ============================================================
//  WiFi Connect
// ============================================================
void connectWifi() {
#if ENABLE_WIFI
  if (!rtConfig.configured || strlen(rtConfig.ssid) == 0) {
    Serial.println("[WiFi] No SSID configured — waiting for BLE provisioning");
    return;
  }

  Serial.print("[WiFi] Connecting to ");
  Serial.println(rtConfig.ssid);
  WiFi.begin(rtConfig.ssid, rtConfig.password);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 20) {
    delay(500);
    Serial.print(".");
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("\n[WiFi] Connected! IP: ");
    Serial.println(WiFi.localIP());
    wifiConnected = true;
  } else {
    Serial.println("\n[WiFi] Connection failed — will retry or use BLE");
    wifiConnected = false;
  }
#endif
}

// ============================================================
//  Serial Monitor Print
// ============================================================
void printReadings() {
  Serial.println("\n===== SENSOR READINGS =====");

  for (int i = 0; i < latestData.ds18b20Count; i++) {
    Serial.print("DS18B20 #");
    Serial.print(i);
    Serial.print(": ");
    if (latestData.ds18b20Temps[i] > -900) {
      Serial.print(latestData.ds18b20Temps[i], 1);
      Serial.println(" F");
    } else {
      Serial.println("DISCONNECTED");
    }
  }

  if (latestData.dhtValid) {
    Serial.print("DHT22 Temp: ");
    Serial.print(latestData.dhtTempF, 1);
    Serial.print(" F | Humidity: ");
    Serial.print(latestData.dhtHumidity, 1);
    Serial.println(" %");
  }

  Serial.print("CT Clamp: ");
  Serial.print(latestData.ctAmps, 2);
  Serial.print(" A (");
  Serial.print(latestData.ctWatts, 1);
  Serial.println(" W)");

#if ENABLE_PRESSURE_1
  Serial.print("Suction PSI: ");
  Serial.print(latestData.pressure1Psi, 1);
  Serial.println(" PSI");
#endif

#if ENABLE_PRESSURE_2
  Serial.print("Discharge PSI: ");
  Serial.print(latestData.pressure2Psi, 1);
  Serial.println(" PSI");
#endif

#if ENABLE_MPXV7002DP_SUPPLY
  if (latestData.supplyStaticValid) {
#if ENABLE_MPXV7002DP_RETURN
    Serial.print("Supply Static: ");
#else
    Serial.print("Total Static: ");
#endif
    Serial.print(latestData.supplyStaticInWC, 3);
    Serial.println(" inWC");
  }
#endif

#if ENABLE_MPXV7002DP_RETURN
  if (latestData.returnStaticValid) {
    Serial.print("Return Static: ");
    Serial.print(latestData.returnStaticInWC, 3);
    Serial.println(" inWC");
  }
#endif

  if (latestData.bmpValid) {
    Serial.print("BMP280 Temp: ");
    Serial.print(latestData.bmpTempF, 1);
    Serial.println(" F");
    Serial.print("Barometric: ");
    Serial.print(latestData.bmpPressureHpa, 1);
    Serial.print(" hPa (");
    Serial.print(latestData.bmpPressureHpa * 0.02953, 2);
    Serial.println(" inHg)");
    Serial.print("Altitude: ");
    Serial.print(latestData.bmpAltitudeM * 3.28084, 1);
    Serial.println(" ft");
  }

  Serial.println("===========================");
}

// ============================================================
//  Setup
// ============================================================
void setup() {
  Serial.begin(115200);
  delay(2000);
  Serial.println("\n=============================");
  Serial.println("  AI IAQ - HVAC Sensor Hub");
  Serial.println("  Arduino UNO R4 WiFi");
  Serial.println("=============================\n");

  loadConfigFromEEPROM();

  ds18b20.begin();
  if (ds18b20.getDeviceCount() > 0) {
    ds18b20Found = true;
    Serial.print("[DS18B20] DETECTED - ");
    Serial.print(ds18b20.getDeviceCount());
    Serial.println(" sensor(s)");
  } else {
    Serial.println("[DS18B20] not detected");
  }

  Serial.print("[DHT22] Probing pin D"); Serial.print(PIN_DHT22); Serial.println("...");
  dht.begin();
  delay(2000);
  float testH = dht.readHumidity();
  float testT = dht.readTemperature(true);
  Serial.print("[DHT22] Raw humidity="); Serial.print(testH); Serial.print(" tempF="); Serial.println(testT);
  if (!isnan(testH) && !isnan(testT)) {
    dhtFound = true;
    Serial.println("[DHT22] DETECTED");
  } else {
    delay(2000);
    testH = dht.readHumidity();
    testT = dht.readTemperature(true);
    Serial.print("[DHT22] Retry: humidity="); Serial.print(testH); Serial.print(" tempF="); Serial.println(testT);
    if (!isnan(testH) && !isnan(testT)) {
      dhtFound = true;
      Serial.println("[DHT22] DETECTED on retry");
    } else {
      Serial.println("[DHT22] not detected — check wiring: OUT->D4, (+)->5V, (-)->GND");
    }
  }

  if (bmp280.begin(BMP280_I2C_ADDR)) {
    bmp280Found = true;
    bmp280.setSampling(Adafruit_BMP280::MODE_NORMAL,
                       Adafruit_BMP280::SAMPLING_X2,
                       Adafruit_BMP280::SAMPLING_X16,
                       Adafruit_BMP280::FILTER_X16,
                       Adafruit_BMP280::STANDBY_MS_500);
    Serial.println("[BMP280] DETECTED at 0x76");
  } else if (bmp280.begin(0x77)) {
    bmp280Found = true;
    bmp280.setSampling(Adafruit_BMP280::MODE_NORMAL,
                       Adafruit_BMP280::SAMPLING_X2,
                       Adafruit_BMP280::SAMPLING_X16,
                       Adafruit_BMP280::FILTER_X16,
                       Adafruit_BMP280::STANDBY_MS_500);
    Serial.println("[BMP280] DETECTED at 0x77");
  } else {
    Serial.println("[BMP280] not detected");
  }

  Serial.println("\n--- Sensor Detection Summary ---");
  Serial.print("  DS18B20: "); Serial.println(ds18b20Found ? "YES" : "no");
  Serial.print("  DHT22:   "); Serial.println(dhtFound ? "YES" : "no");
  Serial.print("  BMP280:  "); Serial.println(bmp280Found ? "YES" : "no");
#if ENABLE_MPXV7002DP_SUPPLY
  Serial.println("  MPXV7002DP Supply: ENABLED (A0)");
#endif
#if ENABLE_MPXV7002DP_RETURN
  Serial.println("  MPXV7002DP Return: ENABLED (A1)");
#endif
#if ENABLE_CT_CLAMP
  Serial.println("  CT Clamp: ENABLED (A1) — 100A Split-Core CT, 240V");
#endif
  Serial.println("--------------------------------\n");

  analogReadResolution(14);

#if ENABLE_MPXV7002DP_SUPPLY || ENABLE_MPXV7002DP_RETURN
  calibrateStaticPressure();
#endif

  connectWifi();

#if ENABLE_BLE
  setupBLE();
#endif

  if (!rtConfig.configured) {
    Serial.println("\n[Setup] NO CONFIG — Open AI IAQ app and use");
    Serial.println("        'Add Monitor > Arduino Sensor Hub > Direct WiFi'");
    Serial.println("        to configure this device via Bluetooth.\n");
  } else {
    Serial.println("\n[Ready] Polling every " + String(POLL_INTERVAL_MS / 1000) + "s\n");
  }
}

// ============================================================
//  Main Loop
// ============================================================
void loop() {
  unsigned long now = millis();

  if (now - lastPollMs >= POLL_INTERVAL_MS) {
    lastPollMs = now;
    readAllSensors();
    printReadings();

#if ENABLE_WIFI
    if (rtConfig.configured) {
      sendViaWifi();
    }
#endif

#if ENABLE_BLE
    updateBLE();
#endif
  }

#if ENABLE_BLE
  BLE.poll();
#endif

#if ENABLE_WIFI
  if (rtConfig.configured && WiFi.status() != WL_CONNECTED && (now - lastWifiSendMs > 30000)) {
    lastWifiSendMs = now;
    connectWifi();
  }
#endif

  delay(10);
}
