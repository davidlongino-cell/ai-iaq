/*
 * AI IAQ - ESP32 CYD Smart Thermostat + IAQ Monitor
 * 
 * Touchscreen thermostat with WiFi connectivity to the HVAC Pro server.
 * Supports heat/cool/auto/off modes, fan on/auto, and remote control.
 * SDS011 PM2.5/PM10 air quality sensor via Serial2.
 * 
 * Hardware: ESP32-2432S028 (CYD) — ILI9341 + XPT2046
 *           SDS011 PM2.5 sensor on Serial2 (GPIO 22 RX, GPIO 27 TX) via P3 connector
 * 
 * Libraries required:
 *   - TFT_eSPI by Bodmer
 *   - XPT2046_Touchscreen by Paul Stoffregen
 *   - ArduinoJson by Benoit Blanchon
 *   - DHT sensor library by Adafruit (for DHT22 room sensor)
 *
 * TFT_eSPI User_Setup.h — REPLACE ENTIRE FILE with this:
 *
 *     #define ST7789_DRIVER
 *     #define TFT_WIDTH  240
 *     #define TFT_HEIGHT 320
 *     #define TFT_MISO   12
 *     #define TFT_MOSI   13
 *     #define TFT_SCLK   14
 *     #define TFT_CS     15
 *     #define TFT_DC      2
 *     #define TFT_RST    -1
 *     #define TFT_BL     21
 *     #define TFT_BACKLIGHT_ON HIGH
 *     #define TFT_INVERSION_ON
 *     #define SPI_FREQUENCY       55000000
 *     #define SPI_READ_FREQUENCY  20000000
 *     #define SPI_TOUCH_FREQUENCY  2500000
 *     #define TOUCH_CS    33
 *     #define LOAD_GLCD
 *     #define LOAD_FONT2
 *     #define LOAD_FONT4
 *     #define LOAD_FONT6
 *     #define LOAD_FONT7
 *     #define LOAD_FONT8
 *     #define LOAD_GFXFF
 *     #define SMOOTH_FONT
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <TFT_eSPI.h>
#include <XPT2046_Touchscreen.h>
#include <Preferences.h>
#include <SPI.h>
#include <math.h>

const char* SERVER_HOST = "hvacpro.replit.app";

TFT_eSPI tft = TFT_eSPI();
Preferences prefs;

#define TOUCH_SPI_CLK   25
#define TOUCH_SPI_MISO  39
#define TOUCH_SPI_MOSI  32
#define TOUCH_CS_PIN    33
#define TOUCH_IRQ_PIN   36

SPIClass touchSPI(VSPI);
XPT2046_Touchscreen ts(TOUCH_CS_PIN, TOUCH_IRQ_PIN);

#define SDS011_RX_PIN  22
#define SDS011_TX_PIN  27

#define BG_DARK       0x0861
#define BG_CARD       0x1082
#define CARD_BORDER   0x2104
#define TEXT_WHITE    0xFFFF
#define TEXT_DIM      0x7BEF
#define TEXT_LABEL    0x6B6D
#define BLUE_ACCENT   0x3B9F
#define RED_ACCENT    0xF800
#define GREEN_OK      0x07E0
#define AMBER_WARN    0xFD20
#define CYAN_ACCENT   0x07FF
#define ORANGE_HEAT   0xFC00
#define BLUE_COOL     0x3B9F
#define KEY_BG        0x2945
#define KEY_TOP       0x4A69
#define KEY_SHADOW    0x0841
#define KEY_PRESSED   0x1082
#define KEY_PRESS_TOP 0x2104
#define INPUT_BG      0x18E3
#define INPUT_BORDER  0x3B9F
#define PURPLE_AQI    0x780F

#define TS_MINX  200
#define TS_MAXX  3800
#define TS_MINY  200
#define TS_MAXY  3800

enum SystemMode { MODE_OFF, MODE_HEAT, MODE_COOL, MODE_AUTO };
enum FanMode    { FAN_AUTO, FAN_ON };
enum RunState   { STATE_IDLE, STATE_HEATING, STATE_COOLING, STATE_FAN_ONLY };

struct ThermostatState {
  float currentTemp    = 72.0;
  float currentHumidity = 45.0;
  float setpointHeat   = 70.0;
  float setpointCool   = 75.0;
  float setpoint       = 72.0;
  SystemMode sysMode   = MODE_COOL;
  FanMode fanMode      = FAN_AUTO;
  RunState runState    = STATE_IDLE;
  bool wifiConnected   = false;
  bool sensorOk        = true;
  float deadband       = 1.0;
  unsigned long lastRunChange = 0;
  unsigned long minRunTime    = 300000;
  unsigned long minOffTime    = 300000;
  bool outputHeat      = false;
  bool outputCool      = false;
  bool outputFan       = false;
  bool outputAux       = false;
  float outdoorTemp    = 0.0;
  bool hasOutdoorTemp  = false;
};

ThermostatState tstat;

struct IAQData {
  float pm25       = -1.0;
  float pm10       = -1.0;
  bool  sensorOk   = false;
  unsigned long lastRead = 0;
  unsigned long lastSend = 0;
};

IAQData iaq;

#define MAX_INPUT 64

enum Screen { 
  SCREEN_WIFI_SETUP, 
  SCREEN_MAIN, 
  SCREEN_MODE_SELECT,
  SCREEN_FAN_SELECT,
  SCREEN_IAQ,
  SCREEN_SCHEDULE,
  SCREEN_SETTINGS 
};
Screen currentScreen = SCREEN_MAIN;

char savedSSID[MAX_INPUT]     = "";
char savedPassword[MAX_INPUT] = "";
char savedDeviceId[MAX_INPUT] = "";
char inputBuffer[MAX_INPUT]   = "";
int  inputPos       = 0;
bool enteringSSID   = true;
bool shiftOn        = false;
bool showingSymbols = false;

unsigned long lastTouchTime    = 0;
unsigned long lastTempRead     = 0;
unsigned long lastServerSync   = 0;
unsigned long lastDisplayUpdate = 0;
unsigned long screenDimTime    = 30000;
bool screenDimmed              = false;
float prevDisplayTemp          = -999;
float prevDisplayHumidity      = -999;
float prevDisplaySetpoint      = -999;
float prevDisplayPM25          = -999;
float prevDisplayPM10          = -999;
float prevDisplayOutdoor       = -999;
float prevIAQPM25              = -999;
float prevIAQPM10              = -999;
bool  prevWifiConnected        = false;
bool  prevSensorOk             = false;
bool  prevIAQSensorOk          = false;
bool  prevHasOutdoorTemp       = false;
float prevIAQTemp              = -999;
float prevIAQHumidity          = -999;
int prevSysMode                = -1;
int prevFanMode                = -1;
int prevRunState               = -1;

const int KB_START_Y = 84;
const int KB_KEY_W   = 29;
const int KB_KEY_H   = 34;
const int KB_GAP     = 3;
const int KB_BOTTOM_Y = KB_START_Y + 3 * (KB_KEY_H + KB_GAP);

float readRoomTemp() {
  static float simTemp = 72.0;
  simTemp += (random(-10, 11)) * 0.01;
  if (simTemp < 60) simTemp = 60;
  if (simTemp > 90) simTemp = 90;
  return simTemp;
}

float readRoomHumidity() {
  static float simHum = 45.0;
  simHum += (random(-5, 6)) * 0.1;
  if (simHum < 20) simHum = 20;
  if (simHum > 80) simHum = 80;
  return simHum;
}

bool readSDS011() {
  uint8_t buf[10];
  int idx = 0;
  unsigned long start = millis();
  
  while (Serial2.available()) Serial2.read();
  
  while (millis() - start < 2000) {
    if (Serial2.available()) {
      uint8_t b = Serial2.read();
      if (idx == 0 && b != 0xAA) continue;
      buf[idx++] = b;
      if (idx == 10) {
        if (buf[0] == 0xAA && buf[1] == 0xC0 && buf[9] == 0xAB) {
          uint8_t checksum = 0;
          for (int i = 2; i <= 7; i++) checksum += buf[i];
          if (checksum == buf[8]) {
            iaq.pm25 = ((buf[3] << 8) | buf[2]) / 10.0;
            iaq.pm10 = ((buf[5] << 8) | buf[4]) / 10.0;
            iaq.sensorOk = true;
            iaq.lastRead = millis();
            return true;
          }
        }
        idx = 0;
      }
    }
  }
  return false;
}

const char* getAQILevel(float pm25) {
  if (pm25 < 0) return "N/A";
  if (pm25 <= 12.0) return "Good";
  if (pm25 <= 35.4) return "Moderate";
  if (pm25 <= 55.4) return "Unhealthy*";
  if (pm25 <= 150.4) return "Unhealthy";
  if (pm25 <= 250.4) return "Very Bad";
  return "Hazardous";
}

uint16_t getAQIColor(float pm25) {
  if (pm25 < 0) return TEXT_DIM;
  if (pm25 <= 12.0) return GREEN_OK;
  if (pm25 <= 35.4) return AMBER_WARN;
  if (pm25 <= 55.4) return ORANGE_HEAT;
  if (pm25 <= 150.4) return RED_ACCENT;
  return PURPLE_AQI;
}

bool getTouchPoint(int &x, int &y) {
  if (!ts.touched()) return false;
  TS_Point p = ts.getPoint();
  x = map(p.x, TS_MINX, TS_MAXX, 320, 0);
  y = map(p.y, TS_MINY, TS_MAXY, 240, 0);
  x = constrain(x, 0, 319);
  y = constrain(y, 0, 239);
  return true;
}

bool inRect(int tx, int ty, int rx, int ry, int rw, int rh) {
  return tx >= rx && tx < rx + rw && ty >= ry && ty < ry + rh;
}

void drawKey(int x, int y, int w, int h, const char* label, bool highlight = false, uint16_t accentColor = 0) {
  uint16_t bgCol = highlight ? KEY_PRESSED : KEY_BG;
  uint16_t topCol = highlight ? KEY_PRESS_TOP : KEY_TOP;
  uint16_t borderCol = accentColor != 0 ? accentColor : CARD_BORDER;

  tft.fillRoundRect(x, y + 2, w, h, 6, KEY_SHADOW);
  tft.fillRoundRect(x, y, w, h - 2, 6, bgCol);
  tft.fillRoundRect(x + 1, y + 1, w - 2, 2, 4, topCol);
  tft.drawRoundRect(x, y, w, h - 2, 6, borderCol);

  tft.setTextColor(accentColor != 0 ? accentColor : TEXT_WHITE);
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(strlen(label) > 2 ? 1 : 2);
  tft.drawString(label, x + w/2, y + (h - 2)/2);
}

void drawWiFiInputField() {
  tft.fillRoundRect(4, 40, 312, 24, 6, INPUT_BG);
  tft.drawRoundRect(4, 40, 312, 24, 6, INPUT_BORDER);
  tft.setTextColor(TEXT_WHITE);
  tft.setTextDatum(ML_DATUM);
  tft.setTextSize(2);
  String display = String(inputBuffer);
  if (display.length() > 23) display = display.substring(display.length() - 23);
  tft.drawString(display, 10, 52);

  int cursorX = 10 + tft.textWidth(display);
  if (cursorX > 306) cursorX = 306;
  tft.fillRect(cursorX, 44, 2, 16, CYAN_ACCENT);

  tft.fillRect(0, 64, 320, 8, BG_DARK);
  if (!enteringSSID) {
    tft.setTextColor(TEXT_DIM);
    tft.setTextDatum(TC_DATUM);
    tft.setTextSize(1);
    tft.drawString("Network: " + String(savedSSID), 160, 65);
  }
}

void drawKeyboard() {
  const char* row1 = showingSymbols ? "1234567890" : (shiftOn ? "QWERTYUIOP" : "qwertyuiop");
  const char* row2 = showingSymbols ? "!@#$%^&*()" : (shiftOn ? "ASDFGHJKL"  : "asdfghjkl");
  const char* row3 = showingSymbols ? "-_=+[]{}\\|" : (shiftOn ? "ZXCVBNM"    : "zxcvbnm");

  tft.fillRoundRect(0, 70, 320, 170, 0, BG_CARD);
  tft.drawFastHLine(0, 70, 320, CARD_BORDER);
  tft.setTextDatum(ML_DATUM);
  tft.setTextSize(1);
  tft.setTextColor(TEXT_LABEL);
  tft.fillRect(6, 72, 308, 10, BG_CARD);
  tft.drawString(showingSymbols ? "Symbols keyboard" : "Letters keyboard", 8, 77);
  tft.setTextDatum(MR_DATUM);
  tft.drawString(shiftOn ? "Shift ON" : "Shift off", 312, 77);

  for (int i = 0; i < 10; i++) {
    char c[2] = { row1[i], 0 };
    drawKey(1 + i * (KB_KEY_W + KB_GAP), KB_START_Y, KB_KEY_W, KB_KEY_H, c);
  }
  int r2len = strlen(row2);
  int r2x = (320 - (r2len * KB_KEY_W + (r2len - 1) * KB_GAP)) / 2;
  for (int i = 0; i < r2len; i++) {
    char c[2] = { row2[i], 0 };
    drawKey(r2x + i * (KB_KEY_W + KB_GAP), KB_START_Y + KB_KEY_H + KB_GAP, KB_KEY_W, KB_KEY_H, c);
  }
  int r3len = strlen(row3);
  int r3x = (320 - (r3len * KB_KEY_W + (r3len - 1) * KB_GAP)) / 2;
  for (int i = 0; i < r3len; i++) {
    char c[2] = { row3[i], 0 };
    drawKey(r3x + i * (KB_KEY_W + KB_GAP), KB_START_Y + 2*(KB_KEY_H + KB_GAP), KB_KEY_W, KB_KEY_H, c);
  }

  drawKey(1, KB_BOTTOM_Y, 58, KB_KEY_H, shiftOn ? "Shift" : "SHIFT", shiftOn, CYAN_ACCENT);
  drawKey(62, KB_BOTTOM_Y, 58, KB_KEY_H, showingSymbols ? "ABC" : "!@#", false, AMBER_WARN);
  drawKey(123, KB_BOTTOM_Y, 100, KB_KEY_H, "SPACE");
  drawKey(226, KB_BOTTOM_Y, 44, KB_KEY_H, "<-", false, RED_ACCENT);
  drawKey(273, KB_BOTTOM_Y, 46, KB_KEY_H, "OK", false, GREEN_OK);
}

void drawWiFiSetup() {
  tft.fillScreen(BG_DARK);

  tft.fillRoundRect(0, 0, 320, 24, 0, BG_CARD);
  tft.setTextColor(CYAN_ACCENT);
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(2);
  tft.drawString("WiFi Setup", 160, 12);

  tft.setTextSize(1);
  tft.setTextColor(TEXT_LABEL);
  tft.setTextDatum(TC_DATUM);
  tft.drawString(enteringSSID ? "Enter WiFi Network Name:" : "Enter WiFi Password:", 160, 28);

  drawWiFiInputField();

  drawKeyboard();
}

void handleWiFiTouch(int tx, int ty) {
  const char* row1 = showingSymbols ? "1234567890" : (shiftOn ? "QWERTYUIOP" : "qwertyuiop");
  const char* row2 = showingSymbols ? "!@#$%^&*()" : (shiftOn ? "ASDFGHJKL"  : "asdfghjkl");
  const char* row3 = showingSymbols ? "-_=+[]{}\\|" : (shiftOn ? "ZXCVBNM"    : "zxcvbnm");

  for (int i = 0; i < 10; i++) {
    if (inRect(tx, ty, 1 + i*(KB_KEY_W + KB_GAP), KB_START_Y, KB_KEY_W, KB_KEY_H)) {
      if (inputPos < MAX_INPUT - 1) { inputBuffer[inputPos++] = row1[i]; inputBuffer[inputPos] = 0; }
      drawWiFiInputField(); return;
    }
  }
  int r2len = strlen(row2);
  int r2x = (320 - (r2len * KB_KEY_W + (r2len - 1) * KB_GAP)) / 2;
  for (int i = 0; i < r2len; i++) {
    if (inRect(tx, ty, r2x + i*(KB_KEY_W + KB_GAP), KB_START_Y + KB_KEY_H + KB_GAP, KB_KEY_W, KB_KEY_H)) {
      if (inputPos < MAX_INPUT - 1) { inputBuffer[inputPos++] = row2[i]; inputBuffer[inputPos] = 0; }
      drawWiFiInputField(); return;
    }
  }
  int r3len = strlen(row3);
  int r3x = (320 - (r3len * KB_KEY_W + (r3len - 1) * KB_GAP)) / 2;
  for (int i = 0; i < r3len; i++) {
    if (inRect(tx, ty, r3x + i*(KB_KEY_W + KB_GAP), KB_START_Y + 2*(KB_KEY_H + KB_GAP), KB_KEY_W, KB_KEY_H)) {
      if (inputPos < MAX_INPUT - 1) { inputBuffer[inputPos++] = row3[i]; inputBuffer[inputPos] = 0; }
      drawWiFiInputField(); return;
    }
  }

  if (inRect(tx, ty, 1, KB_BOTTOM_Y, 58, KB_KEY_H)) { shiftOn = !shiftOn; drawKeyboard(); return; }
  if (inRect(tx, ty, 62, KB_BOTTOM_Y, 58, KB_KEY_H)) { showingSymbols = !showingSymbols; drawKeyboard(); return; }
  if (inRect(tx, ty, 123, KB_BOTTOM_Y, 100, KB_KEY_H)) {
    if (inputPos < MAX_INPUT - 1) { inputBuffer[inputPos++] = ' '; inputBuffer[inputPos] = 0; }
    drawWiFiInputField(); return;
  }
  if (inRect(tx, ty, 226, KB_BOTTOM_Y, 44, KB_KEY_H)) {
    if (inputPos > 0) { inputBuffer[--inputPos] = 0; }
    drawWiFiInputField(); return;
  }
  if (inRect(tx, ty, 273, KB_BOTTOM_Y, 46, KB_KEY_H)) {
    if (enteringSSID) {
      strncpy(savedSSID, inputBuffer, MAX_INPUT);
      inputBuffer[0] = 0; inputPos = 0;
      enteringSSID = false;
      drawWiFiSetup();
    } else {
      strncpy(savedPassword, inputBuffer, MAX_INPUT);
      inputBuffer[0] = 0; inputPos = 0;
      prefs.begin("tstat", false);
      prefs.putString("ssid", savedSSID);
      prefs.putString("pass", savedPassword);
      prefs.end();
      connectWiFi();
      currentScreen = SCREEN_MAIN;
      drawMainScreen(true);
    }
    return;
  }
}

void connectWiFi() {
  if (strlen(savedSSID) == 0) return;
  
  tft.fillScreen(BG_DARK);
  tft.setTextColor(CYAN_ACCENT);
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(2);
  tft.drawString("Connecting...", 160, 100);
  tft.setTextSize(1);
  tft.setTextColor(TEXT_DIM);
  tft.drawString(String(savedSSID), 160, 130);

  WiFi.mode(WIFI_STA);
  WiFi.begin(savedSSID, savedPassword);
  
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    attempts++;
    tft.fillCircle(120 - 20 + (attempts % 5) * 10, 200, 3, CYAN_ACCENT);
  }
  
  tstat.wifiConnected = (WiFi.status() == WL_CONNECTED);
}

void drawRoundedCard(int x, int y, int w, int h) {
  tft.fillRoundRect(x, y, w, h, 8, BG_CARD);
  tft.drawRoundRect(x, y, w, h, 8, CARD_BORDER);
  tft.drawRoundRect(x + 1, y + 1, w - 2, h - 2, 8, KEY_TOP);
}

void drawMainScreen(bool fullRedraw) {
  float displaySetpoint = tstat.setpoint;
  if (tstat.sysMode == MODE_HEAT) displaySetpoint = tstat.setpointHeat;
  else if (tstat.sysMode == MODE_COOL) displaySetpoint = tstat.setpointCool;

  int displayTempI = (int)roundf(tstat.currentTemp);
  int displayHumI = (int)roundf(tstat.currentHumidity);
  int displaySetI = (int)roundf(displaySetpoint);
  int displayPM25I = (iaq.sensorOk && iaq.pm25 >= 0) ? (int)roundf(iaq.pm25) : -1;
  int displayPM10I = (iaq.sensorOk && iaq.pm10 >= 0) ? (int)roundf(iaq.pm10) : -1;
  int displayOutI = tstat.hasOutdoorTemp ? (int)roundf(tstat.outdoorTemp) : -999;

  bool modeChanged = prevSysMode != (int)tstat.sysMode;
  bool fanChanged = prevFanMode != (int)tstat.fanMode;
  bool runChanged = prevRunState != (int)tstat.runState;
  bool wifiChanged = prevWifiConnected != tstat.wifiConnected;
  bool tempChanged = ((int)prevDisplayTemp) != displayTempI;
  bool humChanged = ((int)prevDisplayHumidity) != displayHumI;
  bool setChanged = ((int)prevDisplaySetpoint) != displaySetI;
  bool pm25Changed = ((int)prevDisplayPM25) != displayPM25I;
  bool pm10Changed = ((int)prevDisplayPM10) != displayPM10I;
  bool sensorChanged = prevSensorOk != tstat.sensorOk;
  bool outChanged = prevHasOutdoorTemp != tstat.hasOutdoorTemp || ((int)prevDisplayOutdoor) != displayOutI;

  if (fullRedraw) {
    tft.fillScreen(BG_DARK);
    tft.fillRect(0, 0, 320, 20, BG_CARD);
    tft.drawFastHLine(0, 20, 320, CARD_BORDER);
    tft.setTextColor(TEXT_DIM);
    tft.setTextDatum(ML_DATUM);
    tft.setTextSize(1);
    tft.drawString("AI IAQ Thermostat", 8, 10);

    drawRoundedCard(5, 24, 155, 90);
    drawRoundedCard(165, 24, 150, 90);

    tft.fillRoundRect(172, 30, 40, 34, 6, BLUE_COOL);
    tft.drawRoundRect(172, 30, 40, 34, 6, CARD_BORDER);
    tft.setTextColor(TEXT_WHITE);
    tft.setTextDatum(MC_DATUM);
    tft.setTextSize(3);
    tft.drawString("-", 192, 45);

    tft.fillRoundRect(276, 30, 40, 34, 6, ORANGE_HEAT);
    tft.drawRoundRect(276, 30, 40, 34, 6, CARD_BORDER);
    tft.setTextColor(TEXT_WHITE);
    tft.setTextDatum(MC_DATUM);
    tft.setTextSize(3);
    tft.drawString("+", 296, 45);

    int btnY = 120;
    int btnH = 28;
    int btnW = 72;
    int btnGap = 8;
    int totalW = 4 * btnW + 3 * btnGap;
    int btnX = (320 - totalW) / 2;
    drawRoundedCard(btnX, btnY, btnW, btnH);
    drawRoundedCard(btnX + btnW + btnGap, btnY, btnW, btnH);
    drawRoundedCard(btnX + 2*(btnW + btnGap), btnY, btnW, btnH);
    drawRoundedCard(btnX + 3*(btnW + btnGap), btnY, btnW, btnH);

    tft.setTextDatum(MC_DATUM);
    tft.setTextSize(1);
    tft.setTextColor(TEXT_LABEL);
    tft.drawString("Air", btnX + 2*(btnW + btnGap) + btnW/2, btnY + 20);
    tft.drawString("Settings", btnX + 3*(btnW + btnGap) + btnW/2, btnY + 14);
  }

  if (fullRedraw || wifiChanged) {
    tft.fillRect(252, 2, 66, 16, BG_CARD);
    tft.setTextDatum(MR_DATUM);
    tft.setTextSize(1);
    if (tstat.wifiConnected) {
      tft.setTextColor(GREEN_OK);
      tft.drawString("WiFi", 315, 10);
    } else {
      tft.setTextColor(RED_ACCENT);
      tft.drawString("No WiFi", 315, 10);
    }
  }

  const char* modeStr;
  uint16_t modeColor;
  switch (tstat.sysMode) {
    case MODE_HEAT: modeStr = "HEATING MODE"; modeColor = ORANGE_HEAT; break;
    case MODE_COOL: modeStr = "COOLING MODE"; modeColor = BLUE_COOL; break;
    case MODE_AUTO: modeStr = "AUTO MODE";    modeColor = GREEN_OK; break;
    default:        modeStr = "SYSTEM OFF";   modeColor = TEXT_DIM; break;
  }

  if (fullRedraw || modeChanged) {
    tft.setTextDatum(TC_DATUM);
    tft.setTextSize(1);
    tft.fillRect(10, 27, 145, 12, BG_CARD);
    tft.setTextColor(modeColor);
    tft.drawString(modeStr, 82, 28);
  }

  if (fullRedraw || tempChanged || runChanged || sensorChanged) {
    tft.setTextDatum(MC_DATUM);
    tft.fillRect(20, 40, 130, 40, BG_CARD);
    if (tstat.sensorOk) {
      tft.setTextSize(1);
      tft.setFreeFont(&FreeSansBold24pt7b);
      uint16_t tempColor = TEXT_WHITE;
      if (tstat.runState == STATE_HEATING) tempColor = ORANGE_HEAT;
      else if (tstat.runState == STATE_COOLING) tempColor = BLUE_COOL;
      tft.setTextColor(tempColor);
      char tempBuf[8];
      snprintf(tempBuf, sizeof(tempBuf), "%d", displayTempI);
      tft.drawString(tempBuf, 72, 64);
      tft.setFreeFont(NULL);
      tft.setTextSize(1);
      tft.setTextColor(TEXT_DIM);
      tft.drawString("\xB0""F", 115, 50);
    } else {
      tft.setTextSize(3);
      tft.setTextColor(RED_ACCENT);
      tft.drawString("ERR", 82, 60);
    }
  }

  if (fullRedraw || humChanged) {
    tft.setTextDatum(MC_DATUM);
    tft.setTextSize(1);
    tft.fillRect(20, 82, 130, 12, BG_CARD);
    tft.setTextColor(TEXT_LABEL);
    char humBuf[20];
    snprintf(humBuf, sizeof(humBuf), "Humidity: %d%%", displayHumI);
    tft.drawString(humBuf, 82, 88);
  }

  if (fullRedraw || runChanged || modeChanged) {
    tft.fillRect(10, 96, 145, 12, BG_CARD);
    if (tstat.runState != STATE_IDLE) {
      tft.setTextDatum(MC_DATUM);
      tft.setTextSize(1);
      const char* runStr;
      uint16_t runColor;
      switch (tstat.runState) {
        case STATE_HEATING:  runStr = ">>> HEATING >>>"; runColor = ORANGE_HEAT; break;
        case STATE_COOLING:  runStr = "<<< COOLING <<<"; runColor = BLUE_COOL; break;
        case STATE_FAN_ONLY: runStr = "~ FAN RUNNING ~"; runColor = GREEN_OK; break;
        default:             runStr = "";                 runColor = TEXT_DIM; break;
      }
      tft.setTextColor(runColor);
      tft.drawString(runStr, 82, 102);
    }
  }

  if (fullRedraw || setChanged || modeChanged) {
    tft.fillRect(216, 26, 56, 44, BG_CARD);
    tft.setTextDatum(TC_DATUM);
    tft.setTextSize(1);
    tft.setTextColor(TEXT_LABEL);
    tft.drawString("SET TO", 244, 28);

    tft.setTextDatum(MC_DATUM);
    tft.setTextSize(1);
    tft.setFreeFont(&FreeSansBold18pt7b);
    uint16_t setColor;
    if (tstat.sysMode == MODE_HEAT) setColor = ORANGE_HEAT;
    else if (tstat.sysMode == MODE_COOL) setColor = BLUE_COOL;
    else if (tstat.sysMode == MODE_AUTO) setColor = GREEN_OK;
    else setColor = TEXT_DIM;
    tft.setTextColor(setColor);
    char setBuf[8];
    snprintf(setBuf, sizeof(setBuf), "%d", displaySetI);
    tft.drawString(setBuf, 244, 56);
    tft.setFreeFont(NULL);
  }

  if (fullRedraw || pm25Changed || pm10Changed || sensorChanged) {
    uint16_t aqColor = getAQIColor(iaq.pm25);
    tft.setTextDatum(MC_DATUM);
    tft.setTextSize(1);
    tft.fillRect(170, 70, 140, 28, BG_CARD);
    tft.setTextColor(aqColor);
    if (iaq.sensorOk && iaq.pm25 >= 0) {
      char aqBuf[32];
      snprintf(aqBuf, sizeof(aqBuf), "PM2.5:%d PM10:%d", displayPM25I, displayPM10I);
      tft.drawString(aqBuf, 240, 76);
      tft.setTextColor(aqColor);
      tft.drawString(getAQILevel(iaq.pm25), 240, 90);
    } else {
      tft.setTextColor(TEXT_DIM);
      tft.drawString("AQ: Waiting...", 240, 82);
    }
  }

  if (fullRedraw || outChanged) {
    tft.fillRect(170, 98, 140, 12, BG_CARD);
    tft.setTextDatum(MC_DATUM);
    tft.setTextSize(1);
    if (tstat.hasOutdoorTemp) {
      tft.setTextColor(TEXT_DIM);
      char outBuf[24];
      snprintf(outBuf, sizeof(outBuf), "Outside: %d\xB0""F", displayOutI);
      tft.drawString(outBuf, 240, 104);
    }
  }

  int btnY = 120;
  int btnH = 28;
  int btnW = 72;
  int btnGap = 8;
  int totalW = 4 * btnW + 3 * btnGap;
  int btnX = (320 - totalW) / 2;

  if (fullRedraw || modeChanged) {
    tft.fillRect(btnX + 6, btnY + 5, btnW - 12, 18, BG_CARD);
    tft.setTextDatum(MC_DATUM);
    tft.setTextSize(1);
    tft.setTextColor(modeColor);
    const char* modeShort;
    switch (tstat.sysMode) {
      case MODE_HEAT: modeShort = "HEAT"; break;
      case MODE_COOL: modeShort = "COOL"; break;
      case MODE_AUTO: modeShort = "AUTO"; break;
      default:        modeShort = "OFF"; break;
    }
    tft.drawString(modeShort, btnX + btnW/2, btnY + 9);
    tft.setTextColor(TEXT_LABEL);
    tft.drawString("System", btnX + btnW/2, btnY + 20);
  }

  if (fullRedraw || fanChanged) {
    tft.fillRect(btnX + btnW + btnGap + 6, btnY + 5, btnW - 12, 18, BG_CARD);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(tstat.fanMode == FAN_ON ? GREEN_OK : TEXT_DIM);
    tft.drawString(tstat.fanMode == FAN_ON ? "ON" : "AUTO", btnX + btnW + btnGap + btnW/2, btnY + 9);
    tft.setTextColor(TEXT_LABEL);
    tft.drawString("Fan", btnX + btnW + btnGap + btnW/2, btnY + 20);
  }

  if (fullRedraw) {
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(CYAN_ACCENT);
    tft.drawString("IAQ", btnX + 2*(btnW + btnGap) + btnW/2, btnY + 9);
  }

  prevDisplayTemp = displayTempI;
  prevDisplayHumidity = displayHumI;
  prevDisplaySetpoint = displaySetI;
  prevDisplayPM25 = displayPM25I;
  prevDisplayPM10 = displayPM10I;
  prevDisplayOutdoor = displayOutI;
  prevWifiConnected = tstat.wifiConnected;
  prevSensorOk = tstat.sensorOk;
  prevHasOutdoorTemp = tstat.hasOutdoorTemp;
  prevSysMode = (int)tstat.sysMode;
  prevFanMode = (int)tstat.fanMode;
  prevRunState = (int)tstat.runState;
}

void drawIAQScreen(bool fullRedraw = true) {
  int displayPM25I = (iaq.sensorOk && iaq.pm25 >= 0) ? (int)roundf(iaq.pm25 * 10.0f) : -1;
  int displayPM10I = (iaq.sensorOk && iaq.pm10 >= 0) ? (int)roundf(iaq.pm10 * 10.0f) : -1;
  int displayTempI = (int)roundf(tstat.currentTemp);
  int displayHumI = (int)roundf(tstat.currentHumidity);
  bool sensorChanged = prevIAQSensorOk != iaq.sensorOk;
  bool pm25Changed = ((int)prevIAQPM25) != displayPM25I;
  bool pm10Changed = ((int)prevIAQPM10) != displayPM10I;
  bool envChanged = ((int)prevIAQTemp) != displayTempI || ((int)prevIAQHumidity) != displayHumI;

  if (fullRedraw) {
    tft.fillScreen(BG_DARK);
    tft.fillRect(0, 0, 320, 20, BG_CARD);
    tft.drawFastHLine(0, 20, 320, CARD_BORDER);
    tft.setTextColor(CYAN_ACCENT);
    tft.setTextDatum(MC_DATUM);
    tft.setTextSize(1);
    tft.drawString("Indoor Air Quality", 160, 10);

    drawRoundedCard(5, 24, 155, 80);
    drawRoundedCard(165, 24, 150, 80);

    drawRoundedCard(5, 110, 250, 50);
    tft.setTextDatum(TL_DATUM);
    tft.setTextSize(1);
    tft.setTextColor(TEXT_LABEL);
    tft.drawString("AQI Scale:", 15, 115);
    tft.setTextColor(GREEN_OK);
    tft.drawString("0-12: Good", 15, 130);
    tft.setTextColor(AMBER_WARN);
    tft.drawString("12-35: Moderate", 100, 130);
    tft.setTextColor(ORANGE_HEAT);
    tft.drawString("35-55: Unhealthy*", 15, 145);
    tft.setTextColor(RED_ACCENT);
    tft.drawString("55-150: Unhealthy", 140, 145);

    drawRoundedCard(260, 110, 55, 50);
    tft.setTextDatum(MC_DATUM);
    tft.setTextSize(2);
    tft.setTextColor(TEXT_LABEL);
    tft.drawString("Back", 287, 135);
  }

  if (fullRedraw || sensorChanged || pm25Changed) {
    tft.fillRect(10, 28, 145, 72, BG_CARD);
    tft.setTextDatum(MC_DATUM);
    if (iaq.sensorOk && iaq.pm25 >= 0) {
      uint16_t aqColor = getAQIColor(iaq.pm25);
      tft.setTextSize(1);
      tft.setFreeFont(&FreeSansBold24pt7b);
      tft.setTextColor(aqColor);
      char pm25Buf[8];
      snprintf(pm25Buf, sizeof(pm25Buf), "%.1f", iaq.pm25);
      tft.drawString(pm25Buf, 82, 55);
      tft.setFreeFont(NULL);
      tft.setTextSize(1);
      tft.setTextColor(TEXT_LABEL);
      tft.drawString("PM2.5 ug/m3", 82, 76);
      tft.setTextColor(aqColor);
      tft.setTextSize(2);
      tft.drawString(getAQILevel(iaq.pm25), 82, 94);
    } else {
      tft.setTextSize(2);
      tft.setTextColor(TEXT_DIM);
      tft.drawString("Waiting...", 82, 55);
      tft.setTextSize(1);
      tft.setTextColor(TEXT_LABEL);
      tft.drawString("SDS011 warming up", 82, 76);
    }
  }

  if (fullRedraw || sensorChanged || pm10Changed || envChanged) {
    tft.fillRect(170, 28, 140, 72, BG_CARD);
    tft.setTextDatum(MC_DATUM);
    tft.setTextSize(1);
    tft.setTextColor(TEXT_LABEL);
    tft.drawString("PM10 Coarse", 240, 30);
    if (iaq.sensorOk && iaq.pm10 >= 0) {
      tft.setTextSize(2);
      tft.setTextColor(getAQIColor(iaq.pm10));
      char pm10Buf[14];
      snprintf(pm10Buf, sizeof(pm10Buf), "%.1f ug/m3", iaq.pm10);
      tft.drawString(pm10Buf, 240, 55);
    } else {
      tft.setTextSize(2);
      tft.setTextColor(TEXT_DIM);
      tft.drawString("--", 240, 55);
    }
    tft.setTextSize(1);
    tft.setTextColor(TEXT_DIM);
    char envBuf[40];
    snprintf(envBuf, sizeof(envBuf), "%dF  %d%%RH", displayTempI, displayHumI);
    tft.drawString(envBuf, 240, 76);
  }

  prevIAQPM25 = displayPM25I;
  prevIAQPM10 = displayPM10I;
  prevIAQTemp = displayTempI;
  prevIAQHumidity = displayHumI;
  prevIAQSensorOk = iaq.sensorOk;
}

void handleIAQTouch(int tx, int ty) {
  if (inRect(tx, ty, 260, 110, 55, 50)) {
    currentScreen = SCREEN_MAIN;
    drawMainScreen(true);
  }
}

void drawModeSelect() {
  tft.fillScreen(BG_DARK);
  tft.setTextColor(TEXT_WHITE);
  tft.setTextDatum(TC_DATUM);
  tft.setTextSize(2);
  tft.drawString("System Mode", 160, 10);

  int btnW = 145, btnH = 44, gap = 8;
  int col1 = 10, col2 = 165, row1 = 40, row2 = row1 + btnH + gap;

  tft.fillRoundRect(col1, row1, btnW, btnH, 8, tstat.sysMode == MODE_COOL ? BLUE_COOL : BG_CARD);
  tft.drawRoundRect(col1, row1, btnW, btnH, 8, BLUE_COOL);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(tstat.sysMode == MODE_COOL ? TEXT_WHITE : BLUE_COOL);
  tft.setTextSize(2);
  tft.drawString("COOL", col1 + btnW/2, row1 + btnH/2);

  tft.fillRoundRect(col2, row1, btnW, btnH, 8, tstat.sysMode == MODE_HEAT ? ORANGE_HEAT : BG_CARD);
  tft.drawRoundRect(col2, row1, btnW, btnH, 8, ORANGE_HEAT);
  tft.setTextColor(tstat.sysMode == MODE_HEAT ? TEXT_WHITE : ORANGE_HEAT);
  tft.drawString("HEAT", col2 + btnW/2, row1 + btnH/2);

  tft.fillRoundRect(col1, row2, btnW, btnH, 8, tstat.sysMode == MODE_AUTO ? GREEN_OK : BG_CARD);
  tft.drawRoundRect(col1, row2, btnW, btnH, 8, GREEN_OK);
  tft.setTextColor(tstat.sysMode == MODE_AUTO ? TEXT_WHITE : GREEN_OK);
  tft.drawString("AUTO", col1 + btnW/2, row2 + btnH/2);

  tft.fillRoundRect(col2, row2, btnW, btnH, 8, tstat.sysMode == MODE_OFF ? TEXT_DIM : BG_CARD);
  tft.drawRoundRect(col2, row2, btnW, btnH, 8, TEXT_DIM);
  tft.setTextColor(TEXT_DIM);
  tft.drawString("OFF", col2 + btnW/2, row2 + btnH/2);

  int backY = row2 + btnH + gap;
  tft.fillRoundRect(120, backY, 80, 24, 6, BG_CARD);
  tft.drawRoundRect(120, backY, 80, 24, 6, CARD_BORDER);
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(1);
  tft.setTextColor(TEXT_LABEL);
  tft.drawString("Back", 160, backY + 12);
}

void handleModeTouch(int tx, int ty) {
  int btnW = 145, btnH = 44, gap = 8;
  int col1 = 10, col2 = 165, row1 = 40, row2 = row1 + btnH + gap;

  if (inRect(tx, ty, col1, row1, btnW, btnH)) {
    tstat.sysMode = MODE_COOL;
  } else if (inRect(tx, ty, col2, row1, btnW, btnH)) {
    tstat.sysMode = MODE_HEAT;
  } else if (inRect(tx, ty, col1, row2, btnW, btnH)) {
    tstat.sysMode = MODE_AUTO;
  } else if (inRect(tx, ty, col2, row2, btnW, btnH)) {
    tstat.sysMode = MODE_OFF;
    tstat.runState = STATE_IDLE;
  } else if (inRect(tx, ty, 120, row2 + btnH + gap, 80, 24)) {
    currentScreen = SCREEN_MAIN;
    drawMainScreen(true);
    return;
  } else {
    return;
  }

  prefs.begin("tstat", false);
  prefs.putInt("sysMode", (int)tstat.sysMode);
  prefs.end();

  currentScreen = SCREEN_MAIN;
  drawMainScreen(true);
}

void drawFanSelect() {
  tft.fillScreen(BG_DARK);
  tft.setTextColor(TEXT_WHITE);
  tft.setTextDatum(TC_DATUM);
  tft.setTextSize(2);
  tft.drawString("Fan Mode", 160, 20);

  int btnW = 145, btnH = 50, gap = 15;
  int col1 = 10, col2 = 165, row1 = 60;

  tft.fillRoundRect(col1, row1, btnW, btnH, 8, tstat.fanMode == FAN_AUTO ? BLUE_COOL : BG_CARD);
  tft.drawRoundRect(col1, row1, btnW, btnH, 8, BLUE_COOL);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(tstat.fanMode == FAN_AUTO ? TEXT_WHITE : BLUE_COOL);
  tft.setTextSize(2);
  tft.drawString("AUTO", col1 + btnW/2, row1 + btnH/2);

  tft.fillRoundRect(col2, row1, btnW, btnH, 8, tstat.fanMode == FAN_ON ? GREEN_OK : BG_CARD);
  tft.drawRoundRect(col2, row1, btnW, btnH, 8, GREEN_OK);
  tft.setTextColor(tstat.fanMode == FAN_ON ? TEXT_WHITE : GREEN_OK);
  tft.drawString("ON", col2 + btnW/2, row1 + btnH/2);

  int backY = row1 + btnH + gap;
  tft.fillRoundRect(120, backY, 80, 24, 6, BG_CARD);
  tft.drawRoundRect(120, backY, 80, 24, 6, CARD_BORDER);
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(1);
  tft.setTextColor(TEXT_LABEL);
  tft.drawString("Back", 160, backY + 12);
}

void handleFanTouch(int tx, int ty) {
  int btnW = 145, btnH = 50, gap = 15;
  int col1 = 10, col2 = 165, row1 = 60;

  if (inRect(tx, ty, col1, row1, btnW, btnH)) {
    tstat.fanMode = FAN_AUTO;
  } else if (inRect(tx, ty, col2, row1, btnW, btnH)) {
    tstat.fanMode = FAN_ON;
  } else if (inRect(tx, ty, 120, row1 + btnH + gap, 80, 24)) {
    currentScreen = SCREEN_MAIN;
    drawMainScreen(true);
    return;
  } else {
    return;
  }

  prefs.begin("tstat", false);
  prefs.putInt("fanMode", (int)tstat.fanMode);
  prefs.end();

  currentScreen = SCREEN_MAIN;
  drawMainScreen(true);
}

void handleMainTouch(int tx, int ty) {
  if (inRect(tx, ty, 172, 30, 40, 34)) {
    if (tstat.sysMode == MODE_HEAT) {
      tstat.setpointHeat = max(50.0f, tstat.setpointHeat - 1.0f);
      tstat.setpoint = tstat.setpointHeat;
    } else if (tstat.sysMode == MODE_COOL) {
      tstat.setpointCool = max(60.0f, tstat.setpointCool - 1.0f);
      tstat.setpoint = tstat.setpointCool;
    } else if (tstat.sysMode == MODE_AUTO) {
      tstat.setpoint = max(60.0f, tstat.setpoint - 1.0f);
    }
    saveSetpoints();
    drawMainScreen(false);
    return;
  }

  if (inRect(tx, ty, 276, 30, 40, 34)) {
    if (tstat.sysMode == MODE_HEAT) {
      tstat.setpointHeat = min(90.0f, tstat.setpointHeat + 1.0f);
      tstat.setpoint = tstat.setpointHeat;
    } else if (tstat.sysMode == MODE_COOL) {
      tstat.setpointCool = min(90.0f, tstat.setpointCool + 1.0f);
      tstat.setpoint = tstat.setpointCool;
    } else if (tstat.sysMode == MODE_AUTO) {
      tstat.setpoint = min(90.0f, tstat.setpoint + 1.0f);
    }
    saveSetpoints();
    drawMainScreen(false);
    return;
  }

  int btnY = 120;
  int btnH = 28;
  int btnW = 72;
  int btnGap = 8;
  int totalW = 4 * btnW + 3 * btnGap;
  int btnX = (320 - totalW) / 2;

  if (inRect(tx, ty, btnX, btnY, btnW, btnH)) {
    currentScreen = SCREEN_MODE_SELECT;
    drawModeSelect();
    return;
  }

  if (inRect(tx, ty, btnX + btnW + btnGap, btnY, btnW, btnH)) {
    currentScreen = SCREEN_FAN_SELECT;
    drawFanSelect();
    return;
  }

  if (inRect(tx, ty, btnX + 2*(btnW + btnGap), btnY, btnW, btnH)) {
    currentScreen = SCREEN_IAQ;
    drawIAQScreen();
    return;
  }

  if (inRect(tx, ty, btnX + 3*(btnW + btnGap), btnY, btnW, btnH)) {
    currentScreen = SCREEN_WIFI_SETUP;
    enteringSSID = true;
    inputBuffer[0] = 0;
    inputPos = 0;
    drawWiFiSetup();
    return;
  }
}

void saveSetpoints() {
  prefs.begin("tstat", false);
  prefs.putFloat("spHeat", tstat.setpointHeat);
  prefs.putFloat("spCool", tstat.setpointCool);
  prefs.putFloat("sp", tstat.setpoint);
  prefs.end();
}

void loadSettings() {
  prefs.begin("tstat", true);
  String ssid = prefs.getString("ssid", "");
  String pass = prefs.getString("pass", "");
  String devId = prefs.getString("deviceId", "");
  ssid.toCharArray(savedSSID, MAX_INPUT);
  pass.toCharArray(savedPassword, MAX_INPUT);
  devId.toCharArray(savedDeviceId, MAX_INPUT);
  tstat.setpointHeat = prefs.getFloat("spHeat", 70.0);
  tstat.setpointCool = prefs.getFloat("spCool", 75.0);
  tstat.setpoint     = prefs.getFloat("sp", 72.0);
  tstat.sysMode      = (SystemMode)prefs.getInt("sysMode", MODE_COOL);
  tstat.fanMode      = (FanMode)prefs.getInt("fanMode", FAN_AUTO);
  prefs.end();
}

void runThermostatLogic() {
  unsigned long now = millis();
  bool timeSafe = (now - tstat.lastRunChange) > tstat.minRunTime;

  switch (tstat.sysMode) {
    case MODE_OFF:
      tstat.outputHeat = false;
      tstat.outputCool = false;
      tstat.outputFan  = (tstat.fanMode == FAN_ON);
      tstat.runState   = tstat.outputFan ? STATE_FAN_ONLY : STATE_IDLE;
      break;

    case MODE_HEAT:
      if (!tstat.outputHeat && tstat.currentTemp < (tstat.setpointHeat - tstat.deadband) && timeSafe) {
        tstat.outputHeat = true;
        tstat.outputFan  = true;
        tstat.lastRunChange = now;
      } else if (tstat.outputHeat && tstat.currentTemp >= tstat.setpointHeat && timeSafe) {
        tstat.outputHeat = false;
        tstat.outputFan  = (tstat.fanMode == FAN_ON);
        tstat.lastRunChange = now;
      }
      tstat.outputCool = false;
      tstat.runState = tstat.outputHeat ? STATE_HEATING : 
                       (tstat.outputFan ? STATE_FAN_ONLY : STATE_IDLE);
      break;

    case MODE_COOL:
      if (!tstat.outputCool && tstat.currentTemp > (tstat.setpointCool + tstat.deadband) && timeSafe) {
        tstat.outputCool = true;
        tstat.outputFan  = true;
        tstat.lastRunChange = now;
      } else if (tstat.outputCool && tstat.currentTemp <= tstat.setpointCool && timeSafe) {
        tstat.outputCool = false;
        tstat.outputFan  = (tstat.fanMode == FAN_ON);
        tstat.lastRunChange = now;
      }
      tstat.outputHeat = false;
      tstat.runState = tstat.outputCool ? STATE_COOLING :
                       (tstat.outputFan ? STATE_FAN_ONLY : STATE_IDLE);
      break;

    case MODE_AUTO:
      if (!tstat.outputHeat && !tstat.outputCool) {
        if (tstat.currentTemp < (tstat.setpoint - tstat.deadband - 1) && timeSafe) {
          tstat.outputHeat = true;
          tstat.outputFan  = true;
          tstat.lastRunChange = now;
        } else if (tstat.currentTemp > (tstat.setpoint + tstat.deadband + 1) && timeSafe) {
          tstat.outputCool = true;
          tstat.outputFan  = true;
          tstat.lastRunChange = now;
        }
      } else if (tstat.outputHeat && tstat.currentTemp >= tstat.setpoint && timeSafe) {
        tstat.outputHeat = false;
        tstat.outputFan  = (tstat.fanMode == FAN_ON);
        tstat.lastRunChange = now;
      } else if (tstat.outputCool && tstat.currentTemp <= tstat.setpoint && timeSafe) {
        tstat.outputCool = false;
        tstat.outputFan  = (tstat.fanMode == FAN_ON);
        tstat.lastRunChange = now;
      }
      tstat.runState = tstat.outputHeat ? STATE_HEATING :
                       tstat.outputCool ? STATE_COOLING :
                       (tstat.outputFan ? STATE_FAN_ONLY : STATE_IDLE);
      break;
  }

  if (tstat.fanMode == FAN_ON && !tstat.outputFan) {
    tstat.outputFan = true;
    if (tstat.runState == STATE_IDLE) tstat.runState = STATE_FAN_ONLY;
  }
}

void syncWithServer() {
  if (!tstat.wifiConnected || WiFi.status() != WL_CONNECTED) {
    tstat.wifiConnected = false;
    return;
  }
  tstat.wifiConnected = true;

  if (iaq.sensorOk && iaq.pm25 >= 0 && (millis() - iaq.lastSend > 60000)) {
    HTTPClient http;
    String url = String("https://") + SERVER_HOST + "/api/arduino/readings";
    http.begin(url);
    http.addHeader("Content-Type", "application/json");

    StaticJsonDocument<512> doc;
    doc["deviceId"] = strlen(savedDeviceId) > 0 ? savedDeviceId : "cyd-thermostat";
    doc["pm25"] = iaq.pm25;
    doc["pm10"] = iaq.pm10;
    doc["temperature"] = tstat.currentTemp;
    doc["humidity"] = tstat.currentHumidity;
    doc["thermostatMode"] = (int)tstat.sysMode;
    doc["thermostatSetpoint"] = tstat.setpoint;
    doc["thermostatRunState"] = (int)tstat.runState;

    String payload;
    serializeJson(doc, payload);
    int httpCode = http.POST(payload);
    
    Serial.printf("[CYD] POST IAQ data: %d\n", httpCode);
    iaq.lastSend = millis();
    http.end();
  }
}

void checkScreenDim() {
  unsigned long now = millis();
  if (!screenDimmed && (now - lastTouchTime > screenDimTime)) {
    analogWrite(21, 10);
    screenDimmed = true;
  }
}

void wakeScreen() {
  if (screenDimmed) {
    analogWrite(21, 255);
    screenDimmed = false;
  }
  lastTouchTime = millis();
}

void setup() {
  Serial.begin(115200);
  Serial.println("[CYD] AI IAQ Thermostat + IAQ starting...");

  Serial2.begin(9600, SERIAL_8N1, SDS011_RX_PIN, SDS011_TX_PIN);
  Serial.println("[CYD] SDS011 serial initialized on GPIO22(RX)/GPIO27(TX)");

  tft.init();
  tft.fillScreen(TFT_BLACK);

  pinMode(21, OUTPUT);
  analogWrite(21, 255);

  tft.setRotation(3);
  tft.fillScreen(BG_DARK);

  touchSPI.begin(TOUCH_SPI_CLK, TOUCH_SPI_MISO, TOUCH_SPI_MOSI, TOUCH_CS_PIN);
  ts.begin(touchSPI);
  ts.setRotation(3);

  loadSettings();

  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT);
  tft.setTextSize(2);
  tft.drawString("AI IAQ", 160, 100);
  tft.setTextSize(1);
  tft.setTextColor(TEXT_DIM);
  tft.drawString("Thermostat + Air Quality", 160, 125);
  delay(1500);

  if (strlen(savedSSID) > 0) {
    connectWiFi();
    currentScreen = SCREEN_MAIN;
    drawMainScreen(true);
  } else {
    currentScreen = SCREEN_WIFI_SETUP;
    drawWiFiSetup();
  }

  lastTouchTime = millis();
  tstat.lastRunChange = millis() - tstat.minRunTime;
}

void loop() {
  unsigned long now = millis();

  if (now - lastTempRead > 5000) {
    lastTempRead = now;
    float newTemp = readRoomTemp();
    float newHum  = readRoomHumidity();
    
    bool tempChanged = (abs(newTemp - tstat.currentTemp) >= 0.1);
    tstat.currentTemp = newTemp;
    tstat.currentHumidity = newHum;
    
    runThermostatLogic();

    if (currentScreen == SCREEN_MAIN && tempChanged) {
      drawMainScreen(false);
    }
  }

  static unsigned long lastSDS011Read = 0;
  if (now - lastSDS011Read > 3000) {
    lastSDS011Read = now;
    bool gotReading = readSDS011();
    if (gotReading) {
      Serial.printf("[CYD] PM2.5: %.1f  PM10: %.1f  (%s)\n", iaq.pm25, iaq.pm10, getAQILevel(iaq.pm25));
      if (currentScreen == SCREEN_MAIN || currentScreen == SCREEN_IAQ) {
        if (currentScreen == SCREEN_MAIN) drawMainScreen(false);
        else drawIAQScreen(false);
      }
    }
  }

  if (now - lastServerSync > 30000) {
    lastServerSync = now;
    syncWithServer();
    
    if (WiFi.status() != WL_CONNECTED && strlen(savedSSID) > 0) {
      WiFi.reconnect();
      delay(2000);
      tstat.wifiConnected = (WiFi.status() == WL_CONNECTED);
      if (currentScreen == SCREEN_MAIN) drawMainScreen(false);
    }
  }

  int tx, ty;
  if (getTouchPoint(tx, ty)) {
    if (now - lastTouchTime > 200) {
      wakeScreen();
      lastTouchTime = now;

      switch (currentScreen) {
        case SCREEN_WIFI_SETUP: handleWiFiTouch(tx, ty); break;
        case SCREEN_MAIN:       handleMainTouch(tx, ty); break;
        case SCREEN_MODE_SELECT: handleModeTouch(tx, ty); break;
        case SCREEN_FAN_SELECT:  handleFanTouch(tx, ty); break;
        case SCREEN_IAQ:         handleIAQTouch(tx, ty); break;
        default: break;
      }
    }
  }

  checkScreenDim();

  delay(20);
}
