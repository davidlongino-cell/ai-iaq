/*
 * AI IAQ - ESP32 CYD Smart Thermostat
 * 
 * Touchscreen thermostat with WiFi connectivity to the HVAC Pro server.
 * Supports heat/cool/auto/off modes, fan on/auto, and remote control.
 * 
 * Hardware: ESP32-2432S028 (CYD) — ILI9341 + XPT2046
 * 
 * Libraries required:
 *   - TFT_eSPI by Bodmer
 *   - XPT2046_Touchscreen by Paul Stoffregen
 *   - ArduinoJson by Benoit Blanchon
 *   - DHT sensor library by Adafruit (for DHT22 room sensor)
 *
 * TFT_eSPI User_Setup.h for CYD:
 *     #define ILI9341_DRIVER
 *     #define TFT_WIDTH  240
 *     #define TFT_HEIGHT 320
 *     #define TFT_MOSI   13
 *     #define TFT_SCLK   14
 *     #define TFT_CS     15
 *     #define TFT_DC      2
 *     #define TFT_RST    -1
 *     #define TFT_BL     21
 *     #define SPI_FREQUENCY 40000000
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

// ============================================================
//  Colors — dark theme matching the app
// ============================================================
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
#define KEY_PRESSED   0x4A69
#define INPUT_BG      0x18E3

// ============================================================
//  Touch calibration for CYD in portrait rotation(0)
// ============================================================
#define TS_MINX  200
#define TS_MAXX  3800
#define TS_MINY  200
#define TS_MAXY  3800

// ============================================================
//  Thermostat state
// ============================================================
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
  unsigned long minRunTime    = 300000;   // 5 min minimum run
  unsigned long minOffTime    = 300000;   // 5 min minimum off
  bool outputHeat      = false;
  bool outputCool      = false;
  bool outputFan       = false;
  bool outputAux       = false;
  float outdoorTemp    = 0.0;
  bool hasOutdoorTemp  = false;
};

ThermostatState tstat;

// ============================================================
//  WiFi setup state
// ============================================================
#define MAX_INPUT 64

enum Screen { 
  SCREEN_WIFI_SETUP, 
  SCREEN_MAIN, 
  SCREEN_MODE_SELECT,
  SCREEN_FAN_SELECT,
  SCREEN_SCHEDULE,
  SCREEN_SETTINGS 
};
Screen currentScreen = SCREEN_MAIN;

char savedSSID[MAX_INPUT]     = "";
char savedPassword[MAX_INPUT] = "";
char inputBuffer[MAX_INPUT]   = "";
int  inputPos       = 0;
bool enteringSSID   = true;
bool shiftOn        = false;
bool showingSymbols = false;

// ============================================================
//  Timing
// ============================================================
unsigned long lastTouchTime    = 0;
unsigned long lastTempRead     = 0;
unsigned long lastServerSync   = 0;
unsigned long lastDisplayUpdate = 0;
unsigned long screenDimTime    = 30000;
bool screenDimmed              = false;
float prevDisplayTemp          = -999;
float prevDisplaySetpoint      = -999;
int prevSysMode                = -1;
int prevFanMode                = -1;
int prevRunState               = -1;

// ============================================================
//  Simulated sensor (replace with real DHT22 read later)
// ============================================================
float readRoomTemp() {
  // TODO: Replace with real DHT22/SHT31 reading
  // For now simulate slight fluctuation around 72
  static float simTemp = 72.0;
  simTemp += (random(-10, 11)) * 0.01;
  if (simTemp < 60) simTemp = 60;
  if (simTemp > 90) simTemp = 90;
  return simTemp;
}

float readRoomHumidity() {
  // TODO: Replace with real sensor reading
  static float simHum = 45.0;
  simHum += (random(-5, 6)) * 0.1;
  if (simHum < 20) simHum = 20;
  if (simHum > 80) simHum = 80;
  return simHum;
}

// ============================================================
//  Touch helpers
// ============================================================
bool getTouchPoint(int &x, int &y) {
  if (!ts.touched()) return false;
  TS_Point p = ts.getPoint();
  // CYD portrait mapping
  x = map(p.x, TS_MINX, TS_MAXX, 0, 240);
  y = map(p.y, TS_MINY, TS_MAXY, 0, 320);
  x = constrain(x, 0, 239);
  y = constrain(y, 0, 319);
  return true;
}

bool inRect(int tx, int ty, int rx, int ry, int rw, int rh) {
  return tx >= rx && tx < rx + rw && ty >= ry && ty < ry + rh;
}

// ============================================================
//  WiFi keyboard entry (reused from gauge display)
// ============================================================
void drawKey(int x, int y, int w, int h, const char* label, bool highlight = false) {
  tft.fillRoundRect(x, y, w, h, 4, highlight ? KEY_PRESSED : KEY_BG);
  tft.setTextColor(TEXT_WHITE);
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(1);
  tft.drawString(label, x + w/2, y + h/2);
}

void drawKeyboard() {
  const char* row1 = showingSymbols ? "1234567890" : (shiftOn ? "QWERTYUIOP" : "qwertyuiop");
  const char* row2 = showingSymbols ? "!@#$%^&*()" : (shiftOn ? "ASDFGHJKL"  : "asdfghjkl");
  const char* row3 = showingSymbols ? "-_=+[]{}\\|" : (shiftOn ? "ZXCVBNM"    : "zxcvbnm");

  int startY = 140;
  int kw = 22, kh = 28, gap = 1;

  for (int i = 0; i < 10; i++) {
    char c[2] = { row1[i], 0 };
    drawKey(2 + i * (kw + gap), startY, kw, kh, c);
  }
  int r2len = strlen(row2);
  int r2x = (240 - r2len * (kw + gap)) / 2;
  for (int i = 0; i < r2len; i++) {
    char c[2] = { row2[i], 0 };
    drawKey(r2x + i * (kw + gap), startY + kh + gap, kw, kh, c);
  }
  int r3len = strlen(row3);
  int r3x = (240 - r3len * (kw + gap)) / 2;
  for (int i = 0; i < r3len; i++) {
    char c[2] = { row3[i], 0 };
    drawKey(r3x + i * (kw + gap), startY + 2*(kh + gap), kw, kh, c);
  }

  int bottomY = startY + 3 * (kh + gap);
  drawKey(2, bottomY, 45, kh, shiftOn ? "shift" : "SHIFT", shiftOn);
  drawKey(50, bottomY, 45, kh, showingSymbols ? "ABC" : "!@#");
  drawKey(98, bottomY, 80, kh, "SPACE");
  drawKey(181, bottomY, 28, kh, "<-");
  drawKey(212, bottomY, 26, kh, "OK");
}

void drawWiFiSetup() {
  tft.fillScreen(BG_DARK);
  tft.setTextColor(CYAN_ACCENT);
  tft.setTextDatum(TC_DATUM);
  tft.setTextSize(2);
  tft.drawString("WiFi Setup", 120, 10);

  tft.setTextSize(1);
  tft.setTextColor(TEXT_DIM);
  tft.drawString(enteringSSID ? "Enter WiFi Network Name:" : "Enter WiFi Password:", 120, 40);

  tft.fillRoundRect(10, 60, 220, 30, 4, INPUT_BG);
  tft.setTextColor(TEXT_WHITE);
  tft.setTextDatum(ML_DATUM);
  tft.setTextSize(2);
  String display = enteringSSID ? String(inputBuffer) : String(inputBuffer);
  if (display.length() > 16) display = display.substring(display.length() - 16);
  tft.drawString(display, 16, 75);

  tft.drawFastHLine(16 + tft.textWidth(display), 65, 2, CYAN_ACCENT);

  drawKeyboard();

  if (!enteringSSID) {
    tft.setTextColor(TEXT_DIM);
    tft.setTextDatum(TC_DATUM);
    tft.setTextSize(1);
    tft.drawString("Network: " + String(savedSSID), 120, 100);
  }
}

void handleWiFiTouch(int tx, int ty) {
  const char* row1 = showingSymbols ? "1234567890" : (shiftOn ? "QWERTYUIOP" : "qwertyuiop");
  const char* row2 = showingSymbols ? "!@#$%^&*()" : (shiftOn ? "ASDFGHJKL"  : "asdfghjkl");
  const char* row3 = showingSymbols ? "-_=+[]{}\\|" : (shiftOn ? "ZXCVBNM"    : "zxcvbnm");

  int startY = 140;
  int kw = 22, kh = 28, gap = 1;

  for (int i = 0; i < 10; i++) {
    if (inRect(tx, ty, 2 + i*(kw+gap), startY, kw, kh)) {
      if (inputPos < MAX_INPUT - 1) { inputBuffer[inputPos++] = row1[i]; inputBuffer[inputPos] = 0; }
      drawWiFiSetup(); return;
    }
  }
  int r2len = strlen(row2);
  int r2x = (240 - r2len * (kw + gap)) / 2;
  for (int i = 0; i < r2len; i++) {
    if (inRect(tx, ty, r2x + i*(kw+gap), startY + kh + gap, kw, kh)) {
      if (inputPos < MAX_INPUT - 1) { inputBuffer[inputPos++] = row2[i]; inputBuffer[inputPos] = 0; }
      drawWiFiSetup(); return;
    }
  }
  int r3len = strlen(row3);
  int r3x = (240 - r3len * (kw + gap)) / 2;
  for (int i = 0; i < r3len; i++) {
    if (inRect(tx, ty, r3x + i*(kw+gap), startY + 2*(kh+gap), kw, kh)) {
      if (inputPos < MAX_INPUT - 1) { inputBuffer[inputPos++] = row3[i]; inputBuffer[inputPos] = 0; }
      drawWiFiSetup(); return;
    }
  }

  int bottomY = startY + 3 * (kh + gap);
  if (inRect(tx, ty, 2, bottomY, 45, kh)) { shiftOn = !shiftOn; drawWiFiSetup(); return; }
  if (inRect(tx, ty, 50, bottomY, 45, kh)) { showingSymbols = !showingSymbols; drawWiFiSetup(); return; }
  if (inRect(tx, ty, 98, bottomY, 80, kh)) {
    if (inputPos < MAX_INPUT - 1) { inputBuffer[inputPos++] = ' '; inputBuffer[inputPos] = 0; }
    drawWiFiSetup(); return;
  }
  if (inRect(tx, ty, 181, bottomY, 28, kh)) {
    if (inputPos > 0) { inputBuffer[--inputPos] = 0; }
    drawWiFiSetup(); return;
  }
  if (inRect(tx, ty, 212, bottomY, 26, kh)) {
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

// ============================================================
//  WiFi connection
// ============================================================
void connectWiFi() {
  if (strlen(savedSSID) == 0) return;
  
  tft.fillScreen(BG_DARK);
  tft.setTextColor(CYAN_ACCENT);
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(2);
  tft.drawString("Connecting...", 120, 140);
  tft.setTextSize(1);
  tft.setTextColor(TEXT_DIM);
  tft.drawString(String(savedSSID), 120, 170);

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

// ============================================================
//  Draw the main thermostat screen
// ============================================================
void drawRoundedCard(int x, int y, int w, int h) {
  tft.fillRoundRect(x, y, w, h, 8, BG_CARD);
  tft.drawRoundRect(x, y, w, h, 8, CARD_BORDER);
}

void drawMainScreen(bool fullRedraw) {
  if (fullRedraw) {
    tft.fillScreen(BG_DARK);
    
    // Top status bar
    tft.fillRect(0, 0, 240, 24, BG_CARD);
    tft.setTextColor(TEXT_DIM);
    tft.setTextDatum(ML_DATUM);
    tft.setTextSize(1);
    tft.drawString("AI IAQ Thermostat", 8, 12);
  }

  // WiFi indicator
  tft.fillRect(200, 2, 38, 20, BG_CARD);
  tft.setTextDatum(MR_DATUM);
  tft.setTextSize(1);
  if (tstat.wifiConnected) {
    tft.setTextColor(GREEN_OK);
    tft.drawString("WiFi", 235, 12);
  } else {
    tft.setTextColor(RED_ACCENT);
    tft.drawString("No WiFi", 235, 12);
  }

  // Current temperature — big center display
  drawRoundedCard(15, 32, 210, 120);
  
  // Mode indicator at top of card
  tft.setTextDatum(TC_DATUM);
  tft.setTextSize(1);
  const char* modeStr;
  uint16_t modeColor;
  switch (tstat.sysMode) {
    case MODE_HEAT: modeStr = "HEATING MODE"; modeColor = ORANGE_HEAT; break;
    case MODE_COOL: modeStr = "COOLING MODE"; modeColor = BLUE_COOL; break;
    case MODE_AUTO: modeStr = "AUTO MODE";    modeColor = GREEN_OK; break;
    default:        modeStr = "SYSTEM OFF";   modeColor = TEXT_DIM; break;
  }
  tft.fillRect(20, 36, 200, 14, BG_CARD);
  tft.setTextColor(modeColor);
  tft.drawString(modeStr, 120, 44);

  // Big current temperature
  tft.setTextDatum(MC_DATUM);
  tft.fillRect(40, 52, 160, 55, BG_CARD);
  
  if (tstat.sensorOk) {
    tft.setTextSize(1);
    tft.setFreeFont(&FreeSansBold24pt7b);
    
    uint16_t tempColor = TEXT_WHITE;
    if (tstat.runState == STATE_HEATING) tempColor = ORANGE_HEAT;
    else if (tstat.runState == STATE_COOLING) tempColor = BLUE_COOL;
    
    tft.setTextColor(tempColor);
    char tempBuf[8];
    snprintf(tempBuf, sizeof(tempBuf), "%.0f", tstat.currentTemp);
    tft.drawString(tempBuf, 110, 82);
    
    tft.setFreeFont(NULL);
    tft.setTextSize(1);
    tft.setTextColor(TEXT_DIM);
    tft.drawString("\xB0""F", 155, 68);
  } else {
    tft.setTextSize(3);
    tft.setTextColor(RED_ACCENT);
    tft.drawString("ERR", 120, 80);
  }

  // Humidity display
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(1);
  tft.fillRect(40, 110, 160, 16, BG_CARD);
  tft.setTextColor(TEXT_LABEL);
  char humBuf[16];
  snprintf(humBuf, sizeof(humBuf), "Humidity: %.0f%%", tstat.currentHumidity);
  tft.drawString(humBuf, 120, 118);

  // Running state indicator
  tft.fillRect(20, 130, 200, 16, BG_CARD);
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
    tft.drawString(runStr, 120, 138);
  }

  // Setpoint control area
  drawRoundedCard(15, 160, 210, 60);

  // Down button
  tft.fillRoundRect(22, 167, 50, 46, 6, BLUE_COOL);
  tft.setTextColor(TEXT_WHITE);
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(3);
  tft.drawString("-", 47, 188);

  // Setpoint display
  tft.fillRect(78, 165, 84, 50, BG_CARD);
  tft.setTextDatum(TC_DATUM);
  tft.setTextSize(1);
  tft.setTextColor(TEXT_LABEL);
  tft.drawString("SET TO", 120, 166);
  
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(1);
  tft.setFreeFont(&FreeSansBold18pt7b);
  
  uint16_t setColor;
  float displaySetpoint;
  if (tstat.sysMode == MODE_HEAT) {
    setColor = ORANGE_HEAT;
    displaySetpoint = tstat.setpointHeat;
  } else if (tstat.sysMode == MODE_COOL) {
    setColor = BLUE_COOL;
    displaySetpoint = tstat.setpointCool;
  } else if (tstat.sysMode == MODE_AUTO) {
    setColor = GREEN_OK;
    displaySetpoint = tstat.setpoint;
  } else {
    setColor = TEXT_DIM;
    displaySetpoint = tstat.setpoint;
  }
  tft.setTextColor(setColor);
  char setBuf[8];
  snprintf(setBuf, sizeof(setBuf), "%.0f", displaySetpoint);
  tft.drawString(setBuf, 120, 198);
  tft.setFreeFont(NULL);

  // Up button
  tft.fillRoundRect(168, 167, 50, 46, 6, ORANGE_HEAT);
  tft.setTextColor(TEXT_WHITE);
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(3);
  tft.drawString("+", 193, 188);

  // Bottom buttons row
  int btnY = 230;
  int btnH = 36;
  int btnW = 108;

  // Mode button
  drawRoundedCard(15, btnY, btnW, btnH);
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
  tft.drawString(modeShort, 15 + btnW/2, btnY + 10);
  tft.setTextColor(TEXT_LABEL);
  tft.drawString("System", 15 + btnW/2, btnY + 24);

  // Fan button
  drawRoundedCard(127, btnY, btnW, btnH);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(tstat.fanMode == FAN_ON ? GREEN_OK : TEXT_DIM);
  tft.drawString(tstat.fanMode == FAN_ON ? "ON" : "AUTO", 127 + btnW/2, btnY + 10);
  tft.setTextColor(TEXT_LABEL);
  tft.drawString("Fan", 127 + btnW/2, btnY + 24);

  // Outdoor temp (if available)
  if (tstat.hasOutdoorTemp) {
    tft.fillRect(15, 274, 210, 16, BG_DARK);
    tft.setTextDatum(MC_DATUM);
    tft.setTextSize(1);
    tft.setTextColor(TEXT_DIM);
    char outBuf[24];
    snprintf(outBuf, sizeof(outBuf), "Outside: %.0f\xB0""F", tstat.outdoorTemp);
    tft.drawString(outBuf, 120, 282);
  }

  // WiFi settings button at bottom
  tft.fillRoundRect(80, 296, 80, 20, 4, BG_CARD);
  tft.drawRoundRect(80, 296, 80, 20, 4, CARD_BORDER);
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(1);
  tft.setTextColor(TEXT_LABEL);
  tft.drawString("Settings", 120, 306);
}

// ============================================================
//  Mode select overlay
// ============================================================
void drawModeSelect() {
  tft.fillScreen(BG_DARK);
  tft.setTextColor(TEXT_WHITE);
  tft.setTextDatum(TC_DATUM);
  tft.setTextSize(2);
  tft.drawString("System Mode", 120, 20);

  int btnW = 180, btnH = 44, startY = 60, gap = 12;

  // COOL
  tft.fillRoundRect(30, startY, btnW, btnH, 8, tstat.sysMode == MODE_COOL ? BLUE_COOL : BG_CARD);
  tft.drawRoundRect(30, startY, btnW, btnH, 8, BLUE_COOL);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(tstat.sysMode == MODE_COOL ? TEXT_WHITE : BLUE_COOL);
  tft.setTextSize(2);
  tft.drawString("COOL", 120, startY + btnH/2);

  // HEAT
  startY += btnH + gap;
  tft.fillRoundRect(30, startY, btnW, btnH, 8, tstat.sysMode == MODE_HEAT ? ORANGE_HEAT : BG_CARD);
  tft.drawRoundRect(30, startY, btnW, btnH, 8, ORANGE_HEAT);
  tft.setTextColor(tstat.sysMode == MODE_HEAT ? TEXT_WHITE : ORANGE_HEAT);
  tft.drawString("HEAT", 120, startY + btnH/2);

  // AUTO
  startY += btnH + gap;
  tft.fillRoundRect(30, startY, btnW, btnH, 8, tstat.sysMode == MODE_AUTO ? GREEN_OK : BG_CARD);
  tft.drawRoundRect(30, startY, btnW, btnH, 8, GREEN_OK);
  tft.setTextColor(tstat.sysMode == MODE_AUTO ? TEXT_WHITE : GREEN_OK);
  tft.drawString("AUTO", 120, startY + btnH/2);

  // OFF
  startY += btnH + gap;
  tft.fillRoundRect(30, startY, btnW, btnH, 8, tstat.sysMode == MODE_OFF ? TEXT_DIM : BG_CARD);
  tft.drawRoundRect(30, startY, btnW, btnH, 8, TEXT_DIM);
  tft.setTextColor(TEXT_DIM);
  tft.drawString("OFF", 120, startY + btnH/2);

  // Back button
  tft.fillRoundRect(80, 290, 80, 24, 6, BG_CARD);
  tft.drawRoundRect(80, 290, 80, 24, 6, CARD_BORDER);
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(1);
  tft.setTextColor(TEXT_LABEL);
  tft.drawString("Back", 120, 302);
}

void handleModeTouch(int tx, int ty) {
  int btnW = 180, btnH = 44, startY = 60, gap = 12;

  if (inRect(tx, ty, 30, startY, btnW, btnH)) {
    tstat.sysMode = MODE_COOL;
  } else if (inRect(tx, ty, 30, startY + btnH + gap, btnW, btnH)) {
    tstat.sysMode = MODE_HEAT;
  } else if (inRect(tx, ty, 30, startY + 2*(btnH + gap), btnW, btnH)) {
    tstat.sysMode = MODE_AUTO;
  } else if (inRect(tx, ty, 30, startY + 3*(btnH + gap), btnW, btnH)) {
    tstat.sysMode = MODE_OFF;
    tstat.runState = STATE_IDLE;
  } else if (inRect(tx, ty, 80, 290, 80, 24)) {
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

// ============================================================
//  Fan select overlay
// ============================================================
void drawFanSelect() {
  tft.fillScreen(BG_DARK);
  tft.setTextColor(TEXT_WHITE);
  tft.setTextDatum(TC_DATUM);
  tft.setTextSize(2);
  tft.drawString("Fan Mode", 120, 40);

  int btnW = 180, btnH = 50, startY = 90, gap = 20;

  tft.fillRoundRect(30, startY, btnW, btnH, 8, tstat.fanMode == FAN_AUTO ? BLUE_COOL : BG_CARD);
  tft.drawRoundRect(30, startY, btnW, btnH, 8, BLUE_COOL);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(tstat.fanMode == FAN_AUTO ? TEXT_WHITE : BLUE_COOL);
  tft.setTextSize(2);
  tft.drawString("AUTO", 120, startY + btnH/2);

  startY += btnH + gap;
  tft.fillRoundRect(30, startY, btnW, btnH, 8, tstat.fanMode == FAN_ON ? GREEN_OK : BG_CARD);
  tft.drawRoundRect(30, startY, btnW, btnH, 8, GREEN_OK);
  tft.setTextColor(tstat.fanMode == FAN_ON ? TEXT_WHITE : GREEN_OK);
  tft.drawString("ON", 120, startY + btnH/2);

  tft.fillRoundRect(80, 290, 80, 24, 6, BG_CARD);
  tft.drawRoundRect(80, 290, 80, 24, 6, CARD_BORDER);
  tft.setTextDatum(MC_DATUM);
  tft.setTextSize(1);
  tft.setTextColor(TEXT_LABEL);
  tft.drawString("Back", 120, 302);
}

void handleFanTouch(int tx, int ty) {
  int btnW = 180, btnH = 50, startY = 90, gap = 20;

  if (inRect(tx, ty, 30, startY, btnW, btnH)) {
    tstat.fanMode = FAN_AUTO;
  } else if (inRect(tx, ty, 30, startY + btnH + gap, btnW, btnH)) {
    tstat.fanMode = FAN_ON;
  } else if (inRect(tx, ty, 80, 290, 80, 24)) {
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

// ============================================================
//  Main screen touch handling
// ============================================================
void handleMainTouch(int tx, int ty) {
  // Down button (-)
  if (inRect(tx, ty, 22, 167, 50, 46)) {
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

  // Up button (+)
  if (inRect(tx, ty, 168, 167, 50, 46)) {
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

  // Mode button
  if (inRect(tx, ty, 15, 230, 108, 36)) {
    currentScreen = SCREEN_MODE_SELECT;
    drawModeSelect();
    return;
  }

  // Fan button
  if (inRect(tx, ty, 127, 230, 108, 36)) {
    currentScreen = SCREEN_FAN_SELECT;
    drawFanSelect();
    return;
  }

  // Settings button
  if (inRect(tx, ty, 80, 296, 80, 20)) {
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
  ssid.toCharArray(savedSSID, MAX_INPUT);
  pass.toCharArray(savedPassword, MAX_INPUT);
  tstat.setpointHeat = prefs.getFloat("spHeat", 70.0);
  tstat.setpointCool = prefs.getFloat("spCool", 75.0);
  tstat.setpoint     = prefs.getFloat("sp", 72.0);
  tstat.sysMode      = (SystemMode)prefs.getInt("sysMode", MODE_COOL);
  tstat.fanMode      = (FanMode)prefs.getInt("fanMode", FAN_AUTO);
  prefs.end();
}

// ============================================================
//  Thermostat control logic
// ============================================================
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

  // TODO: Write relay outputs here when hardware is connected
  // digitalWrite(RELAY_HEAT, tstat.outputHeat ? HIGH : LOW);
  // digitalWrite(RELAY_COOL, tstat.outputCool ? HIGH : LOW);
  // digitalWrite(RELAY_FAN,  tstat.outputFan  ? HIGH : LOW);
}

// ============================================================
//  Server sync — report status and get remote commands
// ============================================================
void syncWithServer() {
  if (!tstat.wifiConnected || WiFi.status() != WL_CONNECTED) {
    tstat.wifiConnected = false;
    return;
  }
  tstat.wifiConnected = true;

  // TODO: POST thermostat state to server for remote monitoring
  // TODO: GET remote setpoint/mode changes from server
  // This will be implemented when we add thermostat API endpoints
}

// ============================================================
//  Screen dimming for power saving
// ============================================================
void checkScreenDim() {
  unsigned long now = millis();
  if (!screenDimmed && (now - lastTouchTime > screenDimTime)) {
    analogWrite(21, 30);  // Dim backlight (TFT_BL pin)
    screenDimmed = true;
  }
}

void wakeScreen() {
  if (screenDimmed) {
    analogWrite(21, 255);  // Full brightness
    screenDimmed = false;
  }
  lastTouchTime = millis();
}

// ============================================================
//  Setup
// ============================================================
void setup() {
  Serial.begin(115200);
  Serial.println("[tstat] AI IAQ Thermostat starting...");

  // Init display
  tft.init();
  tft.setRotation(0);  // Portrait for thermostat
  tft.fillScreen(BG_DARK);

  // Backlight
  pinMode(21, OUTPUT);
  analogWrite(21, 255);

  // Init touch
  touchSPI.begin(TOUCH_SPI_CLK, TOUCH_SPI_MISO, TOUCH_SPI_MOSI, TOUCH_CS_PIN);
  ts.begin(touchSPI);
  ts.setRotation(0);

  // Load saved settings
  loadSettings();

  // Splash screen
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT);
  tft.setTextSize(2);
  tft.drawString("AI IAQ", 120, 120);
  tft.setTextSize(1);
  tft.setTextColor(TEXT_DIM);
  tft.drawString("Smart Thermostat", 120, 150);
  tft.drawString("v1.0", 120, 170);
  delay(1500);

  // Connect WiFi if credentials exist
  if (strlen(savedSSID) > 0) {
    connectWiFi();
    currentScreen = SCREEN_MAIN;
    drawMainScreen(true);
  } else {
    currentScreen = SCREEN_WIFI_SETUP;
    drawWiFiSetup();
  }

  lastTouchTime = millis();
  tstat.lastRunChange = millis() - tstat.minRunTime; // Allow immediate first run
}

// ============================================================
//  Main loop
// ============================================================
void loop() {
  unsigned long now = millis();

  // Read room sensor every 5 seconds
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

  // Sync with server every 30 seconds
  if (now - lastServerSync > 30000) {
    lastServerSync = now;
    syncWithServer();
    
    // Reconnect WiFi if dropped
    if (WiFi.status() != WL_CONNECTED && strlen(savedSSID) > 0) {
      WiFi.reconnect();
      delay(2000);
      tstat.wifiConnected = (WiFi.status() == WL_CONNECTED);
      if (currentScreen == SCREEN_MAIN) drawMainScreen(false);
    }
  }

  // Handle touch
  int tx, ty;
  if (getTouchPoint(tx, ty)) {
    if (now - lastTouchTime > 200) {  // Debounce
      wakeScreen();
      lastTouchTime = now;

      switch (currentScreen) {
        case SCREEN_WIFI_SETUP: handleWiFiTouch(tx, ty); break;
        case SCREEN_MAIN:       handleMainTouch(tx, ty); break;
        case SCREEN_MODE_SELECT: handleModeTouch(tx, ty); break;
        case SCREEN_FAN_SELECT:  handleFanTouch(tx, ty); break;
        default: break;
      }
    }
  }

  // Screen dim
  checkScreenDim();

  delay(20);
}
