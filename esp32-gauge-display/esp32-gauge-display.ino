/*
 * AI IAQ - ESP32 CYD Customer Home Monitor
 * 
 * Customer-facing live HVAC status display organized by monitor/system.
 * On-screen setup: WiFi keyboard entry + customer search/select.
 * Credentials saved to flash — no need to reflash for new installs.
 *
 * Hardware: ESP32-2432S028 (CYD) — ILI9341 + XPT2046
 * 
 * Libraries required:
 *   - TFT_eSPI by Bodmer
 *   - XPT2046_Touchscreen by Paul Stoffregen
 *   - ArduinoWebsockets by Gil Maimon
 *   - ArduinoJson by Benoit Blanchon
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
#include <WiFiClientSecure.h>
#include <ArduinoWebsockets.h>
#include <ArduinoJson.h>

#define USER_SETUP_LOADED
#define ILI9341_DRIVER
#define TFT_WIDTH  240
#define TFT_HEIGHT 320
#define TFT_MOSI   13
#define TFT_SCLK   14
#define TFT_CS     15
#define TFT_DC      2
#define TFT_RST    -1
#define TFT_BL     21
#define TFT_BACKLIGHT_ON HIGH
#define SPI_FREQUENCY 40000000
#define LOAD_GLCD
#define LOAD_FONT2
#define LOAD_FONT4
#define LOAD_FONT6
#define LOAD_FONT7
#define LOAD_FONT8
#define LOAD_GFXFF
#define SMOOTH_FONT

#include <TFT_eSPI.h>
#include <XPT2046_Touchscreen.h>
#include <Preferences.h>
#include <SPI.h>

const char* SERVER_HOST = "hvacpro.replit.app";
const char* WS_URL      = "wss://hvacpro.replit.app/ws";

bool DEMO_FILTER_ALERT   = true;
int demoFilterStage      = 0;  // 0=alert, 1=submitted, 2=tech confirmed

TFT_eSPI tft = TFT_eSPI();
Preferences prefs;

#define TOUCH_SPI_CLK   25
#define TOUCH_SPI_MISO  39
#define TOUCH_SPI_MOSI  32
#define TOUCH_CS_PIN    33
#define TOUCH_IRQ_PIN   36

SPIClass touchSPI(VSPI);
XPT2046_Touchscreen ts(TOUCH_CS_PIN, TOUCH_IRQ_PIN);

#define BG_COLOR      0x0861
#define CARD_BG       0x1082
#define CARD_BORDER   0x2104
#define TEXT_WHITE    0xFFFF
#define TEXT_DIM      0x7BEF
#define TEXT_LABEL    0x6B6D
#define BLUE_ACCENT   0x3B9F
#define RED_ACCENT    0xF800
#define GREEN_OK      0x07E0
#define AMBER_WARN    0xFD20
#define CYAN_ACCENT   0x07FF
#define KEY_BG        0x2945
#define KEY_PRESSED   0x4A69
#define INPUT_BG      0x18E3
#define SPLASH_PURPLE      0xA01F
#define SPLASH_RING_BLUE   0x5ADF
#define SPLASH_RING_GREEN  0x3E6C

#define SHADOW_DARK    0x0000
#define SHADOW_MED     0x0841
#define HIGHLIGHT_EDGE 0x2965
#define PANEL_BG       0x1082
#define PANEL_LIGHT    0x18C3
#define BTN_SHADOW     0x0841
#define TSTAT_BG_GRAD1 0x0861
#define TSTAT_BG_GRAD2 0x10A2

#define MAX_DEVICES 6
#define MAX_INPUT   64
#define MAX_RESULTS  8

// ============================================================
//  Touch calibration for CYD in landscape rotation(1)
//  XPT2046 raw ranges — adjust if touches land in wrong spots
// ============================================================
#define TS_MINX 200
#define TS_MAXX 3800
#define TS_MINY 200
#define TS_MAXY 3800

bool getTouchPoint(int &tx, int &ty) {
  if (!ts.touched()) return false;
  TS_Point p = ts.getPoint();
  if (p.z < 300) return false;

  // CYD landscape rotation(1): no swap, both normal direction
  tx = map(p.x, TS_MINX, TS_MAXX, 0, 320);
  ty = map(p.y, TS_MINY, TS_MAXY, 0, 240);
  tx = constrain(tx, 0, 319);
  ty = constrain(ty, 0, 239);

  Serial.printf("[Touch] raw(%d,%d,z=%d) -> screen(%d,%d)\n", p.x, p.y, p.z, tx, ty);
  return true;
}

// ============================================================
//  Data structures
// ============================================================
struct DeviceData {
  String name;
  String deviceType;
  bool online;
  float supplyTemp, returnTemp, suctionLineTemp, liquidLineTemp;
  float humidity, outdoorTemp, voltage, power, tempSplit;
  bool hasSupply, hasReturn, hasSuction, hasLiquid;
  bool hasHumidity, hasOutdoor, hasVoltage, hasPower, hasTempSplit;
};

struct WeatherData {
  float temperature;
  float feelsLike;
  int humidity;
  float windSpeed;
  int weatherCode;
  float high;
  float low;
  bool hasData;
};

struct MonitorState {
  String customerName;
  String sessionId;
  String overallStatus;
  bool filterNeeded;
  bool filterOrdered;
  DeviceData devices[MAX_DEVICES];
  int deviceCount;
  WeatherData weather;
};

struct SearchResult {
  String id;
  String name;
  String address;
};

MonitorState monitor;

// ============================================================
//  Thermostat state
// ============================================================
#define ORANGE_HEAT  0xFC00
#define TSTAT_BLUE   0x3B9F

enum SystemMode  { MODE_OFF, MODE_HEAT, MODE_COOL, MODE_AUTO };
enum FanMode     { FAN_AUTO, FAN_ON };
enum RunState    { STATE_IDLE, STATE_HEATING, STATE_COOLING, STATE_FAN_ONLY };
enum TstatScreen { TSTAT_MAIN, TSTAT_MODE_SELECT, TSTAT_FAN_SELECT };

struct ThermostatState {
  float currentTemp     = 72.0;
  float currentHumidity = 45.0;
  float setpointHeat    = 70.0;
  float setpointCool    = 75.0;
  float setpoint        = 72.0;
  SystemMode sysMode    = MODE_COOL;
  FanMode fanMode       = FAN_AUTO;
  RunState runState     = STATE_IDLE;
  bool sensorOk         = true;
  float deadband        = 1.0;
  unsigned long lastRunChange = 0;
  unsigned long minRunTime    = 300000;
  unsigned long minOffTime    = 300000;
  bool outputHeat       = false;
  bool outputCool       = false;
  bool outputFan        = false;
};

ThermostatState tstat;
TstatScreen tstatScreen = TSTAT_MAIN;
bool onThermostatPage   = false;
unsigned long lastTstatTempRead = 0;

// Screensaver state
#define SCREENSAVER_TIMEOUT 120000
bool screensaverActive = false;
unsigned long lastTouchTime = 0;
float ssWavePhase = 0;
uint8_t ssPulse = 0;
bool ssPulseUp = true;

struct SSParticle {
  float x, y, vx, vy;
  uint16_t color;
  uint8_t size;
};
#define SS_NUM_PARTICLES 12
SSParticle ssParticles[SS_NUM_PARTICLES];

float readRoomTemp() {
  // TODO: Replace with DHT22/SHT31 reading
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

using namespace websockets;
WebsocketsClient wsClient;
WiFiClientSecure httpsClient;

bool wsConnected = false;
bool dataLoaded = false;
unsigned long lastReconnect = 0;
unsigned long lastDataRefresh = 0;
const unsigned long DATA_REFRESH_INTERVAL = 30000;

int currentPage = 0;
int totalPages = 1;
unsigned long lastPageSwitch = 0;
const unsigned long PAGE_SWITCH_INTERVAL = 8000;
bool showingFilterPrompt = false;
bool filterOrderSent = false;

char savedSSID[64]  = "";
char savedPass[64]  = "";
char savedToken[64] = "";
char savedCustName[64] = "";

// ============================================================
//  Setup mode state
// ============================================================
enum SetupStep { SETUP_WIFI_SSID, SETUP_WIFI_PASS, SETUP_CUSTOMER, SETUP_DONE };
SetupStep setupStep = SETUP_DONE;
char inputBuf[MAX_INPUT + 1] = "";
int inputLen = 0;
bool kbShift = false;
bool kbShowNum = false;

SearchResult searchResults[MAX_RESULTS];
int searchCount = 0;
int searchScroll = 0;

// ============================================================
//  Keyboard layout
// ============================================================
const char* kbRow1  = "qwertyuiop";
const char* kbRow2  = "asdfghjkl";
const char* kbRow3  = "zxcvbnm";
const char* kbNum1  = "1234567890";
const char* kbNum2  = "!@#$%^&*()";
const char* kbNum3  = "-_=+[]{}";
const char* kbSym   = ".,;:'\"/?\\|`~<>";

#define KB_Y      128
#define KB_KEY_W   28
#define KB_KEY_H   25
#define KB_GAP      2
#define KB_ROW_H   (KB_KEY_H + KB_GAP)

void drawInputField(const char* label) {
  tft.fillRect(0, 35, 320, 90, BG_COLOR);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString(label, 10, 50);

  tft.fillRoundRect(8, 62, 304, 32, 6, INPUT_BG);
  tft.drawRoundRect(8, 62, 304, 32, 6, BLUE_ACCENT);

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, INPUT_BG);

  String display = String(inputBuf);
  if (setupStep == SETUP_WIFI_PASS && inputLen > 0) {
    display = "";
    for (int i = 0; i < inputLen - 1; i++) display += "*";
    if (inputLen > 0) display += inputBuf[inputLen - 1];
  }
  if (display.length() > 28) display = display.substring(display.length() - 28);
  display += "_";
  tft.drawString(display, 16, 78);

  tft.setFreeFont(NULL);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.setTextDatum(ML_DATUM);
  if (setupStep == SETUP_WIFI_SSID) {
    tft.drawString("Enter your WiFi network name", 10, 104);
  } else if (setupStep == SETUP_WIFI_PASS) {
    tft.drawString("Enter WiFi password", 10, 104);
  }

  char countBuf[12];
  snprintf(countBuf, sizeof(countBuf), "%d/%d", inputLen, MAX_INPUT - 1);
  tft.setTextDatum(MR_DATUM);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.drawString(countBuf, 310, 104);
}

void drawKeyboard() {
  tft.fillRect(0, KB_Y, 320, 240 - KB_Y, BG_COLOR);

  const char* r1 = kbShowNum ? kbNum1 : kbRow1;
  const char* r2 = kbShowNum ? kbNum2 : kbRow2;
  const char* r3 = kbShowNum ? kbNum3 : kbRow3;
  int r1Len = strlen(r1);
  int r2Len = strlen(r2);
  int r3Len = strlen(r3);

  int row1X = (320 - r1Len * (KB_KEY_W + KB_GAP)) / 2;
  int row2X = (320 - r2Len * (KB_KEY_W + KB_GAP)) / 2;
  int row3X = (320 - r3Len * (KB_KEY_W + KB_GAP)) / 2;
  if (!kbShowNum) row3X = 40;

  for (int i = 0; i < r1Len; i++) {
    int kx = row1X + i * (KB_KEY_W + KB_GAP);
    tft.fillRoundRect(kx, KB_Y, KB_KEY_W, KB_KEY_H, 3, KEY_BG);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, KEY_BG);
    tft.setFreeFont(NULL);
    char c = r1[i];
    if (kbShift && !kbShowNum) c = toupper(c);
    char s[2] = {c, 0};
    tft.drawString(s, kx + KB_KEY_W / 2, KB_Y + KB_KEY_H / 2);
  }

  int y2 = KB_Y + KB_ROW_H;
  for (int i = 0; i < r2Len; i++) {
    int kx = row2X + i * (KB_KEY_W + KB_GAP);
    tft.fillRoundRect(kx, y2, KB_KEY_W, KB_KEY_H, 3, KEY_BG);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, KEY_BG);
    tft.setFreeFont(NULL);
    char c = r2[i];
    if (kbShift && !kbShowNum) c = toupper(c);
    char s[2] = {c, 0};
    tft.drawString(s, kx + KB_KEY_W / 2, y2 + KB_KEY_H / 2);
  }

  int y3 = KB_Y + 2 * KB_ROW_H;

  if (!kbShowNum) {
    tft.fillRoundRect(4, y3, 32, KB_KEY_H, 3, kbShift ? BLUE_ACCENT : KEY_BG);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, kbShift ? BLUE_ACCENT : KEY_BG);
    tft.setFreeFont(NULL);
    tft.drawString("Sh", 20, y3 + KB_KEY_H / 2);
  }

  for (int i = 0; i < r3Len; i++) {
    int kx = row3X + i * (KB_KEY_W + KB_GAP);
    tft.fillRoundRect(kx, y3, KB_KEY_W, KB_KEY_H, 3, KEY_BG);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, KEY_BG);
    tft.setFreeFont(NULL);
    char c = r3[i];
    if (kbShift && !kbShowNum) c = toupper(c);
    char s[2] = {c, 0};
    tft.drawString(s, kx + KB_KEY_W / 2, y3 + KB_KEY_H / 2);
  }

  int bkspX = row3X + r3Len * (KB_KEY_W + KB_GAP) + 4;
  tft.fillRoundRect(bkspX, y3, 44, KB_KEY_H, 3, RED_ACCENT);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, RED_ACCENT);
  tft.setFreeFont(NULL);
  tft.drawString("DEL", bkspX + 22, y3 + KB_KEY_H / 2);

  int y4 = KB_Y + 3 * KB_ROW_H;

  tft.fillRoundRect(4, y4, 44, KB_KEY_H, 3, KEY_BG);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT, KEY_BG);
  tft.setFreeFont(NULL);
  tft.drawString(kbShowNum ? "abc" : "123", 26, y4 + KB_KEY_H / 2);

  tft.fillRoundRect(52, y4, 28, KB_KEY_H, 3, KEY_BG);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, KEY_BG);
  tft.drawString(".", 66, y4 + KB_KEY_H / 2);

  tft.fillRoundRect(84, y4, 140, KB_KEY_H, 3, KEY_BG);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_DIM, KEY_BG);
  tft.drawString("SPACE", 154, y4 + KB_KEY_H / 2);

  tft.fillRoundRect(228, y4, 88, KB_KEY_H, 3, GREEN_OK);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(BG_COLOR, GREEN_OK);
  tft.setFreeFont(NULL);
  tft.drawString(setupStep == SETUP_WIFI_SSID ? "NEXT" : "GO", 272, y4 + KB_KEY_H / 2);
}

char getKeyAt(int tx, int ty) {
  const char* r1 = kbShowNum ? kbNum1 : kbRow1;
  const char* r2 = kbShowNum ? kbNum2 : kbRow2;
  const char* r3 = kbShowNum ? kbNum3 : kbRow3;
  int r1Len = strlen(r1);
  int r2Len = strlen(r2);
  int r3Len = strlen(r3);

  int row1X = (320 - r1Len * (KB_KEY_W + KB_GAP)) / 2;
  int row2X = (320 - r2Len * (KB_KEY_W + KB_GAP)) / 2;
  int row3X = kbShowNum ? (320 - r3Len * (KB_KEY_W + KB_GAP)) / 2 : 40;

  int y1 = KB_Y;
  int y2 = KB_Y + KB_ROW_H;
  int y3 = KB_Y + 2 * KB_ROW_H;
  int y4 = KB_Y + 3 * KB_ROW_H;

  if (ty >= y1 && ty < y1 + KB_KEY_H) {
    for (int i = 0; i < r1Len; i++) {
      int kx = row1X + i * (KB_KEY_W + KB_GAP);
      if (tx >= kx && tx < kx + KB_KEY_W) {
        char c = r1[i];
        if (kbShift && !kbShowNum) c = toupper(c);
        return c;
      }
    }
  }

  if (ty >= y2 && ty < y2 + KB_KEY_H) {
    for (int i = 0; i < r2Len; i++) {
      int kx = row2X + i * (KB_KEY_W + KB_GAP);
      if (tx >= kx && tx < kx + KB_KEY_W) {
        char c = r2[i];
        if (kbShift && !kbShowNum) c = toupper(c);
        return c;
      }
    }
  }

  if (ty >= y3 && ty < y3 + KB_KEY_H) {
    if (!kbShowNum && tx >= 4 && tx < 36) return '\x01';

    for (int i = 0; i < r3Len; i++) {
      int kx = row3X + i * (KB_KEY_W + KB_GAP);
      if (tx >= kx && tx < kx + KB_KEY_W) {
        char c = r3[i];
        if (kbShift && !kbShowNum) c = toupper(c);
        return c;
      }
    }

    int bkspX = row3X + r3Len * (KB_KEY_W + KB_GAP) + 4;
    if (tx >= bkspX && tx < bkspX + 44) return '\b';
  }

  if (ty >= y4 && ty < y4 + KB_KEY_H) {
    if (tx >= 4 && tx < 48) return '\x02';
    if (tx >= 52 && tx < 80) return '.';
    if (tx >= 84 && tx < 224) return ' ';
    if (tx >= 228 && tx < 316) return '\n';
  }

  return 0;
}

void handleKeyPress(char key) {
  if (key == 0) return;

  if (key == '\x01') {
    kbShift = !kbShift;
    drawKeyboard();
    return;
  }
  if (key == '\x02') {
    kbShowNum = !kbShowNum;
    kbShift = false;
    drawKeyboard();
    return;
  }
  if (key == '\b') {
    if (inputLen > 0) {
      inputLen--;
      inputBuf[inputLen] = 0;
      if (setupStep == SETUP_WIFI_SSID) drawInputField("WiFi Network Name (SSID)");
      else if (setupStep == SETUP_WIFI_PASS) drawInputField("WiFi Password");
    }
    return;
  }
  if (key == '\n') {
    if (setupStep == SETUP_WIFI_SSID && inputLen > 0) {
      strncpy(savedSSID, inputBuf, sizeof(savedSSID) - 1);
      inputBuf[0] = 0;
      inputLen = 0;
      kbShift = false;
      kbShowNum = false;
      setupStep = SETUP_WIFI_PASS;
      tft.fillScreen(BG_COLOR);
      drawSetupHeader();
      drawInputField("WiFi Password");
      drawKeyboard();
    } else if (setupStep == SETUP_WIFI_PASS) {
      strncpy(savedPass, inputBuf, sizeof(savedPass) - 1);
      inputBuf[0] = 0;
      inputLen = 0;
      setupStep = SETUP_CUSTOMER;
      connectWiFiWithStatus();
    }
    return;
  }

  if (inputLen < MAX_INPUT - 1) {
    inputBuf[inputLen] = key;
    inputLen++;
    inputBuf[inputLen] = 0;
    if (kbShift && !kbShowNum) {
      kbShift = false;
      drawKeyboard();
    }
    if (setupStep == SETUP_WIFI_SSID) drawInputField("WiFi Network Name (SSID)");
    else if (setupStep == SETUP_WIFI_PASS) drawInputField("WiFi Password");
  }
}

// ============================================================
//  Setup header
// ============================================================
void drawSetupHeader() {
  tft.fillRect(0, 0, 320, 34, BG_COLOR);
  tft.setFreeFont(&FreeSansBold9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  tft.drawString("AI IAQ Setup", 10, 17);

  String stepText = "";
  if (setupStep == SETUP_WIFI_SSID) stepText = "Step 1/3";
  else if (setupStep == SETUP_WIFI_PASS) stepText = "Step 2/3";
  else if (setupStep == SETUP_CUSTOMER) stepText = "Step 3/3";

  tft.setTextDatum(MR_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString(stepText, 310, 17);
  tft.drawFastHLine(0, 34, 320, CARD_BORDER);
}

// ============================================================
//  Customer search screen
// ============================================================
void drawCustomerSearch() {
  tft.fillRect(0, 35, 320, 205, BG_COLOR);
  drawSetupHeader();

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("Select Customer", 10, 50);

  tft.fillRoundRect(8, 62, 254, 28, 6, INPUT_BG);
  tft.drawRoundRect(8, 62, 254, 28, 6, BLUE_ACCENT);
  tft.setFreeFont(NULL);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, INPUT_BG);
  String disp = String(inputBuf);
  if (disp.length() > 26) disp = disp.substring(disp.length() - 26);
  disp += "_";
  tft.drawString(disp, 14, 76);

  tft.fillRoundRect(266, 62, 48, 28, 6, BLUE_ACCENT);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, BLUE_ACCENT);
  tft.setFreeFont(NULL);
  tft.drawString("FIND", 290, 76);

  int listY = 96;
  if (searchCount == 0 && inputLen > 0) {
    tft.setFreeFont(NULL);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("No customers found", 160, listY + 30);
  }

  for (int i = searchScroll; i < searchCount && (i - searchScroll) < 5; i++) {
    int ry = listY + (i - searchScroll) * 28;
    tft.fillRoundRect(8, ry, 304, 26, 4, CARD_BG);
    tft.drawRoundRect(8, ry, 304, 26, 4, CARD_BORDER);

    tft.setFreeFont(NULL);
    tft.setTextDatum(ML_DATUM);
    tft.setTextColor(TEXT_WHITE, CARD_BG);
    String n = searchResults[i].name;
    if (n.length() > 24) n = n.substring(0, 24) + "..";
    tft.drawString(n, 14, ry + 10);

    if (searchResults[i].address.length() > 0) {
      tft.setTextColor(TEXT_DIM, CARD_BG);
      String a = searchResults[i].address;
      if (a.length() > 20) a = a.substring(0, 20) + "..";
      tft.drawString(a, 14, ry + 20);
    }
  }
}

void drawCustomerSearchWithKeyboard() {
  tft.fillScreen(BG_COLOR);
  drawSetupHeader();

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("Search Customer", 10, 50);

  tft.fillRoundRect(8, 62, 304, 28, 6, INPUT_BG);
  tft.drawRoundRect(8, 62, 304, 28, 6, BLUE_ACCENT);
  tft.setFreeFont(NULL);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, INPUT_BG);
  String disp = String(inputBuf);
  if (disp.length() > 30) disp = disp.substring(disp.length() - 30);
  disp += "_";
  tft.drawString(disp, 14, 76);

  tft.setFreeFont(NULL);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.setTextDatum(ML_DATUM);
  tft.drawString("Type name then tap GO to search", 10, 100);
  tft.drawString("Or tap GO with empty field for all", 10, 112);

  drawKeyboard();
}

void refreshSearchInput() {
  tft.fillRoundRect(9, 63, 302, 26, 5, INPUT_BG);
  tft.setFreeFont(NULL);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, INPUT_BG);
  String disp = String(inputBuf);
  if (disp.length() > 30) disp = disp.substring(disp.length() - 30);
  disp += "_";
  tft.drawString(disp, 14, 76);
}

bool doCustomerSearch() {
  httpsClient.setInsecure();
  httpsClient.setTimeout(10);
  if (!httpsClient.connect(SERVER_HOST, 443)) return false;

  String path = "/api/esp32/customers";
  if (inputLen > 0) {
    path += "?q=";
    for (int i = 0; i < inputLen; i++) {
      char c = inputBuf[i];
      if (c == ' ') path += "%20";
      else path += c;
    }
  }

  httpsClient.print(String("GET ") + path + " HTTP/1.1\r\n" +
                     "Host: " + SERVER_HOST + "\r\n" +
                     "Connection: close\r\n\r\n");

  while (httpsClient.connected()) {
    String line = httpsClient.readStringUntil('\n');
    if (line == "\r") break;
  }

  String body = "";
  while (httpsClient.available()) body += (char)httpsClient.read();
  httpsClient.stop();

  int jsonStart = body.indexOf('[');
  if (jsonStart > 0) body = body.substring(jsonStart);
  int jsonEnd = body.lastIndexOf(']');
  if (jsonEnd > 0) body = body.substring(0, jsonEnd + 1);

  DynamicJsonDocument doc(4096);
  DeserializationError err = deserializeJson(doc, body);
  if (err) {
    Serial.printf("[Search] JSON error: %s\n", err.c_str());
    return false;
  }

  JsonArray arr = doc.as<JsonArray>();
  searchCount = min((int)arr.size(), MAX_RESULTS);
  for (int i = 0; i < searchCount; i++) {
    searchResults[i].id = arr[i]["id"].as<String>();
    searchResults[i].name = arr[i]["name"].as<String>();
    searchResults[i].address = arr[i]["address"].as<String>();
  }
  searchScroll = 0;
  Serial.printf("[Search] Found %d customers\n", searchCount);
  return true;
}

bool doCustomerSetup(const String& customerId) {
  httpsClient.setInsecure();
  httpsClient.setTimeout(10);
  if (!httpsClient.connect(SERVER_HOST, 443)) return false;

  String payload = "{\"customerId\":\"" + customerId + "\"}";
  httpsClient.print(String("POST /api/esp32/setup HTTP/1.1\r\n") +
                     "Host: " + SERVER_HOST + "\r\n" +
                     "Content-Type: application/json\r\n" +
                     "Content-Length: " + String(payload.length()) + "\r\n" +
                     "Connection: close\r\n\r\n" + payload);

  while (httpsClient.connected()) {
    String line = httpsClient.readStringUntil('\n');
    if (line == "\r") break;
  }

  String body = "";
  while (httpsClient.available()) body += (char)httpsClient.read();
  httpsClient.stop();

  int jsonStart = body.indexOf('{');
  if (jsonStart > 0) body = body.substring(jsonStart);

  DynamicJsonDocument doc(1024);
  DeserializationError err = deserializeJson(doc, body);
  if (err) return false;

  String token = doc["shareToken"].as<String>();
  String name = doc["customerName"].as<String>();

  if (token.length() < 8) return false;

  strncpy(savedToken, token.c_str(), sizeof(savedToken) - 1);
  strncpy(savedCustName, name.c_str(), sizeof(savedCustName) - 1);

  prefs.begin("aiiaq", false);
  prefs.putString("ssid", savedSSID);
  prefs.putString("pass", savedPass);
  prefs.putString("token", savedToken);
  prefs.putString("cust", savedCustName);
  prefs.end();

  Serial.printf("[Setup] Saved: SSID=%s, Token=%s, Customer=%s\n", savedSSID, savedToken, savedCustName);
  return true;
}

// ============================================================
//  WiFi connection with visual status
// ============================================================
void connectWiFiWithStatus() {
  tft.fillScreen(BG_COLOR);
  drawSetupHeader();

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  tft.drawString("Connecting to WiFi...", 160, 80);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString(String(savedSSID), 160, 105);

  WiFi.mode(WIFI_STA);
  WiFi.disconnect(true);
  delay(200);
  WiFi.begin(savedSSID, savedPass);
  unsigned long start = millis();
  int dots = 0;
  while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
    delay(500);
    dots++;
    String dotStr = "";
    for (int i = 0; i < (dots % 4); i++) dotStr += ".";
    tft.fillRect(120, 120, 80, 20, BG_COLOR);
    tft.setFreeFont(NULL);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString(dotStr, 160, 130);
  }

  if (WiFi.status() != WL_CONNECTED) {
    tft.fillRect(0, 70, 320, 120, BG_COLOR);
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(RED_ACCENT, BG_COLOR);
    tft.drawString("WiFi Failed!", 160, 120);
    tft.setTextColor(TEXT_LABEL, BG_COLOR);
    String ssidShow = "SSID: " + String(savedSSID);
    tft.drawString(ssidShow, 160, 142);
    String passLen = "Pass: " + String(strlen(savedPass)) + " chars";
    tft.drawString(passLen, 160, 160);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("Tap to retry", 160, 185);
    Serial.printf("[WiFi] FAILED - SSID='%s' Pass='%s' (len=%d)\n", savedSSID, savedPass, strlen(savedPass));

    while (true) {
      int tx, ty;
      if (getTouchPoint(tx, ty)) {
        delay(300);
        setupStep = SETUP_WIFI_SSID;
        inputBuf[0] = 0;
        inputLen = 0;
        tft.fillScreen(BG_COLOR);
        drawSetupHeader();
        drawInputField("WiFi Network Name (SSID)");
        drawKeyboard();
        return;
      }
      delay(50);
    }
  }

  tft.fillRect(0, 115, 320, 50, BG_COLOR);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(GREEN_OK, BG_COLOR);
  tft.drawString("Connected!", 160, 130);
  delay(800);

  inputBuf[0] = 0;
  inputLen = 0;
  kbShift = false;
  kbShowNum = false;
  drawCustomerSearchWithKeyboard();
}

// ============================================================
//  Customer search touch handling
// ============================================================
void handleCustomerSearchTouch(int tx, int ty) {
  if (searchCount > 0 && ty >= 96 && ty < 96 + 5 * 28) {
    int idx = searchScroll + (ty - 96) / 28;
    if (idx < searchCount) {
      tft.fillScreen(BG_COLOR);
      drawSetupHeader();
      tft.setFreeFont(&FreeSans9pt7b);
      tft.setTextDatum(MC_DATUM);
      tft.setTextColor(TEXT_WHITE, BG_COLOR);
      tft.drawString("Setting up...", 160, 80);
      tft.setTextColor(CYAN_ACCENT, BG_COLOR);
      tft.drawString(searchResults[idx].name, 160, 105);

      if (doCustomerSetup(searchResults[idx].id)) {
        tft.setTextColor(GREEN_OK, BG_COLOR);
        tft.drawString("Ready!", 160, 140);
        delay(1200);
        setupStep = SETUP_DONE;
      } else {
        tft.setTextColor(RED_ACCENT, BG_COLOR);
        tft.drawString("Setup failed. Tap to retry.", 160, 140);
        while (true) {
          int rx, ry;
          if (getTouchPoint(rx, ry)) { delay(300); break; }
          delay(50);
        }
        drawCustomerSearch();
      }
    }
  }
}

// ============================================================
//  Customer search mode with keyboard
// ============================================================
bool customerSearchMode = true;

void handleCustomerSearchKeyPress(char key) {
  if (key == 0) return;

  if (key == '\x01') {
    kbShift = !kbShift;
    drawKeyboard();
    return;
  }
  if (key == '\x02') {
    kbShowNum = !kbShowNum;
    kbShift = false;
    drawKeyboard();
    return;
  }
  if (key == '\b') {
    if (inputLen > 0) {
      inputLen--;
      inputBuf[inputLen] = 0;
      refreshSearchInput();
    }
    return;
  }
  if (key == '\n') {
    tft.fillScreen(BG_COLOR);
    drawSetupHeader();
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, BG_COLOR);
    tft.drawString("Searching...", 160, 120);

    if (doCustomerSearch()) {
      customerSearchMode = false;
      drawCustomerSearch();
    } else {
      tft.setTextColor(RED_ACCENT, BG_COLOR);
      tft.drawString("Search failed", 160, 145);
      delay(1500);
      drawCustomerSearchWithKeyboard();
    }
    return;
  }

  if (inputLen < MAX_INPUT - 1) {
    inputBuf[inputLen] = key;
    inputLen++;
    inputBuf[inputLen] = 0;
    if (kbShift && !kbShowNum) {
      kbShift = false;
      drawKeyboard();
    }
    refreshSearchInput();
  }
}

// ============================================================
//  Normal monitor drawing functions
// ============================================================
uint16_t statusToColor(const String& status) {
  if (status == "fail") return RED_ACCENT;
  if (status == "warning") return AMBER_WARN;
  return GREEN_OK;
}

void drawHeader() {
  tft.fillRect(0, 0, 320, 34, BG_COLOR);
  tft.fillCircle(10, 17, 4, wsConnected ? GREEN_OK : (dataLoaded ? AMBER_WARN : RED_ACCENT));

  tft.setFreeFont(&FreeSansBold9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  String dispName = monitor.customerName.length() > 0 ? monitor.customerName : "AI IAQ";
  if (dispName.length() > 16) dispName = dispName.substring(0, 16) + "..";
  tft.drawString(dispName, 22, 17);

  uint16_t statusColor = statusToColor(monitor.overallStatus);
  String statusText = "GOOD";
  if (monitor.overallStatus == "fail") statusText = "ALERT";
  else if (monitor.overallStatus == "warning") statusText = "CHECK";

  int badgeW = tft.textWidth(statusText) + 16;
  int badgeX = 314 - badgeW;
  tft.fillRoundRect(badgeX, 4, badgeW, 24, 4, statusColor);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(BG_COLOR, statusColor);
  tft.drawString(statusText, badgeX + badgeW / 2, 16);

  tft.drawFastHLine(0, 34, 320, CARD_BORDER);
}

void drawPageDots() {
  if (totalPages <= 1) return;
  int dotY = 232;
  int spacing = 16;
  int totalWidth = totalPages * spacing;
  int startX = (320 - totalWidth) / 2;
  tft.fillRect(0, 224, 320, 16, BG_COLOR);
  for (int i = 0; i < totalPages; i++) {
    int dx = startX + i * spacing + spacing / 2;
    if (i == currentPage) tft.fillCircle(dx, dotY, 4, BLUE_ACCENT);
    else tft.fillCircle(dx, dotY, 3, CARD_BORDER);
  }
}

void drawHomeOverview() {
  tft.fillRect(0, 35, 320, 189, BG_COLOR);
  drawHeader();

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("HOME OVERVIEW", 160, 48);

  if (monitor.deviceCount == 0) {
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("No monitors online", 160, 130);
    drawPageDots();
    return;
  }

  int onlineCount = 0, offlineCount = 0;
  float avgReturn = 0, avgHumidity = 0;
  int returnCount = 0, humidityCount = 0;
  bool anyIssues = false;

  for (int i = 0; i < monitor.deviceCount; i++) {
    if (monitor.devices[i].online) {
      onlineCount++;
      if (monitor.devices[i].hasReturn) { avgReturn += monitor.devices[i].returnTemp; returnCount++; }
      if (monitor.devices[i].hasHumidity) { avgHumidity += monitor.devices[i].humidity; humidityCount++; }
      if (monitor.devices[i].hasTempSplit && (monitor.devices[i].tempSplit < 10 || monitor.devices[i].tempSplit > 30)) anyIssues = true;
    } else { offlineCount++; }
  }
  if (returnCount > 0) avgReturn /= returnCount;
  if (humidityCount > 0) avgHumidity /= humidityCount;

  int cardY = 60;
  int boxW = 148, boxH = 48;

  tft.fillRoundRect(6, cardY, boxW, boxH, 6, CARD_BG);
  tft.drawRoundRect(6, cardY, boxW, boxH, 6, CARD_BORDER);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString("Indoor Temp", 14, cardY + 14);
  tft.setFreeFont(&FreeSansBold12pt7b);
  if (returnCount > 0) {
    tft.setTextColor(GREEN_OK, CARD_BG);
    char buf[10]; dtostrf(avgReturn, 0, 1, buf); strcat(buf, "\xB0""F");
    tft.drawString(buf, 14, cardY + 34);
  } else { tft.setTextColor(TEXT_DIM, CARD_BG); tft.drawString("--", 14, cardY + 34); }

  tft.fillRoundRect(166, cardY, boxW, boxH, 6, CARD_BG);
  tft.drawRoundRect(166, cardY, boxW, boxH, 6, CARD_BORDER);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString("Humidity", 174, cardY + 14);
  tft.setFreeFont(&FreeSansBold12pt7b);
  if (humidityCount > 0) {
    uint16_t rhColor = GREEN_OK;
    if (avgHumidity > 60 || avgHumidity < 30) rhColor = AMBER_WARN;
    if (avgHumidity > 70 || avgHumidity < 20) rhColor = RED_ACCENT;
    tft.setTextColor(rhColor, CARD_BG);
    char buf[10]; dtostrf(avgHumidity, 0, 0, buf); strcat(buf, "%");
    tft.drawString(buf, 174, cardY + 34);
  } else { tft.setTextColor(TEXT_DIM, CARD_BG); tft.drawString("--", 174, cardY + 34); }

  int statY = cardY + boxH + 8;
  tft.fillRoundRect(6, statY, 308, 30, 6, CARD_BG);
  tft.drawRoundRect(6, statY, 308, 30, 6, CARD_BORDER);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString("Systems:", 14, statY + 15);
  tft.setTextColor(GREEN_OK, CARD_BG);
  char sysBuf[32];
  snprintf(sysBuf, sizeof(sysBuf), "%d online", onlineCount);
  tft.drawString(sysBuf, 90, statY + 15);
  if (offlineCount > 0) {
    tft.setTextColor(TEXT_DIM, CARD_BG);
    snprintf(sysBuf, sizeof(sysBuf), "/ %d offline", offlineCount);
    tft.drawString(sysBuf, 170, statY + 15);
  }

  int bannerY = statY + 40;
  if (monitor.overallStatus == "pass" && !anyIssues) {
    tft.fillRoundRect(20, bannerY, 280, 32, 6, tft.color565(0, 20, 0));
    tft.drawRoundRect(20, bannerY, 280, 32, 6, GREEN_OK);
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
    tft.drawString("All Systems Normal", 160, bannerY + 16);
  } else {
    tft.fillRoundRect(20, bannerY, 280, 32, 6, tft.color565(30, 20, 0));
    tft.drawRoundRect(20, bannerY, 280, 32, 6, AMBER_WARN);
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(AMBER_WARN, tft.color565(30, 20, 0));
    tft.drawString("Service Recommended", 160, bannerY + 16);
  }

  drawPageDots();
}

void drawDevicePage(int deviceIndex) {
  if (deviceIndex < 0 || deviceIndex >= monitor.deviceCount) return;
  DeviceData& dev = monitor.devices[deviceIndex];

  tft.fillRect(0, 35, 320, 189, BG_COLOR);
  drawHeader();

  String title = dev.name;
  title.toUpperCase();
  if (title.length() > 20) title = title.substring(0, 20);

  tft.fillCircle(14, 48, 4, dev.online ? GREEN_OK : RED_ACCENT);
  tft.setFreeFont(&FreeSansBold9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString(title, 24, 48);

  if (!dev.online) {
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(MR_DATUM);
    tft.setTextColor(RED_ACCENT, BG_COLOR);
    tft.drawString("OFFLINE", 310, 48);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("This monitor is currently offline.", 160, 120);
    tft.drawString("Data will appear when it reconnects.", 160, 142);
    drawPageDots();
    return;
  }

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MR_DATUM);
  tft.setTextColor(GREEN_OK, BG_COLOR);
  tft.drawString("LIVE", 310, 48);

  int col1 = 6, col2 = 163, boxW = 151, boxH = 42;
  int row1Y = 62, row2Y = 110, infoY = 158;

  auto drawSensorBox = [&](int x, int y, const char* label, float value, bool hasVal, const char* unit, uint16_t valColor = TEXT_WHITE) {
    tft.fillRoundRect(x, y, boxW, boxH, 4, CARD_BG);
    tft.drawRoundRect(x, y, boxW, boxH, 4, CARD_BORDER);
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(ML_DATUM);
    tft.setTextColor(TEXT_LABEL, CARD_BG);
    tft.drawString(label, x + 8, y + 13);
    tft.setFreeFont(&FreeSansBold12pt7b);
    tft.setTextDatum(ML_DATUM);
    if (hasVal) {
      tft.setTextColor(valColor, CARD_BG);
      char buf[16];
      if (strcmp(unit, "%") == 0) dtostrf(value, 0, 0, buf);
      else dtostrf(value, 0, 1, buf);
      strcat(buf, unit);
      tft.drawString(buf, x + 8, y + 32);
    } else {
      tft.setTextColor(TEXT_DIM, CARD_BG);
      tft.drawString("--", x + 8, y + 32);
    }
  };

  uint16_t returnColor = TEXT_WHITE;
  if (dev.hasReturn) {
    if (dev.returnTemp >= 68 && dev.returnTemp <= 76) returnColor = GREEN_OK;
    else if (dev.returnTemp > 80 || dev.returnTemp < 65) returnColor = AMBER_WARN;
    if (dev.returnTemp > 85 || dev.returnTemp < 60) returnColor = RED_ACCENT;
  }

  drawSensorBox(col1, row1Y, "RETURN AIR", dev.returnTemp, dev.hasReturn, "\xB0""F", returnColor);
  drawSensorBox(col2, row1Y, "SUPPLY AIR", dev.supplyTemp, dev.hasSupply, "\xB0""F", CYAN_ACCENT);

  if (dev.hasSuction || dev.hasLiquid) {
    drawSensorBox(col1, row2Y, "SUCTION LINE", dev.suctionLineTemp, dev.hasSuction, "\xB0""F");
    drawSensorBox(col2, row2Y, "LIQUID LINE", dev.liquidLineTemp, dev.hasLiquid, "\xB0""F");
  } else if (dev.hasHumidity || dev.hasOutdoor) {
    drawSensorBox(col1, row2Y, "HUMIDITY", dev.humidity, dev.hasHumidity, "%");
    drawSensorBox(col2, row2Y, "OUTDOOR", dev.outdoorTemp, dev.hasOutdoor, "\xB0""F");
  } else {
    drawSensorBox(col1, row2Y, "HUMIDITY", dev.humidity, dev.hasHumidity, "%");
    drawSensorBox(col2, row2Y, "VOLTAGE", dev.voltage, dev.hasVoltage, "V");
  }

  bool hasAnyInfo = dev.hasTempSplit || dev.hasVoltage || dev.hasPower;
  if (hasAnyInfo) {
    tft.fillRoundRect(col1, infoY, 308, 28, 4, CARD_BG);
    tft.drawRoundRect(col1, infoY, 308, 28, 4, CARD_BORDER);
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(ML_DATUM);
    int infoX = 14;

    if (dev.hasTempSplit) {
      tft.setTextColor(TEXT_LABEL, CARD_BG);
      tft.drawString("Split:", infoX, infoY + 14);
      uint16_t splitColor = GREEN_OK;
      if (dev.tempSplit < 14 || dev.tempSplit > 22) splitColor = AMBER_WARN;
      if (dev.tempSplit < 10 || dev.tempSplit > 30) splitColor = RED_ACCENT;
      tft.setTextColor(splitColor, CARD_BG);
      char spBuf[12]; dtostrf(dev.tempSplit, 0, 1, spBuf); strcat(spBuf, "\xB0""F");
      tft.drawString(spBuf, infoX + 52, infoY + 14);
      infoX = 140;
    }

    if (dev.hasVoltage) {
      tft.setTextColor(TEXT_LABEL, CARD_BG);
      tft.drawString("Volts:", infoX, infoY + 14);
      tft.setTextColor(TEXT_WHITE, CARD_BG);
      char vBuf[10]; dtostrf(dev.voltage, 0, 1, vBuf);
      tft.drawString(vBuf, infoX + 52, infoY + 14);
      infoX = 240;
    }

    if (dev.hasPower) {
      tft.setTextColor(TEXT_LABEL, CARD_BG);
      tft.drawString("Pwr:", infoX, infoY + 14);
      tft.setTextColor(TEXT_WHITE, CARD_BG);
      char pBuf[12]; dtostrf(dev.power, 0, 0, pBuf); strcat(pBuf, "W");
      tft.drawString(pBuf, infoX + 40, infoY + 14);
    }
  }

  drawPageDots();
}

void drawFilterPage() {
  tft.fillRect(0, 35, 320, 189, BG_COLOR);
  drawHeader();

  if (monitor.filterNeeded && !monitor.filterOrdered && !filterOrderSent) {
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(AMBER_WARN, BG_COLOR);
    tft.drawString("FILTER CHANGE NEEDED", 160, 52);

    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextColor(TEXT_LABEL, BG_COLOR);
    tft.drawString("Your system's diagnostics indicate", 160, 76);
    tft.drawString("it's time for a new air filter.", 160, 94);
    tft.drawString("A clean filter improves air quality,", 160, 114);
    tft.drawString("efficiency, and system life.", 160, 132);

    tft.fillRoundRect(50, 150, 220, 48, 8, BLUE_ACCENT);
    tft.setFreeFont(&FreeSansBold12pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, BLUE_ACCENT);
    tft.drawString("TAP TO ORDER", 160, 168);
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextColor(TEXT_DIM, BLUE_ACCENT);
    tft.drawString("NEW FILTER", 160, 188);
    showingFilterPrompt = true;
  } else if (DEMO_FILTER_ALERT && demoFilterStage == 2) {
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, BG_COLOR);
    tft.drawString("FILTER ORDERED", 160, 50);

    tft.fillCircle(160, 96, 26, tft.color565(0, 20, 0));
    tft.drawCircle(160, 96, 26, GREEN_OK);
    tft.setFreeFont(&FreeSansBold18pt7b);
    tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
    tft.drawString("OK", 160, 100);

    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextColor(TEXT_LABEL, BG_COLOR);
    tft.drawString("Your technician has ordered", 160, 136);
    tft.drawString("your new filter. It will be", 160, 154);
    tft.drawString("delivered at your next visit.", 160, 172);

    tft.fillRoundRect(90, 194, 140, 28, 6, tft.color565(40, 40, 40));
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextColor(TEXT_DIM, tft.color565(40, 40, 40));
    tft.drawString("RESET DEMO", 160, 206);
    showingFilterPrompt = false;

  } else if (monitor.filterOrdered || filterOrderSent) {
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, BG_COLOR);
    tft.drawString("FILTER ORDER SUBMITTED", 160, 60);

    tft.fillCircle(160, 108, 22, tft.color565(0, 20, 0));
    tft.drawCircle(160, 108, 22, GREEN_OK);
    tft.setFreeFont(&FreeSansBold12pt7b);
    tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
    tft.drawString("OK", 160, 110);

    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextColor(TEXT_LABEL, BG_COLOR);
    tft.drawString("Your technician has been notified.", 160, 148);
    tft.drawString("A new filter will be delivered", 160, 168);
    tft.drawString("at your next service visit.", 160, 188);
    showingFilterPrompt = false;
  } else {
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, BG_COLOR);
    tft.drawString("AIR FILTER STATUS", 160, 50);

    int filterY = 66;
    int onlineCount = 0;
    for (int i = 0; i < monitor.deviceCount; i++) {
      if (monitor.devices[i].online) onlineCount++;
    }
    int perRow = min(onlineCount, 3);
    int boxW = (perRow > 0) ? min(130, (300 / max(perRow, 1))) : 130;
    int gap = 10;
    int totalW = perRow * boxW + (perRow - 1) * gap;
    int startX = (320 - totalW) / 2;

    int drawn = 0;
    for (int i = 0; i < monitor.deviceCount && drawn < 3; i++) {
      if (!monitor.devices[i].online) continue;
      int bx = startX + drawn * (boxW + gap);
      int by = filterY;

      tft.fillRoundRect(bx, by, boxW, 76, 6, tft.color565(0, 20, 0));
      tft.drawRoundRect(bx, by, boxW, 76, 6, GREEN_OK);
      tft.fillCircle(bx + boxW / 2, by + 28, 14, tft.color565(0, 30, 0));
      tft.drawCircle(bx + boxW / 2, by + 28, 14, GREEN_OK);
      tft.setFreeFont(&FreeSansBold9pt7b);
      tft.setTextDatum(MC_DATUM);
      tft.setTextColor(GREEN_OK, tft.color565(0, 30, 0));
      tft.drawString("OK", bx + boxW / 2, by + 30);

      tft.setFreeFont(&FreeSans9pt7b);
      tft.setTextDatum(MC_DATUM);
      tft.setTextColor(TEXT_LABEL, tft.color565(0, 20, 0));
      String devName = monitor.devices[i].name;
      if (devName.length() > (boxW / 7)) devName = devName.substring(0, boxW / 7);
      tft.drawString(devName, bx + boxW / 2, by + 64);
      drawn++;
    }

    if (drawn == 0) {
      tft.fillCircle(160, 108, 26, tft.color565(0, 20, 0));
      tft.drawCircle(160, 108, 26, GREEN_OK);
      tft.setFreeFont(&FreeSansBold18pt7b);
      tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
      tft.drawString("OK", 160, 112);
    }

    int bottomY = (drawn > 0) ? filterY + 84 : 148;
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextColor(TEXT_LABEL, BG_COLOR);
    tft.setTextDatum(MC_DATUM);
    tft.drawString("All filters performing normally", 160, bottomY);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("Monitored by Absolute Best Air", 160, bottomY + 18);
    showingFilterPrompt = false;
  }

  drawPageDots();
}

const char* weatherDescription(int code) {
  if (code == 0) return "Clear Sky";
  if (code <= 3) return "Partly Cloudy";
  if (code <= 48) return "Foggy";
  if (code <= 55) return "Light Drizzle";
  if (code <= 57) return "Freezing Drizzle";
  if (code <= 61) return "Light Rain";
  if (code <= 65) return "Rain";
  if (code <= 67) return "Freezing Rain";
  if (code <= 71) return "Light Snow";
  if (code <= 75) return "Snow";
  if (code <= 77) return "Snow Grains";
  if (code <= 82) return "Rain Showers";
  if (code <= 86) return "Snow Showers";
  if (code <= 95) return "Thunderstorm";
  if (code <= 99) return "Severe Storm";
  return "Unknown";
}

uint16_t weatherColor(int code) {
  if (code == 0) return 0xFE60;
  if (code <= 3) return CYAN_ACCENT;
  if (code <= 48) return TEXT_DIM;
  if (code <= 67) return BLUE_ACCENT;
  if (code <= 77) return TEXT_WHITE;
  if (code <= 86) return BLUE_ACCENT;
  return RED_ACCENT;
}

void drawWeatherPage() {
  tft.fillRect(0, 35, 320, 189, BG_COLOR);
  drawHeader();

  if (!monitor.weather.hasData) {
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("Weather data unavailable", 160, 120);
    drawPageDots();
    return;
  }

  tft.setFreeFont(&FreeSansBold9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("LOCAL WEATHER", 160, 48);

  uint16_t wColor = weatherColor(monitor.weather.weatherCode);
  tft.setFreeFont(&FreeSansBold18pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  String tempStr = String((int)round(monitor.weather.temperature)) + "F";
  tft.drawString(tempStr, 100, 84);

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextColor(wColor, BG_COLOR);
  tft.drawString(weatherDescription(monitor.weather.weatherCode), 100, 110);

  int col2x = 210;
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);

  tft.setTextColor(TEXT_LABEL, BG_COLOR);
  tft.drawString("Feels Like", col2x, 70);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  tft.drawString(String((int)round(monitor.weather.feelsLike)) + "F", col2x, 88);

  tft.setTextColor(TEXT_LABEL, BG_COLOR);
  tft.drawString("Humidity", col2x, 108);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  tft.drawString(String(monitor.weather.humidity) + "%", col2x, 126);

  int boxY = 144;
  int boxW = 92, boxH = 62, gap = 10;
  int startX = (320 - 3 * boxW - 2 * gap) / 2;

  tft.fillRoundRect(startX, boxY, boxW, boxH, 6, CARD_BG);
  tft.drawRoundRect(startX, boxY, boxW, boxH, 6, CARD_BORDER);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString("Wind", startX + boxW / 2, boxY + 18);
  tft.setTextColor(TEXT_WHITE, CARD_BG);
  tft.drawString(String((int)round(monitor.weather.windSpeed)) + " mph", startX + boxW / 2, boxY + 42);

  int bx2 = startX + boxW + gap;
  tft.fillRoundRect(bx2, boxY, boxW, boxH, 6, CARD_BG);
  tft.drawRoundRect(bx2, boxY, boxW, boxH, 6, CARD_BORDER);
  tft.setTextColor(RED_ACCENT, CARD_BG);
  tft.drawString("High", bx2 + boxW / 2, boxY + 18);
  tft.setTextColor(TEXT_WHITE, CARD_BG);
  tft.drawString(String((int)round(monitor.weather.high)) + "F", bx2 + boxW / 2, boxY + 42);

  int bx3 = bx2 + boxW + gap;
  tft.fillRoundRect(bx3, boxY, boxW, boxH, 6, CARD_BG);
  tft.drawRoundRect(bx3, boxY, boxW, boxH, 6, CARD_BORDER);
  tft.setTextColor(BLUE_ACCENT, CARD_BG);
  tft.drawString("Low", bx3 + boxW / 2, boxY + 18);
  tft.setTextColor(TEXT_WHITE, CARD_BG);
  tft.drawString(String((int)round(monitor.weather.low)) + "F", bx3 + boxW / 2, boxY + 42);

  drawPageDots();
}

// ============================================================
//  Thermostat page (landscape 320x240)
// ============================================================
void saveTstatSettings() {
  prefs.begin("tstat", false);
  prefs.putFloat("spHeat", tstat.setpointHeat);
  prefs.putFloat("spCool", tstat.setpointCool);
  prefs.putFloat("sp", tstat.setpoint);
  prefs.putInt("sysMode", (int)tstat.sysMode);
  prefs.putInt("fanMode", (int)tstat.fanMode);
  prefs.end();
}

void loadTstatSettings() {
  prefs.begin("tstat", true);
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
        tstat.outputHeat = true; tstat.outputFan = true; tstat.lastRunChange = now;
      } else if (tstat.outputHeat && tstat.currentTemp >= tstat.setpointHeat && timeSafe) {
        tstat.outputHeat = false; tstat.outputFan = (tstat.fanMode == FAN_ON); tstat.lastRunChange = now;
      }
      tstat.outputCool = false;
      tstat.runState = tstat.outputHeat ? STATE_HEATING : (tstat.outputFan ? STATE_FAN_ONLY : STATE_IDLE);
      break;
    case MODE_COOL:
      if (!tstat.outputCool && tstat.currentTemp > (tstat.setpointCool + tstat.deadband) && timeSafe) {
        tstat.outputCool = true; tstat.outputFan = true; tstat.lastRunChange = now;
      } else if (tstat.outputCool && tstat.currentTemp <= tstat.setpointCool && timeSafe) {
        tstat.outputCool = false; tstat.outputFan = (tstat.fanMode == FAN_ON); tstat.lastRunChange = now;
      }
      tstat.outputHeat = false;
      tstat.runState = tstat.outputCool ? STATE_COOLING : (tstat.outputFan ? STATE_FAN_ONLY : STATE_IDLE);
      break;
    case MODE_AUTO:
      if (!tstat.outputHeat && !tstat.outputCool) {
        if (tstat.currentTemp < (tstat.setpoint - tstat.deadband - 1) && timeSafe) {
          tstat.outputHeat = true; tstat.outputFan = true; tstat.lastRunChange = now;
        } else if (tstat.currentTemp > (tstat.setpoint + tstat.deadband + 1) && timeSafe) {
          tstat.outputCool = true; tstat.outputFan = true; tstat.lastRunChange = now;
        }
      } else if (tstat.outputHeat && tstat.currentTemp >= tstat.setpoint && timeSafe) {
        tstat.outputHeat = false; tstat.outputFan = (tstat.fanMode == FAN_ON); tstat.lastRunChange = now;
      } else if (tstat.outputCool && tstat.currentTemp <= tstat.setpoint && timeSafe) {
        tstat.outputCool = false; tstat.outputFan = (tstat.fanMode == FAN_ON); tstat.lastRunChange = now;
      }
      tstat.runState = tstat.outputHeat ? STATE_HEATING : tstat.outputCool ? STATE_COOLING : (tstat.outputFan ? STATE_FAN_ONLY : STATE_IDLE);
      break;
  }
  if (tstat.fanMode == FAN_ON && !tstat.outputFan) {
    tstat.outputFan = true;
    if (tstat.runState == STATE_IDLE) tstat.runState = STATE_FAN_ONLY;
  }
  // TODO: digitalWrite relay pins when hardware connected
}

// ============================================================
//  3D Drawing Helpers
// ============================================================

uint16_t darkenColor(uint16_t color, uint8_t amount) {
  uint8_t r = (color >> 11) & 0x1F;
  uint8_t g = (color >> 5)  & 0x3F;
  uint8_t b = color & 0x1F;
  r = r > amount ? r - amount : 0;
  g = g > (amount * 2) ? g - (amount * 2) : 0;
  b = b > amount ? b - amount : 0;
  return (r << 11) | (g << 5) | b;
}

uint16_t lightenColor(uint16_t color, uint8_t amount) {
  uint8_t r = (color >> 11) & 0x1F;
  uint8_t g = (color >> 5)  & 0x3F;
  uint8_t b = color & 0x1F;
  r = (r + amount > 0x1F) ? 0x1F : r + amount;
  g = (g + amount*2 > 0x3F) ? 0x3F : g + amount*2;
  b = (b + amount > 0x1F) ? 0x1F : b + amount;
  return (r << 11) | (g << 5) | b;
}

void draw3DButton(int x, int y, int w, int h, int r, uint16_t faceColor, const char* label, const TFT_eSPI* font_unused, bool raised) {
  if (raised) {
    tft.fillRoundRect(x + 2, y + 3, w, h, r, SHADOW_DARK);
    tft.fillRoundRect(x + 1, y + 2, w, h, r, SHADOW_MED);
  }
  tft.fillRoundRect(x, y, w, h, r, faceColor);
  uint16_t hiColor = lightenColor(faceColor, 4);
  uint16_t loColor = darkenColor(faceColor, 6);
  tft.drawFastHLine(x + r, y + 1, w - 2*r, hiColor);
  tft.drawFastVLine(x + 1, y + r, h - 2*r, hiColor);
  tft.drawFastHLine(x + r, y + h - 2, w - 2*r, loColor);
  tft.drawFastVLine(x + w - 2, y + r, h - 2*r, loColor);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, faceColor);
  tft.drawString(label, x + w/2, y + h/2);
}

void draw3DPanel(int x, int y, int w, int h, int r) {
  tft.fillRoundRect(x + 2, y + 2, w, h, r, SHADOW_DARK);
  tft.fillRoundRect(x, y, w, h, r, PANEL_BG);
  tft.drawRoundRect(x, y, w, h, r, HIGHLIGHT_EDGE);
  tft.drawFastHLine(x + r, y + 1, w - 2*r, PANEL_LIGHT);
  tft.drawFastVLine(x + 1, y + r, h - 2*r, PANEL_LIGHT);
}

void draw3DBottomButton(int x, int y, int w, int h, int r, uint16_t borderColor, const char* label) {
  tft.fillRoundRect(x + 1, y + 2, w, h, r, SHADOW_DARK);
  tft.fillRoundRect(x, y, w, h, r, PANEL_BG);
  tft.drawRoundRect(x, y, w, h, r, borderColor);
  tft.drawFastHLine(x + r, y + 1, w - 2*r, lightenColor(PANEL_BG, 3));
  tft.setFreeFont(NULL);
  tft.setTextSize(1);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(borderColor, PANEL_BG);
  tft.drawString(label, x + w/2, y + h/2);
}

void drawInsetWell(int x, int y, int w, int h, int r) {
  tft.drawRoundRect(x - 1, y - 1, w + 2, h + 2, r, SHADOW_DARK);
  tft.fillRoundRect(x, y, w, h, r, darkenColor(BG_COLOR, 2));
  tft.drawFastHLine(x + r, y, w - 2*r, SHADOW_MED);
  tft.drawFastVLine(x, y + r, h - 2*r, SHADOW_MED);
  tft.drawFastHLine(x + r, y + h - 1, w - 2*r, HIGHLIGHT_EDGE);
}

void drawStatusDot3D(int cx, int cy, int r, uint16_t color) {
  tft.fillCircle(cx + 1, cy + 1, r, SHADOW_DARK);
  tft.fillCircle(cx, cy, r, color);
  tft.fillCircle(cx - 1, cy - 1, r/2, lightenColor(color, 8));
}

// ============================================================
//  Thermostat Page Drawing (3D styled)
// ============================================================

bool tstatFrameDrawn = false;

void drawTstatFrame() {
  tft.fillScreen(BG_COLOR);
  for (int i = 0; i < 240; i += 2) {
    uint16_t lineColor = (i < 120) ? TSTAT_BG_GRAD2 : BG_COLOR;
    tft.drawFastHLine(0, i, 320, lineColor);
  }

  draw3DPanel(2, 2, 316, 26, 4);
  draw3DPanel(4, 34, 170, 170, 8);
  drawInsetWell(14, 44, 150, 100, 6);
  draw3DPanel(180, 34, 136, 170, 8);

  tft.setFreeFont(&FreeSansBold18pt7b);
  draw3DButton(192, 42, 112, 48, 8, ORANGE_HEAT, "+", NULL, true);
  draw3DButton(192, 152, 112, 48, 8, TSTAT_BLUE, "-", NULL, true);

  drawInsetWell(207, 96, 82, 50, 6);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(TC_DATUM);
  tft.setTextColor(TEXT_DIM, darkenColor(BG_COLOR, 2));
  tft.drawString("SET", 248, 98);

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextColor(TEXT_DIM, darkenColor(BG_COLOR, 2));
  tft.drawString("\xB0""F", 140, 78);

  draw3DPanel(2, 208, 316, 30, 4);

  tstatFrameDrawn = true;
}

void drawTstatDynamic() {
  const char* modeStr;
  uint16_t modeColor;
  switch (tstat.sysMode) {
    case MODE_HEAT: modeStr = "HEAT"; modeColor = ORANGE_HEAT; break;
    case MODE_COOL: modeStr = "COOL"; modeColor = TSTAT_BLUE; break;
    case MODE_AUTO: modeStr = "AUTO"; modeColor = GREEN_OK; break;
    default:        modeStr = "OFF";  modeColor = TEXT_DIM; break;
  }

  // Mode badge in top bar
  tft.fillRoundRect(6, 5, 60, 20, 4, modeColor);
  tft.drawRoundRect(6, 5, 60, 20, 4, lightenColor(modeColor, 4));
  tft.drawFastHLine(10, 6, 52, lightenColor(modeColor, 8));
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(BG_COLOR, modeColor);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.drawString(modeStr, 36, 15);

  // Fan status
  tft.fillRect(80, 5, 80, 20, PANEL_BG);
  tft.setTextColor(tstat.fanMode == FAN_ON ? GREEN_OK : TEXT_DIM, PANEL_BG);
  tft.drawString(tstat.fanMode == FAN_ON ? "FAN ON" : "FAN AUTO", 120, 15);

  // Running state
  tft.fillRect(210, 5, 90, 20, PANEL_BG);
  if (tstat.runState != STATE_IDLE) {
    const char* runStr;
    uint16_t runColor;
    switch (tstat.runState) {
      case STATE_HEATING:  runStr = "HEATING";  runColor = ORANGE_HEAT; break;
      case STATE_COOLING:  runStr = "COOLING";  runColor = TSTAT_BLUE; break;
      case STATE_FAN_ONLY: runStr = "FAN";      runColor = GREEN_OK; break;
      default:             runStr = "";          runColor = TEXT_DIM; break;
    }
    drawStatusDot3D(222, 15, 4, runColor);
    tft.setTextColor(runColor, PANEL_BG);
    tft.drawString(runStr, 270, 15);
  }

  drawStatusDot3D(308, 15, 4, (WiFi.status() == WL_CONNECTED) ? GREEN_OK : RED_ACCENT);

  // Current temp — clear the well interior, then draw
  uint16_t wellBg = darkenColor(BG_COLOR, 2);
  tft.fillRoundRect(15, 55, 148, 85, 4, wellBg);

  tft.setTextDatum(MC_DATUM);
  if (tstat.sensorOk) {
    uint16_t tempColor = TEXT_WHITE;
    if (tstat.runState == STATE_HEATING) tempColor = ORANGE_HEAT;
    else if (tstat.runState == STATE_COOLING) tempColor = TSTAT_BLUE;

    tft.setFreeFont(&FreeSansBold24pt7b);
    char tempBuf[8];
    snprintf(tempBuf, sizeof(tempBuf), "%.0f", tstat.currentTemp);
    tft.setTextColor(SHADOW_DARK, wellBg);
    tft.drawString(tempBuf, 90, 97);
    tft.setTextColor(tempColor, wellBg);
    tft.drawString(tempBuf, 89, 95);
  } else {
    tft.setFreeFont(&FreeSansBold18pt7b);
    tft.setTextColor(RED_ACCENT, wellBg);
    tft.drawString("ERR", 89, 95);
  }

  // Humidity chip
  char humBuf[16];
  snprintf(humBuf, sizeof(humBuf), "%.0f%% RH", tstat.currentHumidity);
  int humW = 90, humH = 24;
  int humX = 89 - humW/2, humY = 155;
  tft.fillRoundRect(humX + 1, humY + 2, humW, humH, 6, SHADOW_DARK);
  tft.fillRoundRect(humX, humY, humW, humH, 6, PANEL_BG);
  tft.drawRoundRect(humX, humY, humW, humH, 6, HIGHLIGHT_EDGE);
  tft.drawFastHLine(humX + 6, humY + 1, humW - 12, PANEL_LIGHT);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT, PANEL_BG);
  tft.drawString(humBuf, humX + humW/2, humY + humH/2);

  // Setpoint value — clear well interior, then draw
  tft.fillRoundRect(208, 112, 80, 32, 4, wellBg);

  float displaySP;
  uint16_t spColor;
  if (tstat.sysMode == MODE_HEAT) { displaySP = tstat.setpointHeat; spColor = ORANGE_HEAT; }
  else if (tstat.sysMode == MODE_COOL) { displaySP = tstat.setpointCool; spColor = TSTAT_BLUE; }
  else { displaySP = tstat.setpoint; spColor = tstat.sysMode == MODE_AUTO ? GREEN_OK : TEXT_DIM; }

  tft.setFreeFont(&FreeSansBold18pt7b);
  tft.setTextDatum(MC_DATUM);
  char spBuf[8];
  snprintf(spBuf, sizeof(spBuf), "%.0f", displaySP);
  tft.setTextColor(SHADOW_DARK, wellBg);
  tft.drawString(spBuf, 249, 132);
  tft.setTextColor(spColor, wellBg);
  tft.drawString(spBuf, 248, 131);

  // Bottom bar buttons
  draw3DBottomButton(6, 212, 90, 22, 4, modeColor, "MODE");
  draw3DBottomButton(104, 212, 90, 22, 4, TEXT_DIM, "FAN");

  int onCnt = 0;
  for (int i = 0; i < monitor.deviceCount; i++) if (monitor.devices[i].online) onCnt++;
  char monBuf[20];
  snprintf(monBuf, sizeof(monBuf), "MONITORS (%d)", onCnt);
  draw3DBottomButton(202, 212, 112, 22, 4, CYAN_ACCENT, monBuf);
}

void drawThermostatPage() {
  if (!tstatFrameDrawn) drawTstatFrame();
  drawTstatDynamic();
}

// ============================================================
//  Mode / Fan select screens (3D styled)
// ============================================================

void drawTstatModeSelect() {
  tft.fillScreen(BG_COLOR);

  draw3DPanel(20, 4, 280, 30, 6);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, PANEL_BG);
  tft.drawString("System Mode", 160, 19);

  int btnW = 160, btnH = 36, startX = 80, gap = 8;
  int y = 42;

  uint16_t colors[] = { TSTAT_BLUE, ORANGE_HEAT, GREEN_OK, TEXT_DIM };
  const char* labels[] = { "COOL", "HEAT", "AUTO", "OFF" };
  SystemMode modes[] = { MODE_COOL, MODE_HEAT, MODE_AUTO, MODE_OFF };

  for (int i = 0; i < 4; i++) {
    bool active = (tstat.sysMode == modes[i]);
    tft.setFreeFont(&FreeSans9pt7b);
    if (active) {
      draw3DButton(startX, y, btnW, btnH, 8, colors[i], labels[i], NULL, true);
    } else {
      tft.fillRoundRect(startX + 1, y + 2, btnW, btnH, 8, SHADOW_DARK);
      tft.fillRoundRect(startX, y, btnW, btnH, 8, PANEL_BG);
      tft.drawRoundRect(startX, y, btnW, btnH, 8, colors[i]);
      tft.drawFastHLine(startX + 8, y + 1, btnW - 16, PANEL_LIGHT);
      tft.setTextDatum(MC_DATUM);
      tft.setTextColor(colors[i], PANEL_BG);
      tft.drawString(labels[i], startX + btnW/2, y + btnH/2);
    }
    y += btnH + gap;
  }

  draw3DBottomButton(120, 215, 80, 22, 4, TEXT_LABEL, "BACK");
}

void drawTstatFanSelect() {
  tft.fillScreen(BG_COLOR);

  draw3DPanel(20, 10, 280, 30, 6);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, PANEL_BG);
  tft.drawString("Fan Mode", 160, 25);

  int btnW = 160, btnH = 50, startX = 80, gap = 16;
  int y = 55;

  tft.setFreeFont(&FreeSans9pt7b);
  bool autoActive = (tstat.fanMode == FAN_AUTO);
  if (autoActive) {
    draw3DButton(startX, y, btnW, btnH, 8, TSTAT_BLUE, "AUTO", NULL, true);
  } else {
    tft.fillRoundRect(startX + 1, y + 2, btnW, btnH, 8, SHADOW_DARK);
    tft.fillRoundRect(startX, y, btnW, btnH, 8, PANEL_BG);
    tft.drawRoundRect(startX, y, btnW, btnH, 8, TSTAT_BLUE);
    tft.drawFastHLine(startX + 8, y + 1, btnW - 16, PANEL_LIGHT);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TSTAT_BLUE, PANEL_BG);
    tft.drawString("AUTO", startX + btnW/2, y + btnH/2);
  }

  y += btnH + gap;
  bool onActive = (tstat.fanMode == FAN_ON);
  if (onActive) {
    draw3DButton(startX, y, btnW, btnH, 8, GREEN_OK, "ON", NULL, true);
  } else {
    tft.fillRoundRect(startX + 1, y + 2, btnW, btnH, 8, SHADOW_DARK);
    tft.fillRoundRect(startX, y, btnW, btnH, 8, PANEL_BG);
    tft.drawRoundRect(startX, y, btnW, btnH, 8, GREEN_OK);
    tft.drawFastHLine(startX + 8, y + 1, btnW - 16, PANEL_LIGHT);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, PANEL_BG);
    tft.drawString("ON", startX + btnW/2, y + btnH/2);
  }

  draw3DBottomButton(120, 215, 80, 22, 4, TEXT_LABEL, "BACK");
}

bool handleThermostatTouch(int tx, int ty) {
  if (tstatScreen == TSTAT_MODE_SELECT) {
    int btnW = 160, btnH = 36, startX = 80, gap = 8;
    int y = 42;
    SystemMode modes[] = { MODE_COOL, MODE_HEAT, MODE_AUTO, MODE_OFF };
    for (int i = 0; i < 4; i++) {
      if (tx >= startX && tx < startX + btnW && ty >= y && ty < y + btnH) {
        tstat.sysMode = modes[i];
        if (tstat.sysMode == MODE_OFF) tstat.runState = STATE_IDLE;
        saveTstatSettings();
        tstatScreen = TSTAT_MAIN;
        drawThermostatPage();
        return true;
      }
      y += btnH + gap;
    }
    if (tx >= 120 && tx < 200 && ty >= 215 && ty < 237) {
      tstatScreen = TSTAT_MAIN;
      drawThermostatPage();
      return true;
    }
    return true;
  }

  if (tstatScreen == TSTAT_FAN_SELECT) {
    int btnW = 160, btnH = 50, startX = 80, gap = 16;
    if (tx >= startX && tx < startX + btnW && ty >= 55 && ty < 55 + btnH) {
      tstat.fanMode = FAN_AUTO;
      saveTstatSettings();
      tstatScreen = TSTAT_MAIN;
      drawThermostatPage();
      return true;
    }
    if (tx >= startX && tx < startX + btnW && ty >= 55 + btnH + gap && ty < 55 + 2*btnH + gap) {
      tstat.fanMode = FAN_ON;
      saveTstatSettings();
      tstatScreen = TSTAT_MAIN;
      drawThermostatPage();
      return true;
    }
    if (tx >= 120 && tx < 200 && ty >= 215 && ty < 237) {
      tstatScreen = TSTAT_MAIN;
      drawThermostatPage();
      return true;
    }
    return true;
  }

  // Main thermostat screen touches
  // Up button (+) — 3D button at 192,42 size 112x48
  if (tx >= 192 && tx < 304 && ty >= 42 && ty < 90) {
    if (tstat.sysMode == MODE_HEAT) tstat.setpointHeat = min(90.0f, tstat.setpointHeat + 1.0f);
    else if (tstat.sysMode == MODE_COOL) tstat.setpointCool = min(90.0f, tstat.setpointCool + 1.0f);
    else if (tstat.sysMode == MODE_AUTO) tstat.setpoint = min(90.0f, tstat.setpoint + 1.0f);
    saveTstatSettings();
    drawThermostatPage();
    return true;
  }

  // Down button (-) — 3D button at 192,152 size 112x48
  if (tx >= 192 && tx < 304 && ty >= 152 && ty < 200) {
    if (tstat.sysMode == MODE_HEAT) tstat.setpointHeat = max(50.0f, tstat.setpointHeat - 1.0f);
    else if (tstat.sysMode == MODE_COOL) tstat.setpointCool = max(60.0f, tstat.setpointCool - 1.0f);
    else if (tstat.sysMode == MODE_AUTO) tstat.setpoint = max(60.0f, tstat.setpoint - 1.0f);
    saveTstatSettings();
    drawThermostatPage();
    return true;
  }

  // Mode button — 3D bottom button at 6,212 size 90x22
  if (tx >= 6 && tx < 96 && ty >= 208 && ty < 240) {
    tstatScreen = TSTAT_MODE_SELECT;
    tstatFrameDrawn = false;
    drawTstatModeSelect();
    return true;
  }

  // Fan button — 3D bottom button at 104,212 size 90x22
  if (tx >= 104 && tx < 194 && ty >= 208 && ty < 240) {
    tstatScreen = TSTAT_FAN_SELECT;
    tstatFrameDrawn = false;
    drawTstatFanSelect();
    return true;
  }

  // Monitor button — 3D bottom button at 202,212 size 112x22
  if (tx >= 202 && tx < 314 && ty >= 208 && ty < 240) {
    tstatFrameDrawn = false;
    onThermostatPage = false;
    currentPage = 0;
    recalcTotalPages();
    drawCurrentPage();
    return true;
  }

  return false;
}

void drawCurrentPage() {
  if (currentPage == 0) drawHomeOverview();
  else if (currentPage <= monitor.deviceCount) drawDevicePage(currentPage - 1);
  else if (currentPage == monitor.deviceCount + 1) drawWeatherPage();
  else drawFilterPage();
}

void recalcTotalPages() {
  totalPages = 1 + monitor.deviceCount + 1 + 1;
}

// ============================================================
//  Data Fetching
// ============================================================
bool fetchMonitoringData() {
  httpsClient.setInsecure();
  httpsClient.setTimeout(10);
  if (!httpsClient.connect(SERVER_HOST, 443)) {
    Serial.println("[HTTP] Connect failed");
    return false;
  }

  String path = String("/api/shared/") + String(savedToken) + "/monitoring";
  if (DEMO_FILTER_ALERT) path += "?demo=filter";
  httpsClient.print(String("GET ") + path + " HTTP/1.1\r\n" +
                     "Host: " + SERVER_HOST + "\r\n" +
                     "Connection: close\r\n\r\n");

  while (httpsClient.connected()) {
    String line = httpsClient.readStringUntil('\n');
    if (line == "\r") break;
  }

  String body = "";
  while (httpsClient.available()) body += (char)httpsClient.read();
  httpsClient.stop();

  if (body.length() < 10) return false;

  if (body.length() > 0) {
    int firstNewline = body.indexOf("\r\n");
    if (firstNewline > 0 && firstNewline < 10) {
      String possibleHex = body.substring(0, firstNewline);
      bool isHex = true;
      for (int i = 0; i < (int)possibleHex.length(); i++) {
        if (!isxdigit(possibleHex.charAt(i))) { isHex = false; break; }
      }
      if (isHex) {
        body = body.substring(firstNewline + 2);
        int endChunk = body.lastIndexOf("\r\n0\r\n");
        if (endChunk > 0) body = body.substring(0, endChunk);
      }
    }
  }

  int jsonStart = body.indexOf('{');
  if (jsonStart > 0) body = body.substring(jsonStart);

  DynamicJsonDocument doc(16384);
  DeserializationError err = deserializeJson(doc, body);
  if (err) {
    Serial.printf("[HTTP] JSON error: %s\n", err.c_str());
    return false;
  }

  JsonObject customer = doc["customer"];
  if (!customer.isNull()) monitor.customerName = customer["name"].as<String>();
  monitor.sessionId = doc["sessionId"].as<String>();
  monitor.overallStatus = doc["overallStatus"].as<String>();
  monitor.filterNeeded = doc["filterNeeded"] | false;
  if (DEMO_FILTER_ALERT && demoFilterStage == 0) {
    monitor.filterOrdered = false;
    filterOrderSent = false;
  } else {
    monitor.filterOrdered = doc["filterAlreadyOrdered"] | false;
  }

  JsonArray devices = doc["devices"];
  monitor.deviceCount = min((int)devices.size(), MAX_DEVICES);

  for (int i = 0; i < monitor.deviceCount; i++) {
    JsonObject d = devices[i];
    monitor.devices[i].name = d["name"].as<String>();
    monitor.devices[i].deviceType = d["deviceType"].as<String>();
    monitor.devices[i].online = d["online"] | false;

    monitor.devices[i].hasSupply = !d["supplyTemp"].isNull();
    if (monitor.devices[i].hasSupply) monitor.devices[i].supplyTemp = d["supplyTemp"].as<float>();
    monitor.devices[i].hasReturn = !d["returnTemp"].isNull();
    if (monitor.devices[i].hasReturn) monitor.devices[i].returnTemp = d["returnTemp"].as<float>();
    monitor.devices[i].hasSuction = !d["suctionLineTemp"].isNull();
    if (monitor.devices[i].hasSuction) monitor.devices[i].suctionLineTemp = d["suctionLineTemp"].as<float>();
    monitor.devices[i].hasLiquid = !d["liquidLineTemp"].isNull();
    if (monitor.devices[i].hasLiquid) monitor.devices[i].liquidLineTemp = d["liquidLineTemp"].as<float>();
    monitor.devices[i].hasHumidity = !d["humidity"].isNull();
    if (monitor.devices[i].hasHumidity) monitor.devices[i].humidity = d["humidity"].as<float>();
    monitor.devices[i].hasOutdoor = !d["outdoorTemp"].isNull();
    if (monitor.devices[i].hasOutdoor) monitor.devices[i].outdoorTemp = d["outdoorTemp"].as<float>();
    monitor.devices[i].hasVoltage = !d["voltage"].isNull();
    if (monitor.devices[i].hasVoltage) monitor.devices[i].voltage = d["voltage"].as<float>();
    monitor.devices[i].hasPower = !d["power"].isNull();
    if (monitor.devices[i].hasPower) monitor.devices[i].power = d["power"].as<float>();
    monitor.devices[i].hasTempSplit = !d["tempSplit"].isNull();
    if (monitor.devices[i].hasTempSplit) monitor.devices[i].tempSplit = d["tempSplit"].as<float>();
  }

  JsonObject weather = doc["weather"];
  if (!weather.isNull()) {
    monitor.weather.hasData = true;
    monitor.weather.temperature = weather["temperature"] | 0.0f;
    monitor.weather.feelsLike = weather["feelsLike"] | 0.0f;
    monitor.weather.humidity = weather["humidity"] | 0;
    monitor.weather.windSpeed = weather["windSpeed"] | 0.0f;
    monitor.weather.weatherCode = weather["weatherCode"] | 0;
    monitor.weather.high = weather["high"] | 0.0f;
    monitor.weather.low = weather["low"] | 0.0f;
  } else {
    monitor.weather.hasData = false;
  }

  recalcTotalPages();
  dataLoaded = true;
  Serial.printf("[HTTP] Loaded: %s, %d devices, status=%s, weather=%s\n",
    monitor.customerName.c_str(), monitor.deviceCount, monitor.overallStatus.c_str(),
    monitor.weather.hasData ? "yes" : "no");
  return true;
}

// ============================================================
//  Filter Order
// ============================================================
void submitFilterOrder() {
  Serial.println("[HTTP] Submitting filter order...");
  httpsClient.setInsecure();
  httpsClient.setTimeout(10);
  if (!httpsClient.connect(SERVER_HOST, 443)) return;

  String path = String("/api/shared/") + String(savedToken) + "/filter-order";
  String payload = "{}";
  httpsClient.print(String("POST ") + path + " HTTP/1.1\r\n" +
                     "Host: " + SERVER_HOST + "\r\n" +
                     "Content-Type: application/json\r\n" +
                     "Content-Length: " + String(payload.length()) + "\r\n" +
                     "Connection: close\r\n\r\n" + payload);

  while (httpsClient.connected()) {
    String line = httpsClient.readStringUntil('\n');
    if (line == "\r") break;
  }
  String body = "";
  while (httpsClient.available()) body += (char)httpsClient.read();
  httpsClient.stop();

  Serial.printf("[HTTP] Filter order: %s\n", body.substring(0, 200).c_str());
  filterOrderSent = true;
  monitor.filterOrdered = true;
}

// ============================================================
//  WebSocket
// ============================================================
void onWsMessage(websockets::WebsocketsMessage msg) {
  DynamicJsonDocument doc(8192);
  DeserializationError err = deserializeJson(doc, msg.data());
  if (err) return;

  const char* type = doc["type"];
  if (!type) return;

  if (strcmp(type, "subscribed") == 0) { wsConnected = true; drawCurrentPage(); }
  else if (strcmp(type, "shelly_update") == 0 || strcmp(type, "reading_update") == 0) {
    fetchMonitoringData(); drawCurrentPage();
  }
  else if (strcmp(type, "filter_order") == 0) {
    monitor.filterOrdered = true;
    if (DEMO_FILTER_ALERT) demoFilterStage = 1;
    if (currentPage == totalPages - 1) drawFilterPage();
  }
  else if (strcmp(type, "filter_order_status") == 0) {
    const char* status = doc["status"];
    if (status && (strcmp(status, "ordered") == 0 || strcmp(status, "completed") == 0)) {
      if (DEMO_FILTER_ALERT) {
        demoFilterStage = 2;
      }
      monitor.filterOrdered = true;
      if (currentPage == totalPages - 1) drawFilterPage();
    }
  }
  else if (strcmp(type, "error") == 0) { wsConnected = false; drawHeader(); }
}

void onWsEvent(websockets::WebsocketsEvent event, String data) {
  if (event == websockets::WebsocketsEvent::ConnectionOpened) {
    wsConnected = true;
    if (monitor.sessionId.length() > 0) {
      DynamicJsonDocument sub(256);
      sub["type"] = "subscribe";
      sub["sessionId"] = monitor.sessionId;
      sub["role"] = "viewer";
      String payload;
      serializeJson(sub, payload);
      wsClient.send(payload);
    }
  }
  else if (event == websockets::WebsocketsEvent::ConnectionClosed) { wsConnected = false; drawHeader(); }
}

bool connectWebSocket() {
  wsClient.onMessage(onWsMessage);
  wsClient.onEvent(onWsEvent);
  wsClient.setInsecure();
  return wsClient.connect(WS_URL);
}

// ============================================================
//  Touch handling - normal mode
// ============================================================
void checkTouch() {
  int tx, ty;
  if (!getTouchPoint(tx, ty)) return;

  lastTouchTime = millis();

  // If screensaver is active, exit on any touch
  if (screensaverActive) {
    exitScreensaver();
    delay(400);
    return;
  }

  // If on thermostat page, handle thermostat touches
  if (onThermostatPage) {
    handleThermostatTouch(tx, ty);
    delay(300);
    return;
  }

  // Monitoring pages touch handling
  if (currentPage == totalPages - 1) {
    if (showingFilterPrompt && ty >= 150 && ty <= 198 && tx >= 50 && tx <= 270) {
      showingFilterPrompt = false;
      if (DEMO_FILTER_ALERT) demoFilterStage = 1;
      submitFilterOrder();
      drawFilterPage();
      delay(600);
      return;
    }
    if (DEMO_FILTER_ALERT && demoFilterStage == 2 && ty >= 194 && ty <= 222 && tx >= 90 && tx <= 230) {
      demoFilterStage = 0;
      filterOrderSent = false;
      monitor.filterOrdered = false;
      monitor.filterNeeded = true;
      Serial.println("[Demo] Filter demo reset");
      drawFilterPage();
      delay(600);
      return;
    }
  }

  // Advance monitoring page; if past last page, return to thermostat
  currentPage++;
  if (currentPage >= totalPages) {
    onThermostatPage = true;
    tstatScreen = TSTAT_MAIN;
    drawThermostatPage();
  } else {
    lastPageSwitch = millis();
    drawCurrentPage();
  }
  delay(400);
}

// ============================================================
//  Screensaver — flowing waves + circuit particles + AI IAQ
// ============================================================

void initSSParticles() {
  uint16_t colors[] = { CYAN_ACCENT, TSTAT_BLUE, BLUE_ACCENT, 0x2D7F, 0x07BF };
  for (int i = 0; i < SS_NUM_PARTICLES; i++) {
    ssParticles[i].x = random(0, 320);
    ssParticles[i].y = random(0, 240);
    ssParticles[i].vx = (random(-20, 21)) * 0.1;
    ssParticles[i].vy = (random(-10, 11)) * 0.1;
    ssParticles[i].color = colors[random(0, 5)];
    ssParticles[i].size = random(1, 4);
  }
}

void startScreensaver() {
  screensaverActive = true;
  ssWavePhase = 0;
  ssPulse = 0;
  ssPulseUp = true;
  initSSParticles();
  tft.fillScreen(0x0000);
}

void drawSSWaves(float phase) {
  for (int wave = 0; wave < 3; wave++) {
    float amp = 18 + wave * 8;
    float freq = 0.02 + wave * 0.005;
    float yBase = 95 + wave * 30;
    float phaseOff = wave * 1.2;
    uint16_t waveColor;
    switch (wave) {
      case 0: waveColor = TSTAT_BLUE; break;
      case 1: waveColor = CYAN_ACCENT; break;
      default: waveColor = 0x2D7F; break;
    }
    uint16_t dimColor = darkenColor(waveColor, 4);

    for (int x = 0; x < 320; x++) {
      float y1 = yBase + sin((x * freq) + phase + phaseOff) * amp;
      float y2 = yBase + sin((x * freq) + phase + phaseOff + 0.3) * (amp - 4);
      tft.drawPixel(x, (int)y1, waveColor);
      tft.drawPixel(x, (int)y2, dimColor);
    }
  }
}

void drawSSParticles() {
  for (int i = 0; i < SS_NUM_PARTICLES; i++) {
    SSParticle &p = ssParticles[i];
    tft.fillRect((int)p.x, (int)p.y, p.size, p.size, 0x0000);

    p.x += p.vx;
    p.y += p.vy;

    if (p.x < -5) p.x = 324;
    if (p.x > 324) p.x = -5;
    if (p.y < -5) p.y = 244;
    if (p.y > 244) p.y = -5;

    tft.fillCircle((int)p.x, (int)p.y, p.size, p.color);
    if (p.size >= 2) {
      tft.drawPixel((int)p.x - 1, (int)p.y - 1, lightenColor(p.color, 6));
    }

    if (random(0, 40) == 0) {
      int nx = (int)p.x + random(-15, 16);
      int ny = (int)p.y + random(-15, 16);
      if (nx >= 0 && nx < 320 && ny >= 0 && ny < 240) {
        tft.drawLine((int)p.x, (int)p.y, nx, ny, darkenColor(p.color, 6));
      }
    }
  }
}

void drawSSText(uint8_t pulse) {
  uint8_t baseBright = 8;
  uint8_t glow = baseBright + (pulse >> 2);
  if (glow > 0x1F) glow = 0x1F;
  uint16_t aiColor = (0 << 11) | ((glow * 2) << 5) | glow;
  uint16_t iaqColor = (0 << 11) | ((glow * 2) << 5) | (glow > 0x10 ? 0x1F : glow + 0x0F);

  tft.setTextDatum(MC_DATUM);
  tft.setFreeFont(&FreeSansBold18pt7b);

  tft.setTextColor(0x0000);
  tft.drawString("AI", 133, 192);
  tft.drawString("IAQ", 197, 192);

  tft.setTextColor(darkenColor(BLUE_ACCENT, 4));
  tft.drawString("AI", 132, 191);
  tft.setTextColor(aiColor);
  tft.drawString("AI", 131, 190);

  tft.setTextColor(darkenColor(CYAN_ACCENT, 4));
  tft.drawString("IAQ", 196, 191);
  tft.setTextColor(iaqColor);
  tft.drawString("IAQ", 195, 190);
}

void updateScreensaver() {
  tft.fillScreen(0x0000);

  drawSSWaves(ssWavePhase);
  ssWavePhase += 0.08;

  drawSSParticles();

  if (ssPulseUp) {
    ssPulse += 3;
    if (ssPulse >= 250) ssPulseUp = false;
  } else {
    ssPulse -= 3;
    if (ssPulse <= 10) ssPulseUp = true;
  }
  drawSSText(ssPulse);
}

void exitScreensaver() {
  screensaverActive = false;
  tstatFrameDrawn = false;
  onThermostatPage = true;
  tstatScreen = TSTAT_MAIN;
  drawThermostatPage();
}

// ============================================================
//  Splash screen (simplified)
// ============================================================
void drawSplashScreen() {
  tft.fillScreen(BG_COLOR);
  tft.setTextDatum(MC_DATUM);
  tft.setFreeFont(&FreeSansBold18pt7b);
  tft.setTextColor(BLUE_ACCENT, BG_COLOR);
  tft.drawString("AI", 128, 80);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("IAQ", 192, 80);

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextColor(TEXT_LABEL, BG_COLOR);
  tft.drawString("Home Comfort Monitor", 160, 115);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.drawString("Absolute Best Air", 160, 200);
}

// ============================================================
//  Setup & Loop
// ============================================================
void setup() {
  Serial.begin(115200);
  Serial.println("\n[AI IAQ] Customer Home Monitor Starting...");

  tft.init();
  tft.setRotation(1);
  tft.fillScreen(BG_COLOR);

  pinMode(21, OUTPUT);
  digitalWrite(21, HIGH);

  touchSPI.begin(TOUCH_SPI_CLK, TOUCH_SPI_MISO, TOUCH_SPI_MOSI, TOUCH_CS_PIN);
  ts.begin(touchSPI);
  ts.setRotation(1);

  monitor.deviceCount = 0;
  monitor.overallStatus = "pass";

  prefs.begin("aiiaq", true);
  String storedSSID = prefs.getString("ssid", "");
  String storedPass = prefs.getString("pass", "");
  String storedToken = prefs.getString("token", "");
  String storedCust = prefs.getString("cust", "");
  prefs.end();

  strncpy(savedSSID, storedSSID.c_str(), sizeof(savedSSID) - 1);
  strncpy(savedPass, storedPass.c_str(), sizeof(savedPass) - 1);
  strncpy(savedToken, storedToken.c_str(), sizeof(savedToken) - 1);
  strncpy(savedCustName, storedCust.c_str(), sizeof(savedCustName) - 1);

  bool needsSetup = (strlen(savedSSID) == 0 || strlen(savedToken) == 0);

  if (needsSetup) {
    Serial.println("[Setup] No saved config — entering setup mode");
    setupStep = SETUP_WIFI_SSID;
    customerSearchMode = true;
    inputBuf[0] = 0;
    inputLen = 0;
    drawSetupHeader();
    drawInputField("WiFi Network Name (SSID)");
    drawKeyboard();
    return;
  }

  Serial.printf("[Setup] Loaded: SSID=%s Token=%s Customer=%s\n", savedSSID, savedToken, savedCustName);
  drawSplashScreen();

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.drawString("Connecting...", 160, 145);

  WiFi.mode(WIFI_STA);
  WiFi.disconnect(true);
  delay(200);
  WiFi.begin(savedSSID, savedPass);
  unsigned long wifiStart = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - wifiStart < 15000) {
    delay(500);
  }

  if (WiFi.status() != WL_CONNECTED) {
    tft.fillRect(60, 130, 200, 30, BG_COLOR);
    tft.setTextColor(RED_ACCENT, BG_COLOR);
    tft.drawString("WiFi Failed - Tap to setup", 160, 145);
    while (true) {
      int tx, ty;
      if (getTouchPoint(tx, ty)) {
        delay(300);
        setupStep = SETUP_WIFI_SSID;
        customerSearchMode = true;
        inputBuf[0] = 0;
        inputLen = 0;
        tft.fillScreen(BG_COLOR);
        drawSetupHeader();
        drawInputField("WiFi Network Name (SSID)");
        drawKeyboard();
        return;
      }
      delay(50);
    }
  }

  tft.fillRect(60, 130, 200, 30, BG_COLOR);
  tft.setTextColor(GREEN_OK, BG_COLOR);
  tft.drawString("Loading monitors...", 160, 145);

  if (!fetchMonitoringData()) {
    tft.fillRect(60, 130, 200, 30, BG_COLOR);
    tft.setTextColor(RED_ACCENT, BG_COLOR);
    tft.drawString("Load failed", 160, 145);
    delay(3000);
  }

  tft.fillRect(60, 130, 200, 30, BG_COLOR);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.drawString("Connecting live feed...", 160, 145);
  connectWebSocket();
  delay(500);

  loadTstatSettings();
  tstat.lastRunChange = millis() - tstat.minRunTime;
  onThermostatPage = true;
  tstatScreen = TSTAT_MAIN;
  drawThermostatPage();
  lastPageSwitch = millis();
  lastDataRefresh = millis();
  lastTstatTempRead = millis();
  lastTouchTime = millis();
  setupStep = SETUP_DONE;
}

void loop() {
  if (setupStep != SETUP_DONE) {
    int tx, ty;
    if (getTouchPoint(tx, ty)) {
      delay(150);

      if (setupStep == SETUP_WIFI_SSID || setupStep == SETUP_WIFI_PASS) {
        char key = getKeyAt(tx, ty);
        handleKeyPress(key);
      }
      else if (setupStep == SETUP_CUSTOMER) {
        if (customerSearchMode) {
          char key = getKeyAt(tx, ty);
          handleCustomerSearchKeyPress(key);
        } else {
          if (ty >= 62 && ty < 90) {
            customerSearchMode = true;
            inputBuf[0] = 0;
            inputLen = 0;
            drawCustomerSearchWithKeyboard();
          } else {
            handleCustomerSearchTouch(tx, ty);
          }
        }
      }

      while (ts.touched()) delay(10);
    }
    delay(30);
    return;
  }

  if (wsClient.available()) wsClient.poll();

  if (!wsConnected && dataLoaded && millis() - lastReconnect > 10000) {
    lastReconnect = millis();
    connectWebSocket();
  }

  // Screensaver: activate after idle timeout
  if (!screensaverActive && millis() - lastTouchTime > SCREENSAVER_TIMEOUT) {
    startScreensaver();
  }

  // If screensaver is running, animate it and check for touch to exit
  if (screensaverActive) {
    updateScreensaver();
    checkTouch();
    delay(60);
    return;
  }

  if (millis() - lastDataRefresh > DATA_REFRESH_INTERVAL) {
    lastDataRefresh = millis();
    fetchMonitoringData();
    if (!onThermostatPage) drawCurrentPage();
  }

  // Thermostat sensor reading every 5 seconds
  if (millis() - lastTstatTempRead > 5000) {
    lastTstatTempRead = millis();
    tstat.currentTemp = readRoomTemp();
    tstat.currentHumidity = readRoomHumidity();
    runThermostatLogic();
    if (onThermostatPage && tstatScreen == TSTAT_MAIN) drawThermostatPage();
  }

  // Auto-advance monitoring pages, return to thermostat at end
  if (!onThermostatPage && millis() - lastPageSwitch > PAGE_SWITCH_INTERVAL) {
    lastPageSwitch = millis();
    currentPage++;
    if (currentPage >= totalPages) {
      onThermostatPage = true;
      tstatScreen = TSTAT_MAIN;
      tstatFrameDrawn = false;
      drawThermostatPage();
    } else {
      drawCurrentPage();
    }
  }

  checkTouch();

  if (WiFi.status() != WL_CONNECTED) {
    WiFi.reconnect();
    delay(5000);
  }

  delay(50);
}
