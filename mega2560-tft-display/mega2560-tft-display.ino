/*
 * AI IAQ - ESP32 + HiLetgo 3.5" TFT Customer Home Monitor
 * 
 * Customer-facing live HVAC status display — full-featured with capacitive
 * touchscreen. Same features as the CYD version but for the larger 480x320 screen:
 *   - Touch-based WiFi setup with on-screen keyboard
 *   - Customer search & selection
 *   - Auto-cycling monitor pages (Home, Devices, Weather, Filter)
 *   - Thermostat page with mode/fan/setpoint controls
 *   - Filter order via touch
 *   - Animated screensaver
 *   - WebSocket live feed
 *
 * Hardware:
 *   - ESP32-WROOM-32E (or any ESP32 dev board)
 *   - HiLetgo 3.5" TFT LCD ILI9486/ILI9488 480x320
 *     8-bit parallel display + capacitive touch (I2C: FT6236 or GT911)
 *
 * Libraries required:
 *   - TFT_eSPI by Bodmer (configure User_Setup.h — see below)
 *   - ArduinoWebsockets by Gil Maimon
 *   - ArduinoJson by Benoit Blanchon
 *   - Wire.h (built-in, for I2C touch)
 *
 * TFT_eSPI User_Setup.h configuration for 8-bit parallel ILI9486:
 *     #define ILI9486_DRIVER
 *     // or #define ILI9488_DRIVER   (try both if colors look wrong)
 *     #define TFT_WIDTH  320
 *     #define TFT_HEIGHT 480
 *     #define TFT_PARALLEL_8_BIT
 *     #define TFT_D0   12
 *     #define TFT_D1   13
 *     #define TFT_D2   26
 *     #define TFT_D3   25
 *     #define TFT_D4   17
 *     #define TFT_D5   16
 *     #define TFT_D6   27
 *     #define TFT_D7   14
 *     #define TFT_CS   33
 *     #define TFT_DC   15
 *     #define TFT_WR    4
 *     #define TFT_RD    2
 *     #define TFT_RST  32
 *     #define SPI_FREQUENCY 40000000
 *
 * Capacitive touch wiring (I2C):
 *     Touch SDA → GPIO 18
 *     Touch SCL → GPIO 19
 *     Touch INT → GPIO 34 (optional, input-only pin)
 *     Touch RST → not used (tie to 3.3V if present)
 *
 * Auto-detects FT6236 (addr 0x38) or GT911 (addr 0x5D/0x14).
 *
 * Serial commands: reset, status, help
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <ArduinoWebsockets.h>
#include <ArduinoJson.h>

#define USER_SETUP_LOADED
#define ILI9488_DRIVER
#define TFT_WIDTH  320
#define TFT_HEIGHT 480
#define TFT_PARALLEL_8_BIT
#define TFT_D0   12
#define TFT_D1   13
#define TFT_D2   26
#define TFT_D3   25
#define TFT_D4   17
#define TFT_D5   16
#define TFT_D6   27
#define TFT_D7   14
#define TFT_CS   33
#define TFT_DC   15
#define TFT_WR    4
#define TFT_RD    2
#define TFT_RST  32
#define TFT_BL   21
#define TFT_BACKLIGHT_ON HIGH
#define SPI_FREQUENCY 27000000
#define LOAD_GLCD
#define LOAD_FONT2
#define LOAD_FONT4
#define LOAD_FONT6
#define LOAD_FONT7
#define LOAD_FONT8
#define LOAD_GFXFF
#define SMOOTH_FONT

#include <TFT_eSPI.h>
#include <Wire.h>
#include <Preferences.h>

#define BACKLIGHT_PIN 21

const char* SERVER_HOST = "hvacpro.replit.app";
const char* WS_URL      = "wss://hvacpro.replit.app/ws";

bool DEMO_FILTER_ALERT   = true;
int demoFilterStage      = 0;

TFT_eSPI tft = TFT_eSPI();
Preferences prefs;

#define TOUCH_SDA  18
#define TOUCH_SCL  19
#define TOUCH_INT  34
#define TOUCH_RST  -1

#define FT6236_ADDR 0x38
#define GT911_ADDR1 0x5D
#define GT911_ADDR2 0x14

enum TouchChip { TOUCH_NONE, TOUCH_FT6236, TOUCH_GT911 };
TouchChip touchChip = TOUCH_NONE;
uint8_t touchAddr = 0;

#define SCR_W 480
#define SCR_H 320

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

#define SHADOW_DARK    0x0000
#define SHADOW_MED     0x0841
#define HIGHLIGHT_EDGE 0x2965
#define PANEL_BG       0x1082
#define PANEL_LIGHT    0x18C3
#define TSTAT_BG_GRAD2 0x10A2

#define MAX_DEVICES 6
#define MAX_INPUT   64
#define MAX_RESULTS  8

#define ORANGE_HEAT  0xFC00
#define TSTAT_BLUE   0x3B9F

struct DeviceData {
  String name, deviceType;
  bool online;
  float supplyTemp, returnTemp, suctionLineTemp, liquidLineTemp;
  float humidity, outdoorTemp, voltage, power, tempSplit;
  bool hasSupply, hasReturn, hasSuction, hasLiquid;
  bool hasHumidity, hasOutdoor, hasVoltage, hasPower, hasTempSplit;
};

struct WeatherData {
  float temperature, feelsLike, windSpeed, high, low;
  int humidity, weatherCode;
  bool hasData;
};

struct MonitorState {
  String customerName, sessionId, overallStatus;
  bool filterNeeded, filterOrdered;
  DeviceData devices[MAX_DEVICES];
  int deviceCount;
  WeatherData weather;
};

struct SearchResult { String id, name, address; };

MonitorState monitor;

enum SystemMode  { MODE_OFF, MODE_HEAT, MODE_COOL, MODE_AUTO };
enum FanMode     { FAN_AUTO, FAN_ON };
enum RunState    { STATE_IDLE, STATE_HEATING, STATE_COOLING, STATE_FAN_ONLY };
enum TstatScreen { TSTAT_MAIN, TSTAT_MODE_SELECT, TSTAT_FAN_SELECT };

struct ThermostatState {
  float currentTemp = 72.0, currentHumidity = 45.0;
  float setpointHeat = 70.0, setpointCool = 75.0, setpoint = 72.0;
  SystemMode sysMode = MODE_COOL;
  FanMode fanMode = FAN_AUTO;
  RunState runState = STATE_IDLE;
  bool sensorOk = true;
  float deadband = 1.0;
  unsigned long lastRunChange = 0, minRunTime = 300000;
  bool outputHeat = false, outputCool = false, outputFan = false;
};

ThermostatState tstat;
TstatScreen tstatScreen = TSTAT_MAIN;
bool onThermostatPage = false;
unsigned long lastTstatTempRead = 0;

#define SCREENSAVER_TIMEOUT 120000
bool screensaverActive = false;
unsigned long lastTouchTime = 0;
float ssWavePhase = 0;
uint8_t ssPulse = 0;
bool ssPulseUp = true;

struct SSParticle { float x, y, vx, vy; uint16_t color; uint8_t size; };
#define SS_NUM_PARTICLES 16
SSParticle ssParticles[SS_NUM_PARTICLES];

using namespace websockets;
WebsocketsClient wsClient;
WiFiClientSecure httpsClient;

bool wsConnected = false, dataLoaded = false;
unsigned long lastReconnect = 0, lastDataRefresh = 0;
const unsigned long DATA_REFRESH_INTERVAL = 30000;

int currentPage = 0, totalPages = 1;
unsigned long lastPageSwitch = 0;
const unsigned long PAGE_SWITCH_INTERVAL = 8000;
bool showingFilterPrompt = false, filterOrderSent = false;

char savedSSID[64] = "", savedPass[64] = "", savedToken[64] = "", savedCustName[64] = "";

enum SetupStep { SETUP_WIFI_SSID, SETUP_WIFI_PASS, SETUP_CUSTOMER, SETUP_DONE };
SetupStep setupStep = SETUP_DONE;
char inputBuf[MAX_INPUT + 1] = "";
int inputLen = 0;
bool kbShift = false, kbShowNum = false;

SearchResult searchResults[MAX_RESULTS];
int searchCount = 0, searchScroll = 0;
bool customerSearchMode = true;

bool tstatFrameDrawn = false;

float readRoomTemp() {
  static float t = 72.0;
  t += (random(-10, 11)) * 0.01;
  t = constrain(t, 60.0f, 90.0f);
  return t;
}

float readRoomHumidity() {
  static float h = 45.0;
  h += (random(-5, 6)) * 0.1;
  h = constrain(h, 20.0f, 80.0f);
  return h;
}

// ============================================================
//  Capacitive Touch — auto-detect FT6236 / GT911
// ============================================================
void initTouch() {
  Serial.println("[Touch] Initializing I2C...");
  Wire.begin(TOUCH_SDA, TOUCH_SCL);
  Wire.setClock(100000);
  delay(50);

  if (TOUCH_INT >= 0) {
    pinMode(TOUCH_INT, INPUT);
  }

  Serial.println("[Touch] Scanning for touch controller...");

  Wire.beginTransmission(FT6236_ADDR);
  if (Wire.endTransmission() == 0) {
    touchChip = TOUCH_FT6236;
    touchAddr = FT6236_ADDR;
    Serial.println("[Touch] FT6236 detected at 0x38");
    return;
  }

  Wire.beginTransmission(GT911_ADDR1);
  if (Wire.endTransmission() == 0) {
    touchChip = TOUCH_GT911;
    touchAddr = GT911_ADDR1;
    Serial.println("[Touch] GT911 detected at 0x5D");
    return;
  }

  Wire.beginTransmission(GT911_ADDR2);
  if (Wire.endTransmission() == 0) {
    touchChip = TOUCH_GT911;
    touchAddr = GT911_ADDR2;
    Serial.printf("[Touch] GT911 detected at 0x%02X\n", GT911_ADDR2);
    return;
  }

  Serial.println("[Touch] Not found at defaults. Full I2C bus scan...");
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf("[I2C] Device at 0x%02X\n", addr);
      if (addr == 0x38 || addr == 0x48) {
        touchChip = TOUCH_FT6236; touchAddr = addr;
        Serial.printf("[Touch] Using FT6236 mode at 0x%02X\n", addr); return;
      } else if (addr == 0x5D || addr == 0x14) {
        touchChip = TOUCH_GT911; touchAddr = addr;
        Serial.printf("[Touch] Using GT911 mode at 0x%02X\n", addr); return;
      }
    }
  }
  Serial.println("[Touch] No touch controller found. Touch disabled — setup via Serial.");
}

bool readFT6236(int &tx, int &ty) {
  Wire.beginTransmission(touchAddr);
  Wire.write(0x02);
  Wire.endTransmission(false);
  Wire.requestFrom(touchAddr, (uint8_t)5);

  if (Wire.available() < 5) return false;
  uint8_t touches = Wire.read() & 0x0F;
  if (touches == 0 || touches > 2) return false;

  uint8_t xH = Wire.read();
  uint8_t xL = Wire.read();
  uint8_t yH = Wire.read();
  uint8_t yL = Wire.read();

  int rawX = ((xH & 0x0F) << 8) | xL;
  int rawY = ((yH & 0x0F) << 8) | yL;

  tx = rawX;
  ty = rawY;

  if (tx >= SCR_W) { int tmp = tx; tx = ty; ty = tmp; }
  if (tx >= SCR_W) tx = SCR_W - 1 - (tx % SCR_W);
  if (ty >= SCR_H) ty = SCR_H - 1 - (ty % SCR_H);

  tx = constrain(tx, 0, SCR_W - 1);
  ty = constrain(ty, 0, SCR_H - 1);
  return true;
}

bool readGT911(int &tx, int &ty) {
  Wire.beginTransmission(touchAddr);
  Wire.write(0x81);
  Wire.write(0x4E);
  Wire.endTransmission(false);
  Wire.requestFrom(touchAddr, (uint8_t)1);

  if (!Wire.available()) return false;
  uint8_t status = Wire.read();

  if (!(status & 0x80)) return false;
  uint8_t touches = status & 0x0F;

  Wire.beginTransmission(touchAddr);
  Wire.write(0x81);
  Wire.write(0x4E);
  Wire.write(0x00);
  Wire.endTransmission();

  if (touches == 0 || touches > 5) return false;

  Wire.beginTransmission(touchAddr);
  Wire.write(0x81);
  Wire.write(0x50);
  Wire.endTransmission(false);
  Wire.requestFrom(touchAddr, (uint8_t)4);

  if (Wire.available() < 4) return false;
  uint8_t xL = Wire.read();
  uint8_t xH = Wire.read();
  uint8_t yL = Wire.read();
  uint8_t yH = Wire.read();

  tx = (xH << 8) | xL;
  ty = (yH << 8) | yL;

  tx = constrain(tx, 0, SCR_W - 1);
  ty = constrain(ty, 0, SCR_H - 1);
  return true;
}

bool getTouchPoint(int &tx, int &ty) {
  if (touchChip == TOUCH_NONE) return false;
  bool result;
  if (touchChip == TOUCH_FT6236) result = readFT6236(tx, ty);
  else result = readGT911(tx, ty);
  if (result) {
    Serial.printf("[Touch] screen(%d,%d)\n", tx, ty);
  }
  return result;
}

bool waitForRelease() {
  int tx, ty;
  unsigned long start = millis();
  while (millis() - start < 500) {
    if (!getTouchPoint(tx, ty)) return true;
    delay(20);
  }
  return false;
}

// ============================================================
//  Color helpers
// ============================================================
uint16_t darkenColor(uint16_t color, uint8_t amount) {
  uint8_t r = (color >> 11) & 0x1F, g = (color >> 5) & 0x3F, b = color & 0x1F;
  r = r > amount ? r - amount : 0;
  g = g > (amount * 2) ? g - (amount * 2) : 0;
  b = b > amount ? b - amount : 0;
  return (r << 11) | (g << 5) | b;
}

uint16_t lightenColor(uint16_t color, uint8_t amount) {
  uint8_t r = (color >> 11) & 0x1F, g = (color >> 5) & 0x3F, b = color & 0x1F;
  r = min((int)r + amount, 0x1F); g = min((int)g + amount * 2, 0x3F); b = min((int)b + amount, 0x1F);
  return (r << 11) | (g << 5) | b;
}

uint16_t statusToColor(const String& s) {
  if (s == "fail") return RED_ACCENT;
  if (s == "warning") return AMBER_WARN;
  return GREEN_OK;
}

// ============================================================
//  Keyboard layout (scaled for 480x320)
// ============================================================
const char* kbRow1  = "qwertyuiop";
const char* kbRow2  = "asdfghjkl";
const char* kbRow3  = "zxcvbnm";
const char* kbNum1  = "1234567890";
const char* kbNum2  = "!@#$%^&*()";
const char* kbNum3  = "-_=+[]{}";

#define KB_Y      175
#define KB_KEY_W   40
#define KB_KEY_H   32
#define KB_GAP      3
#define KB_ROW_H   (KB_KEY_H + KB_GAP)

void drawSetupHeader() {
  tft.fillRect(0, 0, SCR_W, 44, BG_COLOR);
  tft.setFreeFont(&FreeSansBold12pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  tft.drawString("AI IAQ Setup", 14, 22);

  String stepText = "";
  if (setupStep == SETUP_WIFI_SSID) stepText = "Step 1/3";
  else if (setupStep == SETUP_WIFI_PASS) stepText = "Step 2/3";
  else if (setupStep == SETUP_CUSTOMER) stepText = "Step 3/3";

  tft.setTextDatum(MR_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString(stepText, SCR_W - 14, 22);
  tft.drawFastHLine(0, 44, SCR_W, CARD_BORDER);
}

void drawInputField(const char* label) {
  tft.fillRect(0, 45, SCR_W, 125, BG_COLOR);
  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString(label, 14, 68);

  tft.fillRoundRect(12, 86, SCR_W - 24, 38, 8, INPUT_BG);
  tft.drawRoundRect(12, 86, SCR_W - 24, 38, 8, BLUE_ACCENT);

  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, INPUT_BG);

  String display = String(inputBuf);
  if (setupStep == SETUP_WIFI_PASS && inputLen > 0) {
    display = "";
    for (int i = 0; i < inputLen - 1; i++) display += "*";
    if (inputLen > 0) display += inputBuf[inputLen - 1];
  }
  if (display.length() > 34) display = display.substring(display.length() - 34);
  display += "_";
  tft.drawString(display, 22, 105);

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.setTextDatum(ML_DATUM);
  if (setupStep == SETUP_WIFI_SSID) tft.drawString("Enter your WiFi network name", 14, 142);
  else if (setupStep == SETUP_WIFI_PASS) tft.drawString("Enter WiFi password", 14, 142);

  char countBuf[12];
  snprintf(countBuf, sizeof(countBuf), "%d/%d", inputLen, MAX_INPUT - 1);
  tft.setTextDatum(MR_DATUM);
  tft.drawString(countBuf, SCR_W - 14, 142);
}

void drawKeyboard() {
  tft.fillRect(0, KB_Y, SCR_W, SCR_H - KB_Y, BG_COLOR);

  const char* r1 = kbShowNum ? kbNum1 : kbRow1;
  const char* r2 = kbShowNum ? kbNum2 : kbRow2;
  const char* r3 = kbShowNum ? kbNum3 : kbRow3;
  int r1Len = strlen(r1), r2Len = strlen(r2), r3Len = strlen(r3);

  int row1X = (SCR_W - r1Len * (KB_KEY_W + KB_GAP)) / 2;
  int row2X = (SCR_W - r2Len * (KB_KEY_W + KB_GAP)) / 2;
  int row3X = kbShowNum ? (SCR_W - r3Len * (KB_KEY_W + KB_GAP)) / 2 : 62;

  tft.setFreeFont(&FreeSans9pt7b);
  for (int i = 0; i < r1Len; i++) {
    int kx = row1X + i * (KB_KEY_W + KB_GAP);
    tft.fillRoundRect(kx, KB_Y, KB_KEY_W, KB_KEY_H, 4, KEY_BG);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, KEY_BG);
    char c = r1[i]; if (kbShift && !kbShowNum) c = toupper(c);
    char s[2] = {c, 0};
    tft.drawString(s, kx + KB_KEY_W / 2, KB_Y + KB_KEY_H / 2);
  }

  int y2 = KB_Y + KB_ROW_H;
  for (int i = 0; i < r2Len; i++) {
    int kx = row2X + i * (KB_KEY_W + KB_GAP);
    tft.fillRoundRect(kx, y2, KB_KEY_W, KB_KEY_H, 4, KEY_BG);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, KEY_BG);
    char c = r2[i]; if (kbShift && !kbShowNum) c = toupper(c);
    char s[2] = {c, 0};
    tft.drawString(s, kx + KB_KEY_W / 2, y2 + KB_KEY_H / 2);
  }

  int y3 = KB_Y + 2 * KB_ROW_H;
  if (!kbShowNum) {
    tft.fillRoundRect(6, y3, 48, KB_KEY_H, 4, kbShift ? BLUE_ACCENT : KEY_BG);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, kbShift ? BLUE_ACCENT : KEY_BG);
    tft.drawString("Sh", 30, y3 + KB_KEY_H / 2);
  }

  for (int i = 0; i < r3Len; i++) {
    int kx = row3X + i * (KB_KEY_W + KB_GAP);
    tft.fillRoundRect(kx, y3, KB_KEY_W, KB_KEY_H, 4, KEY_BG);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, KEY_BG);
    char c = r3[i]; if (kbShift && !kbShowNum) c = toupper(c);
    char s[2] = {c, 0};
    tft.drawString(s, kx + KB_KEY_W / 2, y3 + KB_KEY_H / 2);
  }

  int bkspX = row3X + r3Len * (KB_KEY_W + KB_GAP) + 6;
  tft.fillRoundRect(bkspX, y3, 60, KB_KEY_H, 4, RED_ACCENT);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, RED_ACCENT);
  tft.drawString("DEL", bkspX + 30, y3 + KB_KEY_H / 2);

  int y4 = KB_Y + 3 * KB_ROW_H;

  tft.fillRoundRect(6, y4, 60, KB_KEY_H, 4, KEY_BG);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT, KEY_BG);
  tft.drawString(kbShowNum ? "abc" : "123", 36, y4 + KB_KEY_H / 2);

  tft.fillRoundRect(72, y4, 40, KB_KEY_H, 4, KEY_BG);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, KEY_BG);
  tft.drawString(".", 92, y4 + KB_KEY_H / 2);

  tft.fillRoundRect(118, y4, 200, KB_KEY_H, 4, KEY_BG);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_DIM, KEY_BG);
  tft.drawString("SPACE", 218, y4 + KB_KEY_H / 2);

  tft.fillRoundRect(324, y4, 150, KB_KEY_H, 4, GREEN_OK);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(BG_COLOR, GREEN_OK);
  tft.drawString(setupStep == SETUP_WIFI_SSID ? "NEXT" : "GO", 399, y4 + KB_KEY_H / 2);
}

char getKeyAt(int tx, int ty) {
  const char* r1 = kbShowNum ? kbNum1 : kbRow1;
  const char* r2 = kbShowNum ? kbNum2 : kbRow2;
  const char* r3 = kbShowNum ? kbNum3 : kbRow3;
  int r1Len = strlen(r1), r2Len = strlen(r2), r3Len = strlen(r3);

  int row1X = (SCR_W - r1Len * (KB_KEY_W + KB_GAP)) / 2;
  int row2X = (SCR_W - r2Len * (KB_KEY_W + KB_GAP)) / 2;
  int row3X = kbShowNum ? (SCR_W - r3Len * (KB_KEY_W + KB_GAP)) / 2 : 62;

  int y1 = KB_Y, y2 = KB_Y + KB_ROW_H, y3 = KB_Y + 2 * KB_ROW_H, y4 = KB_Y + 3 * KB_ROW_H;

  if (ty >= y1 && ty < y1 + KB_KEY_H) {
    for (int i = 0; i < r1Len; i++) {
      int kx = row1X + i * (KB_KEY_W + KB_GAP);
      if (tx >= kx && tx < kx + KB_KEY_W) {
        char c = r1[i]; if (kbShift && !kbShowNum) c = toupper(c); return c;
      }
    }
  }
  if (ty >= y2 && ty < y2 + KB_KEY_H) {
    for (int i = 0; i < r2Len; i++) {
      int kx = row2X + i * (KB_KEY_W + KB_GAP);
      if (tx >= kx && tx < kx + KB_KEY_W) {
        char c = r2[i]; if (kbShift && !kbShowNum) c = toupper(c); return c;
      }
    }
  }
  if (ty >= y3 && ty < y3 + KB_KEY_H) {
    if (!kbShowNum && tx >= 6 && tx < 54) return '\x01';
    for (int i = 0; i < r3Len; i++) {
      int kx = row3X + i * (KB_KEY_W + KB_GAP);
      if (tx >= kx && tx < kx + KB_KEY_W) {
        char c = r3[i]; if (kbShift && !kbShowNum) c = toupper(c); return c;
      }
    }
    int bkspX = row3X + r3Len * (KB_KEY_W + KB_GAP) + 6;
    if (tx >= bkspX && tx < bkspX + 60) return '\b';
  }
  if (ty >= y4 && ty < y4 + KB_KEY_H) {
    if (tx >= 6 && tx < 66) return '\x02';
    if (tx >= 72 && tx < 112) return '.';
    if (tx >= 118 && tx < 318) return ' ';
    if (tx >= 324 && tx < 474) return '\n';
  }
  return 0;
}

void handleKeyPress(char key) {
  if (key == 0) return;
  if (key == '\x01') { kbShift = !kbShift; drawKeyboard(); return; }
  if (key == '\x02') { kbShowNum = !kbShowNum; kbShift = false; drawKeyboard(); return; }
  if (key == '\b') {
    if (inputLen > 0) {
      inputLen--; inputBuf[inputLen] = 0;
      if (setupStep == SETUP_WIFI_SSID) drawInputField("WiFi Network Name (SSID)");
      else if (setupStep == SETUP_WIFI_PASS) drawInputField("WiFi Password");
    }
    return;
  }
  if (key == '\n') {
    if (setupStep == SETUP_WIFI_SSID && inputLen > 0) {
      strncpy(savedSSID, inputBuf, sizeof(savedSSID) - 1);
      inputBuf[0] = 0; inputLen = 0; kbShift = false; kbShowNum = false;
      setupStep = SETUP_WIFI_PASS;
      tft.fillScreen(BG_COLOR);
      drawSetupHeader();
      drawInputField("WiFi Password");
      drawKeyboard();
    } else if (setupStep == SETUP_WIFI_PASS) {
      strncpy(savedPass, inputBuf, sizeof(savedPass) - 1);
      inputBuf[0] = 0; inputLen = 0;
      setupStep = SETUP_CUSTOMER;
      connectWiFiWithStatus();
    }
    return;
  }
  if (inputLen < MAX_INPUT - 1) {
    inputBuf[inputLen] = key; inputLen++; inputBuf[inputLen] = 0;
    if (kbShift && !kbShowNum) { kbShift = false; drawKeyboard(); }
    if (setupStep == SETUP_WIFI_SSID) drawInputField("WiFi Network Name (SSID)");
    else if (setupStep == SETUP_WIFI_PASS) drawInputField("WiFi Password");
  }
}

// ============================================================
//  Customer search screens
// ============================================================
void drawCustomerSearch() {
  tft.fillRect(0, 45, SCR_W, SCR_H - 45, BG_COLOR);
  drawSetupHeader();

  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("Select Customer", 14, 68);

  tft.fillRoundRect(12, 86, SCR_W - 100, 36, 8, INPUT_BG);
  tft.drawRoundRect(12, 86, SCR_W - 100, 36, 8, BLUE_ACCENT);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, INPUT_BG);
  String disp = String(inputBuf);
  if (disp.length() > 32) disp = disp.substring(disp.length() - 32);
  disp += "_";
  tft.drawString(disp, 22, 104);

  tft.fillRoundRect(SCR_W - 82, 86, 70, 36, 8, BLUE_ACCENT);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, BLUE_ACCENT);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.drawString("FIND", SCR_W - 47, 104);

  int listY = 132;
  if (searchCount == 0 && inputLen > 0) {
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("No customers found", SCR_W / 2, listY + 40);
  }

  for (int i = searchScroll; i < searchCount && (i - searchScroll) < 5; i++) {
    int ry = listY + (i - searchScroll) * 34;
    tft.fillRoundRect(12, ry, SCR_W - 24, 32, 6, CARD_BG);
    tft.drawRoundRect(12, ry, SCR_W - 24, 32, 6, CARD_BORDER);
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(ML_DATUM);
    tft.setTextColor(TEXT_WHITE, CARD_BG);
    String n = searchResults[i].name;
    if (n.length() > 30) n = n.substring(0, 30) + "..";
    tft.drawString(n, 22, ry + 12);
    if (searchResults[i].address.length() > 0) {
      tft.setTextColor(TEXT_DIM, CARD_BG);
      String a = searchResults[i].address;
      if (a.length() > 34) a = a.substring(0, 34) + "..";
      tft.drawString(a, 22, ry + 26);
    }
  }
}

void drawCustomerSearchWithKeyboard() {
  tft.fillScreen(BG_COLOR);
  drawSetupHeader();

  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("Search Customer", 14, 68);

  tft.fillRoundRect(12, 86, SCR_W - 24, 36, 8, INPUT_BG);
  tft.drawRoundRect(12, 86, SCR_W - 24, 36, 8, BLUE_ACCENT);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, INPUT_BG);
  String disp = String(inputBuf);
  if (disp.length() > 34) disp = disp.substring(disp.length() - 34);
  disp += "_";
  tft.drawString(disp, 22, 104);

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.setTextDatum(ML_DATUM);
  tft.drawString("Type name then tap GO to search", 14, 138);
  tft.drawString("Or tap GO with empty field for all", 14, 154);

  drawKeyboard();
}

void refreshSearchInput() {
  tft.fillRoundRect(13, 87, SCR_W - 26, 34, 7, INPUT_BG);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, INPUT_BG);
  String disp = String(inputBuf);
  if (disp.length() > 34) disp = disp.substring(disp.length() - 34);
  disp += "_";
  tft.drawString(disp, 22, 104);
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
      if (c == ' ') path += "%20"; else path += c;
    }
  }

  httpsClient.print(String("GET ") + path + " HTTP/1.1\r\n" +
                     "Host: " + SERVER_HOST + "\r\n" + "Connection: close\r\n\r\n");
  while (httpsClient.connected()) { String line = httpsClient.readStringUntil('\n'); if (line == "\r") break; }
  String body = "";
  while (httpsClient.available()) body += (char)httpsClient.read();
  httpsClient.stop();

  int jsonStart = body.indexOf('[');
  if (jsonStart > 0) body = body.substring(jsonStart);
  int jsonEnd = body.lastIndexOf(']');
  if (jsonEnd > 0) body = body.substring(0, jsonEnd + 1);

  DynamicJsonDocument doc(4096);
  if (deserializeJson(doc, body)) return false;
  JsonArray arr = doc.as<JsonArray>();
  searchCount = min((int)arr.size(), MAX_RESULTS);
  for (int i = 0; i < searchCount; i++) {
    searchResults[i].id = arr[i]["id"].as<String>();
    searchResults[i].name = arr[i]["name"].as<String>();
    searchResults[i].address = arr[i]["address"].as<String>();
  }
  searchScroll = 0;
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
  while (httpsClient.connected()) { String line = httpsClient.readStringUntil('\n'); if (line == "\r") break; }
  String body = "";
  while (httpsClient.available()) body += (char)httpsClient.read();
  httpsClient.stop();

  int jsonStart = body.indexOf('{');
  if (jsonStart > 0) body = body.substring(jsonStart);

  DynamicJsonDocument doc(1024);
  if (deserializeJson(doc, body)) return false;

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

void connectWiFiWithStatus() {
  tft.fillScreen(BG_COLOR);
  drawSetupHeader();

  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  tft.drawString("Connecting to WiFi...", SCR_W / 2, 110);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString(String(savedSSID), SCR_W / 2, 145);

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
    tft.fillRect(200, 170, 80, 24, BG_COLOR);
    tft.setFreeFont(NULL);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString(dotStr, SCR_W / 2, 180);
  }

  if (WiFi.status() != WL_CONNECTED) {
    tft.fillRect(0, 90, SCR_W, 160, BG_COLOR);
    tft.setFreeFont(&FreeSans12pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(RED_ACCENT, BG_COLOR);
    tft.drawString("WiFi Failed!", SCR_W / 2, 150);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("Tap to retry", SCR_W / 2, 200);
    while (true) {
      int tx, ty;
      if (getTouchPoint(tx, ty)) {
        waitForRelease();
        setupStep = SETUP_WIFI_SSID;
        inputBuf[0] = 0; inputLen = 0;
        tft.fillScreen(BG_COLOR);
        drawSetupHeader();
        drawInputField("WiFi Network Name (SSID)");
        drawKeyboard();
        return;
      }
      delay(50);
    }
  }

  tft.fillRect(0, 160, SCR_W, 50, BG_COLOR);
  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(GREEN_OK, BG_COLOR);
  tft.drawString("Connected!", SCR_W / 2, 180);
  delay(800);

  inputBuf[0] = 0; inputLen = 0;
  kbShift = false; kbShowNum = false;
  drawCustomerSearchWithKeyboard();
}

void handleCustomerSearchTouch(int tx, int ty) {
  if (searchCount > 0 && ty >= 132 && ty < 132 + 5 * 34) {
    int idx = searchScroll + (ty - 132) / 34;
    if (idx < searchCount) {
      tft.fillScreen(BG_COLOR);
      drawSetupHeader();
      tft.setFreeFont(&FreeSans12pt7b);
      tft.setTextDatum(MC_DATUM);
      tft.setTextColor(TEXT_WHITE, BG_COLOR);
      tft.drawString("Setting up...", SCR_W / 2, 110);
      tft.setTextColor(CYAN_ACCENT, BG_COLOR);
      tft.drawString(searchResults[idx].name, SCR_W / 2, 145);

      if (doCustomerSetup(searchResults[idx].id)) {
        tft.setTextColor(GREEN_OK, BG_COLOR);
        tft.drawString("Ready!", SCR_W / 2, 190);
        delay(1200);
        setupStep = SETUP_DONE;
      } else {
        tft.setTextColor(RED_ACCENT, BG_COLOR);
        tft.drawString("Setup failed. Tap to retry.", SCR_W / 2, 190);
        while (true) { int rx, ry; if (getTouchPoint(rx, ry)) { waitForRelease(); break; } delay(50); }
        drawCustomerSearch();
      }
    }
  }
}

void handleCustomerSearchKeyPress(char key) {
  if (key == 0) return;
  if (key == '\x01') { kbShift = !kbShift; drawKeyboard(); return; }
  if (key == '\x02') { kbShowNum = !kbShowNum; kbShift = false; drawKeyboard(); return; }
  if (key == '\b') { if (inputLen > 0) { inputLen--; inputBuf[inputLen] = 0; refreshSearchInput(); } return; }
  if (key == '\n') {
    tft.fillScreen(BG_COLOR);
    drawSetupHeader();
    tft.setFreeFont(&FreeSans12pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, BG_COLOR);
    tft.drawString("Searching...", SCR_W / 2, 160);
    if (doCustomerSearch()) { customerSearchMode = false; drawCustomerSearch(); }
    else {
      tft.setTextColor(RED_ACCENT, BG_COLOR);
      tft.drawString("Search failed", SCR_W / 2, 195);
      delay(1500);
      drawCustomerSearchWithKeyboard();
    }
    return;
  }
  if (inputLen < MAX_INPUT - 1) {
    inputBuf[inputLen] = key; inputLen++; inputBuf[inputLen] = 0;
    if (kbShift && !kbShowNum) { kbShift = false; drawKeyboard(); }
    refreshSearchInput();
  }
}

// ============================================================
//  Normal monitor drawing (480x320)
// ============================================================
void drawHeader() {
  tft.fillRect(0, 0, SCR_W, 44, BG_COLOR);
  tft.fillCircle(14, 22, 6, wsConnected ? GREEN_OK : (dataLoaded ? AMBER_WARN : RED_ACCENT));

  tft.setFreeFont(&FreeSansBold12pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  String dispName = monitor.customerName.length() > 0 ? monitor.customerName : "AI IAQ";
  if (dispName.length() > 22) dispName = dispName.substring(0, 22) + "..";
  tft.drawString(dispName, 30, 22);

  uint16_t statusColor = statusToColor(monitor.overallStatus);
  String statusText = "GOOD";
  if (monitor.overallStatus == "fail") statusText = "ALERT";
  else if (monitor.overallStatus == "warning") statusText = "CHECK";

  tft.setFreeFont(&FreeSansBold9pt7b);
  int badgeW = tft.textWidth(statusText) + 20;
  int badgeX = SCR_W - 8 - badgeW;
  tft.fillRoundRect(badgeX, 8, badgeW, 28, 5, statusColor);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(BG_COLOR, statusColor);
  tft.drawString(statusText, badgeX + badgeW / 2, 22);

  tft.drawFastHLine(0, 44, SCR_W, CARD_BORDER);
}

void drawPageDots() {
  if (totalPages <= 1) return;
  int dotY = SCR_H - 14;
  int spacing = 18;
  int totalWidth = totalPages * spacing;
  int startX = (SCR_W - totalWidth) / 2;
  tft.fillRect(0, SCR_H - 26, SCR_W, 26, BG_COLOR);
  for (int i = 0; i < totalPages; i++) {
    int dx = startX + i * spacing + spacing / 2;
    if (i == currentPage) tft.fillCircle(dx, dotY, 5, BLUE_ACCENT);
    else tft.fillCircle(dx, dotY, 4, CARD_BORDER);
  }
}

void drawHomeOverview() {
  tft.fillRect(0, 45, SCR_W, SCR_H - 45, BG_COLOR);
  drawHeader();

  tft.setFreeFont(&FreeSansBold12pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("HOME OVERVIEW", SCR_W / 2, 64);

  if (monitor.deviceCount == 0) {
    tft.setFreeFont(&FreeSans12pt7b);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("No monitors online", SCR_W / 2, 170);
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

  int cardY = 84, boxW = 220, boxH = 64, gap = 16;
  int col1 = (SCR_W - 2 * boxW - gap) / 2, col2 = col1 + boxW + gap;

  tft.fillRoundRect(col1, cardY, boxW, boxH, 8, CARD_BG);
  tft.drawRoundRect(col1, cardY, boxW, boxH, 8, CARD_BORDER);
  tft.setFreeFont(&FreeSans12pt7b); tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG); tft.drawString("Indoor Temp", col1 + 14, cardY + 20);
  tft.setFreeFont(&FreeSansBold18pt7b);
  if (returnCount > 0) {
    tft.setTextColor(GREEN_OK, CARD_BG);
    char buf[10]; dtostrf(avgReturn, 0, 1, buf); strcat(buf, "\xB0""F");
    tft.drawString(buf, col1 + 14, cardY + 48);
  } else { tft.setTextColor(TEXT_DIM, CARD_BG); tft.drawString("--", col1 + 14, cardY + 48); }

  tft.fillRoundRect(col2, cardY, boxW, boxH, 8, CARD_BG);
  tft.drawRoundRect(col2, cardY, boxW, boxH, 8, CARD_BORDER);
  tft.setFreeFont(&FreeSans12pt7b); tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG); tft.drawString("Humidity", col2 + 14, cardY + 20);
  tft.setFreeFont(&FreeSansBold18pt7b);
  if (humidityCount > 0) {
    uint16_t rhColor = GREEN_OK;
    if (avgHumidity > 60 || avgHumidity < 30) rhColor = AMBER_WARN;
    if (avgHumidity > 70 || avgHumidity < 20) rhColor = RED_ACCENT;
    tft.setTextColor(rhColor, CARD_BG);
    char buf[10]; dtostrf(avgHumidity, 0, 0, buf); strcat(buf, "%");
    tft.drawString(buf, col2 + 14, cardY + 48);
  } else { tft.setTextColor(TEXT_DIM, CARD_BG); tft.drawString("--", col2 + 14, cardY + 48); }

  int statY = cardY + boxH + 14;
  tft.fillRoundRect(col1, statY, 2 * boxW + gap, 38, 8, CARD_BG);
  tft.drawRoundRect(col1, statY, 2 * boxW + gap, 38, 8, CARD_BORDER);
  tft.setFreeFont(&FreeSans12pt7b); tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG); tft.drawString("Systems:", col1 + 14, statY + 19);
  tft.setTextColor(GREEN_OK, CARD_BG);
  char sysBuf[32]; snprintf(sysBuf, sizeof(sysBuf), "%d online", onlineCount);
  tft.drawString(sysBuf, col1 + 120, statY + 19);
  if (offlineCount > 0) {
    tft.setTextColor(TEXT_DIM, CARD_BG);
    snprintf(sysBuf, sizeof(sysBuf), "/ %d offline", offlineCount);
    tft.drawString(sysBuf, col1 + 250, statY + 19);
  }

  int bannerY = statY + 52, bannerW = 360, bannerX = (SCR_W - bannerW) / 2;
  if (monitor.overallStatus == "pass" && !anyIssues) {
    tft.fillRoundRect(bannerX, bannerY, bannerW, 40, 8, tft.color565(0, 20, 0));
    tft.drawRoundRect(bannerX, bannerY, bannerW, 40, 8, GREEN_OK);
    tft.setFreeFont(&FreeSansBold12pt7b); tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
    tft.drawString("All Systems Normal", SCR_W / 2, bannerY + 20);
  } else {
    tft.fillRoundRect(bannerX, bannerY, bannerW, 40, 8, tft.color565(30, 20, 0));
    tft.drawRoundRect(bannerX, bannerY, bannerW, 40, 8, AMBER_WARN);
    tft.setFreeFont(&FreeSansBold12pt7b); tft.setTextDatum(MC_DATUM);
    tft.setTextColor(AMBER_WARN, tft.color565(30, 20, 0));
    tft.drawString("Service Recommended", SCR_W / 2, bannerY + 20);
  }
  drawPageDots();
}

void drawDevicePage(int deviceIndex) {
  if (deviceIndex < 0 || deviceIndex >= monitor.deviceCount) return;
  DeviceData& dev = monitor.devices[deviceIndex];

  tft.fillRect(0, 45, SCR_W, SCR_H - 45, BG_COLOR);
  drawHeader();

  String title = dev.name; title.toUpperCase();
  if (title.length() > 28) title = title.substring(0, 28);

  tft.fillCircle(18, 64, 5, dev.online ? GREEN_OK : RED_ACCENT);
  tft.setFreeFont(&FreeSansBold12pt7b); tft.setTextDatum(ML_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString(title, 30, 64);

  if (!dev.online) {
    tft.setFreeFont(&FreeSans12pt7b);
    tft.setTextDatum(MR_DATUM); tft.setTextColor(RED_ACCENT, BG_COLOR);
    tft.drawString("OFFLINE", SCR_W - 16, 64);
    tft.setTextDatum(MC_DATUM); tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("This monitor is currently offline.", SCR_W / 2, 160);
    tft.drawString("Data will appear when it reconnects.", SCR_W / 2, 190);
    drawPageDots(); return;
  }

  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextDatum(MR_DATUM); tft.setTextColor(GREEN_OK, BG_COLOR);
  tft.drawString("LIVE", SCR_W - 16, 64);

  int boxW = 220, boxH = 56, gap = 16;
  int col1 = (SCR_W - 2 * boxW - gap) / 2, col2 = col1 + boxW + gap;
  int row1Y = 86, row2Y = 150, infoY = 218;

  auto drawSensorBox = [&](int x, int y, const char* label, float value, bool hasVal, const char* unit, uint16_t valColor = TEXT_WHITE) {
    tft.fillRoundRect(x, y, boxW, boxH, 6, CARD_BG);
    tft.drawRoundRect(x, y, boxW, boxH, 6, CARD_BORDER);
    tft.setFreeFont(&FreeSans12pt7b); tft.setTextDatum(ML_DATUM);
    tft.setTextColor(TEXT_LABEL, CARD_BG); tft.drawString(label, x + 12, y + 18);
    tft.setFreeFont(&FreeSansBold18pt7b); tft.setTextDatum(ML_DATUM);
    if (hasVal) {
      tft.setTextColor(valColor, CARD_BG);
      char buf[16];
      if (strcmp(unit, "%") == 0) dtostrf(value, 0, 0, buf); else dtostrf(value, 0, 1, buf);
      strcat(buf, unit);
      tft.drawString(buf, x + 12, y + 42);
    } else { tft.setTextColor(TEXT_DIM, CARD_BG); tft.drawString("--", x + 12, y + 42); }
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

  bool hasInfo = dev.hasTempSplit || dev.hasVoltage || dev.hasPower;
  if (hasInfo) {
    int statW = 2 * boxW + gap;
    tft.fillRoundRect(col1, infoY, statW, 34, 6, CARD_BG);
    tft.drawRoundRect(col1, infoY, statW, 34, 6, CARD_BORDER);
    tft.setFreeFont(&FreeSans12pt7b); tft.setTextDatum(ML_DATUM);
    int infoX = col1 + 14;
    if (dev.hasTempSplit) {
      tft.setTextColor(TEXT_LABEL, CARD_BG); tft.drawString("Split:", infoX, infoY + 17);
      uint16_t sc = GREEN_OK;
      if (dev.tempSplit < 14 || dev.tempSplit > 22) sc = AMBER_WARN;
      if (dev.tempSplit < 10 || dev.tempSplit > 30) sc = RED_ACCENT;
      tft.setTextColor(sc, CARD_BG);
      char sb[12]; dtostrf(dev.tempSplit, 0, 1, sb); strcat(sb, "\xB0""F");
      tft.drawString(sb, infoX + 70, infoY + 17); infoX += 180;
    }
    if (dev.hasVoltage) {
      tft.setTextColor(TEXT_LABEL, CARD_BG); tft.drawString("Volts:", infoX, infoY + 17);
      tft.setTextColor(TEXT_WHITE, CARD_BG);
      char vb[10]; dtostrf(dev.voltage, 0, 1, vb);
      tft.drawString(vb, infoX + 70, infoY + 17); infoX += 160;
    }
    if (dev.hasPower) {
      tft.setTextColor(TEXT_LABEL, CARD_BG); tft.drawString("Pwr:", infoX, infoY + 17);
      tft.setTextColor(TEXT_WHITE, CARD_BG);
      char pb[12]; dtostrf(dev.power, 0, 0, pb); strcat(pb, "W");
      tft.drawString(pb, infoX + 55, infoY + 17);
    }
  }
  drawPageDots();
}

const char* weatherDescription(int code) {
  if (code == 0) return "Clear Sky";     if (code <= 3) return "Partly Cloudy";
  if (code <= 48) return "Foggy";        if (code <= 55) return "Light Drizzle";
  if (code <= 57) return "Freezing Drizzle"; if (code <= 61) return "Light Rain";
  if (code <= 65) return "Rain";         if (code <= 67) return "Freezing Rain";
  if (code <= 71) return "Light Snow";   if (code <= 75) return "Snow";
  if (code <= 77) return "Snow Grains";  if (code <= 82) return "Rain Showers";
  if (code <= 86) return "Snow Showers"; if (code <= 95) return "Thunderstorm";
  if (code <= 99) return "Severe Storm"; return "Unknown";
}

uint16_t weatherColor(int code) {
  if (code == 0) return 0xFE60; if (code <= 3) return CYAN_ACCENT;
  if (code <= 48) return TEXT_DIM; if (code <= 67) return BLUE_ACCENT;
  if (code <= 77) return TEXT_WHITE; if (code <= 86) return BLUE_ACCENT;
  return RED_ACCENT;
}

void drawWeatherPage() {
  tft.fillRect(0, 45, SCR_W, SCR_H - 45, BG_COLOR);
  drawHeader();

  if (!monitor.weather.hasData) {
    tft.setFreeFont(&FreeSans12pt7b); tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("Weather data unavailable", SCR_W / 2, 170);
    drawPageDots(); return;
  }

  tft.setFreeFont(&FreeSansBold12pt7b); tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("LOCAL WEATHER", SCR_W / 2, 64);

  tft.setFreeFont(&FreeSansBold24pt7b); tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  tft.drawString(String((int)round(monitor.weather.temperature)) + "\xB0""F", SCR_W / 3, 110);

  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextColor(weatherColor(monitor.weather.weatherCode), BG_COLOR);
  tft.drawString(weatherDescription(monitor.weather.weatherCode), SCR_W / 3, 145);

  int col2x = SCR_W * 2 / 3;
  tft.setFreeFont(&FreeSans12pt7b); tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_LABEL, BG_COLOR); tft.drawString("Feels Like", col2x, 92);
  tft.setTextColor(TEXT_WHITE, BG_COLOR); tft.drawString(String((int)round(monitor.weather.feelsLike)) + "\xB0""F", col2x, 114);
  tft.setTextColor(TEXT_LABEL, BG_COLOR); tft.drawString("Humidity", col2x, 140);
  tft.setTextColor(TEXT_WHITE, BG_COLOR); tft.drawString(String(monitor.weather.humidity) + "%", col2x, 162);

  int boxY = 185, boxW = 130, boxH = 72, gap = 16;
  int totalW = 3 * boxW + 2 * gap, startX = (SCR_W - totalW) / 2;

  tft.fillRoundRect(startX, boxY, boxW, boxH, 8, CARD_BG);
  tft.drawRoundRect(startX, boxY, boxW, boxH, 8, CARD_BORDER);
  tft.setTextDatum(MC_DATUM); tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString("Wind", startX + boxW / 2, boxY + 22);
  tft.setTextColor(TEXT_WHITE, CARD_BG);
  tft.drawString(String((int)round(monitor.weather.windSpeed)) + " mph", startX + boxW / 2, boxY + 50);

  int bx2 = startX + boxW + gap;
  tft.fillRoundRect(bx2, boxY, boxW, boxH, 8, CARD_BG);
  tft.drawRoundRect(bx2, boxY, boxW, boxH, 8, CARD_BORDER);
  tft.setTextColor(RED_ACCENT, CARD_BG); tft.drawString("High", bx2 + boxW / 2, boxY + 22);
  tft.setTextColor(TEXT_WHITE, CARD_BG); tft.drawString(String((int)round(monitor.weather.high)) + "\xB0""F", bx2 + boxW / 2, boxY + 50);

  int bx3 = bx2 + boxW + gap;
  tft.fillRoundRect(bx3, boxY, boxW, boxH, 8, CARD_BG);
  tft.drawRoundRect(bx3, boxY, boxW, boxH, 8, CARD_BORDER);
  tft.setTextColor(BLUE_ACCENT, CARD_BG); tft.drawString("Low", bx3 + boxW / 2, boxY + 22);
  tft.setTextColor(TEXT_WHITE, CARD_BG); tft.drawString(String((int)round(monitor.weather.low)) + "\xB0""F", bx3 + boxW / 2, boxY + 50);

  drawPageDots();
}

void drawFilterPage() {
  tft.fillRect(0, 45, SCR_W, SCR_H - 45, BG_COLOR);
  drawHeader();

  if (monitor.filterNeeded && !monitor.filterOrdered && !filterOrderSent) {
    tft.setFreeFont(&FreeSansBold12pt7b); tft.setTextDatum(MC_DATUM);
    tft.setTextColor(AMBER_WARN, BG_COLOR);
    tft.drawString("FILTER CHANGE NEEDED", SCR_W / 2, 72);
    tft.setFreeFont(&FreeSans12pt7b); tft.setTextColor(TEXT_LABEL, BG_COLOR);
    tft.drawString("Your system's diagnostics indicate", SCR_W / 2, 106);
    tft.drawString("it's time for a new air filter.", SCR_W / 2, 130);
    tft.drawString("A clean filter improves air quality,", SCR_W / 2, 160);
    tft.drawString("efficiency, and system life.", SCR_W / 2, 184);

    tft.fillRoundRect(100, 210, 280, 56, 10, BLUE_ACCENT);
    tft.setFreeFont(&FreeSansBold12pt7b); tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, BLUE_ACCENT);
    tft.drawString("TAP TO ORDER", SCR_W / 2, 230);
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextColor(TEXT_DIM, BLUE_ACCENT);
    tft.drawString("NEW FILTER", SCR_W / 2, 254);
    showingFilterPrompt = true;

  } else if (DEMO_FILTER_ALERT && demoFilterStage == 2) {
    tft.setFreeFont(&FreeSansBold12pt7b); tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, BG_COLOR);
    tft.drawString("FILTER ORDERED", SCR_W / 2, 70);
    tft.fillCircle(SCR_W / 2, 128, 32, tft.color565(0, 20, 0));
    tft.drawCircle(SCR_W / 2, 128, 32, GREEN_OK);
    tft.setFreeFont(&FreeSansBold18pt7b);
    tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
    tft.drawString("OK", SCR_W / 2, 132);
    tft.setFreeFont(&FreeSans12pt7b); tft.setTextColor(TEXT_LABEL, BG_COLOR);
    tft.drawString("Your technician has ordered", SCR_W / 2, 186);
    tft.drawString("your new filter.", SCR_W / 2, 210);

    tft.fillRoundRect(160, 244, 160, 32, 8, tft.color565(40, 40, 40));
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextColor(TEXT_DIM, tft.color565(40, 40, 40));
    tft.drawString("RESET DEMO", SCR_W / 2, 258);
    showingFilterPrompt = false;

  } else if (monitor.filterOrdered || filterOrderSent) {
    tft.setFreeFont(&FreeSansBold12pt7b); tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, BG_COLOR);
    tft.drawString("FILTER ORDER SUBMITTED", SCR_W / 2, 80);
    tft.fillCircle(SCR_W / 2, 140, 32, tft.color565(0, 20, 0));
    tft.drawCircle(SCR_W / 2, 140, 32, GREEN_OK);
    tft.setFreeFont(&FreeSansBold18pt7b);
    tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
    tft.drawString("OK", SCR_W / 2, 144);
    tft.setFreeFont(&FreeSans12pt7b); tft.setTextColor(TEXT_LABEL, BG_COLOR);
    tft.drawString("Your technician has been notified.", SCR_W / 2, 198);
    tft.drawString("A new filter will be delivered", SCR_W / 2, 224);
    tft.drawString("at your next service visit.", SCR_W / 2, 250);
    showingFilterPrompt = false;

  } else {
    tft.setFreeFont(&FreeSansBold12pt7b); tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, BG_COLOR);
    tft.drawString("AIR FILTER STATUS", SCR_W / 2, 72);

    int onlineCount = 0;
    for (int i = 0; i < monitor.deviceCount; i++) if (monitor.devices[i].online) onlineCount++;

    if (onlineCount > 0) {
      int perRow = min(onlineCount, 3);
      int bW = min(160, (420 / max(perRow, 1)));
      int gap = 14, totalW = perRow * bW + (perRow - 1) * gap;
      int startX = (SCR_W - totalW) / 2, drawn = 0;
      for (int i = 0; i < monitor.deviceCount && drawn < 3; i++) {
        if (!monitor.devices[i].online) continue;
        int bx = startX + drawn * (bW + gap), by = 96;
        tft.fillRoundRect(bx, by, bW, 90, 8, tft.color565(0, 20, 0));
        tft.drawRoundRect(bx, by, bW, 90, 8, GREEN_OK);
        tft.fillCircle(bx + bW / 2, by + 32, 18, tft.color565(0, 30, 0));
        tft.drawCircle(bx + bW / 2, by + 32, 18, GREEN_OK);
        tft.setFreeFont(&FreeSansBold12pt7b); tft.setTextDatum(MC_DATUM);
        tft.setTextColor(GREEN_OK, tft.color565(0, 30, 0));
        tft.drawString("OK", bx + bW / 2, by + 35);
        tft.setFreeFont(&FreeSans9pt7b); tft.setTextColor(TEXT_LABEL, tft.color565(0, 20, 0));
        String dn = monitor.devices[i].name;
        if ((int)dn.length() > bW / 8) dn = dn.substring(0, bW / 8);
        tft.drawString(dn, bx + bW / 2, by + 74);
        drawn++;
      }
    } else {
      tft.fillCircle(SCR_W / 2, 150, 32, tft.color565(0, 20, 0));
      tft.drawCircle(SCR_W / 2, 150, 32, GREEN_OK);
      tft.setFreeFont(&FreeSansBold18pt7b);
      tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
      tft.drawString("OK", SCR_W / 2, 154);
    }

    tft.setFreeFont(&FreeSans12pt7b); tft.setTextColor(TEXT_LABEL, BG_COLOR);
    tft.setTextDatum(MC_DATUM);
    tft.drawString("All filters performing normally", SCR_W / 2, 210);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("Monitored by Absolute Best Air", SCR_W / 2, 236);
    showingFilterPrompt = false;
  }
  drawPageDots();
}

// ============================================================
//  Thermostat page (480x320 - 3D styled)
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
      tstat.outputHeat = false; tstat.outputCool = false;
      tstat.outputFan = (tstat.fanMode == FAN_ON);
      tstat.runState = tstat.outputFan ? STATE_FAN_ONLY : STATE_IDLE;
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
}

void draw3DPanel(int x, int y, int w, int h, int r) {
  tft.fillRoundRect(x + 2, y + 2, w, h, r, SHADOW_DARK);
  tft.fillRoundRect(x, y, w, h, r, PANEL_BG);
  tft.drawRoundRect(x, y, w, h, r, HIGHLIGHT_EDGE);
  tft.drawFastHLine(x + r, y + 1, w - 2*r, PANEL_LIGHT);
  tft.drawFastVLine(x + 1, y + r, h - 2*r, PANEL_LIGHT);
}

void drawInsetWell(int x, int y, int w, int h, int r) {
  tft.drawRoundRect(x - 1, y - 1, w + 2, h + 2, r, SHADOW_DARK);
  tft.fillRoundRect(x, y, w, h, r, darkenColor(BG_COLOR, 2));
  tft.drawFastHLine(x + r, y, w - 2*r, SHADOW_MED);
  tft.drawFastVLine(x, y + r, h - 2*r, SHADOW_MED);
  tft.drawFastHLine(x + r, y + h - 1, w - 2*r, HIGHLIGHT_EDGE);
}

void draw3DButton(int x, int y, int w, int h, int r, uint16_t faceColor, const char* label, bool raised) {
  if (raised) {
    tft.fillRoundRect(x + 2, y + 3, w, h, r, SHADOW_DARK);
    tft.fillRoundRect(x + 1, y + 2, w, h, r, SHADOW_MED);
  }
  tft.fillRoundRect(x, y, w, h, r, faceColor);
  uint16_t hi = lightenColor(faceColor, 4), lo = darkenColor(faceColor, 6);
  tft.drawFastHLine(x + r, y + 1, w - 2*r, hi);
  tft.drawFastVLine(x + 1, y + r, h - 2*r, hi);
  tft.drawFastHLine(x + r, y + h - 2, w - 2*r, lo);
  tft.drawFastVLine(x + w - 2, y + r, h - 2*r, lo);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, faceColor);
  tft.drawString(label, x + w/2, y + h/2);
}

void draw3DBottomButton(int x, int y, int w, int h, int r, uint16_t borderColor, const char* label) {
  tft.fillRoundRect(x + 1, y + 2, w, h, r, SHADOW_DARK);
  tft.fillRoundRect(x, y, w, h, r, PANEL_BG);
  tft.drawRoundRect(x, y, w, h, r, borderColor);
  tft.setFreeFont(NULL); tft.setTextSize(1);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(borderColor, PANEL_BG);
  tft.drawString(label, x + w/2, y + h/2);
}

void drawStatusDot3D(int cx, int cy, int r, uint16_t color) {
  tft.fillCircle(cx + 1, cy + 1, r, SHADOW_DARK);
  tft.fillCircle(cx, cy, r, color);
  tft.fillCircle(cx - 1, cy - 1, r/2, lightenColor(color, 8));
}

#define TSTAT_PANEL_L_X  6
#define TSTAT_PANEL_L_W  260
#define TSTAT_PANEL_R_X  276
#define TSTAT_PANEL_R_W  198

void drawTstatFrame() {
  tft.fillScreen(BG_COLOR);
  for (int i = 0; i < SCR_H; i += 2) {
    tft.drawFastHLine(0, i, SCR_W, (i < SCR_H/2) ? TSTAT_BG_GRAD2 : BG_COLOR);
  }

  draw3DPanel(2, 2, SCR_W - 4, 32, 4);
  draw3DPanel(TSTAT_PANEL_L_X, 42, TSTAT_PANEL_L_W, 230, 8);
  drawInsetWell(TSTAT_PANEL_L_X + 14, 56, TSTAT_PANEL_L_W - 28, 130, 6);
  draw3DPanel(TSTAT_PANEL_R_X, 42, TSTAT_PANEL_R_W, 230, 8);

  tft.setFreeFont(&FreeSansBold18pt7b);
  draw3DButton(TSTAT_PANEL_R_X + 14, 52, TSTAT_PANEL_R_W - 28, 56, 8, ORANGE_HEAT, "+", true);
  draw3DButton(TSTAT_PANEL_R_X + 14, 210, TSTAT_PANEL_R_W - 28, 56, 8, TSTAT_BLUE, "-", true);

  drawInsetWell(TSTAT_PANEL_R_X + 24, 118, TSTAT_PANEL_R_W - 48, 80, 6);
  tft.setFreeFont(&FreeSans12pt7b); tft.setTextDatum(TC_DATUM);
  tft.setTextColor(TEXT_DIM, darkenColor(BG_COLOR, 2));
  tft.drawString("SET", TSTAT_PANEL_R_X + TSTAT_PANEL_R_W / 2, 122);

  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextColor(TEXT_DIM, darkenColor(BG_COLOR, 2));
  tft.drawString("\xB0""F", TSTAT_PANEL_L_X + TSTAT_PANEL_L_W - 30, 100);

  draw3DPanel(2, SCR_H - 38, SCR_W - 4, 36, 4);
  tstatFrameDrawn = true;
}

void drawTstatDynamic() {
  const char* modeStr; uint16_t modeColor;
  switch (tstat.sysMode) {
    case MODE_HEAT: modeStr = "HEAT"; modeColor = ORANGE_HEAT; break;
    case MODE_COOL: modeStr = "COOL"; modeColor = TSTAT_BLUE; break;
    case MODE_AUTO: modeStr = "AUTO"; modeColor = GREEN_OK; break;
    default:        modeStr = "OFF";  modeColor = TEXT_DIM; break;
  }

  tft.fillRoundRect(8, 6, 72, 24, 4, modeColor);
  tft.drawRoundRect(8, 6, 72, 24, 4, lightenColor(modeColor, 4));
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(BG_COLOR, modeColor);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.drawString(modeStr, 44, 18);

  tft.fillRect(100, 6, 100, 24, PANEL_BG);
  tft.setTextColor(tstat.fanMode == FAN_ON ? GREEN_OK : TEXT_DIM, PANEL_BG);
  tft.drawString(tstat.fanMode == FAN_ON ? "FAN ON" : "FAN AUTO", 150, 18);

  tft.fillRect(280, 6, 130, 24, PANEL_BG);
  if (tstat.runState != STATE_IDLE) {
    const char* runStr; uint16_t runColor;
    switch (tstat.runState) {
      case STATE_HEATING:  runStr = "HEATING";  runColor = ORANGE_HEAT; break;
      case STATE_COOLING:  runStr = "COOLING";  runColor = TSTAT_BLUE; break;
      case STATE_FAN_ONLY: runStr = "FAN";      runColor = GREEN_OK; break;
      default:             runStr = "";          runColor = TEXT_DIM; break;
    }
    drawStatusDot3D(292, 18, 4, runColor);
    tft.setTextColor(runColor, PANEL_BG);
    tft.drawString(runStr, 340, 18);
  }

  drawStatusDot3D(SCR_W - 16, 18, 4, (WiFi.status() == WL_CONNECTED) ? GREEN_OK : RED_ACCENT);

  uint16_t wellBg = darkenColor(BG_COLOR, 2);
  tft.fillRoundRect(TSTAT_PANEL_L_X + 15, 70, TSTAT_PANEL_L_W - 30, 110, 4, wellBg);

  tft.setTextDatum(MC_DATUM);
  if (tstat.sensorOk) {
    uint16_t tempColor = TEXT_WHITE;
    if (tstat.runState == STATE_HEATING) tempColor = ORANGE_HEAT;
    else if (tstat.runState == STATE_COOLING) tempColor = TSTAT_BLUE;
    tft.setFreeFont(&FreeSansBold24pt7b);
    char tempBuf[8]; snprintf(tempBuf, sizeof(tempBuf), "%.0f", tstat.currentTemp);
    tft.setTextColor(SHADOW_DARK, wellBg); tft.drawString(tempBuf, TSTAT_PANEL_L_X + TSTAT_PANEL_L_W/2 + 1, 128);
    tft.setTextColor(tempColor, wellBg); tft.drawString(tempBuf, TSTAT_PANEL_L_X + TSTAT_PANEL_L_W/2, 127);
  } else {
    tft.setFreeFont(&FreeSansBold18pt7b);
    tft.setTextColor(RED_ACCENT, wellBg);
    tft.drawString("ERR", TSTAT_PANEL_L_X + TSTAT_PANEL_L_W/2, 127);
  }

  char humBuf[16]; snprintf(humBuf, sizeof(humBuf), "%.0f%% RH", tstat.currentHumidity);
  int humW = 110, humH = 28;
  int humX = TSTAT_PANEL_L_X + TSTAT_PANEL_L_W/2 - humW/2, humY = 210;
  tft.fillRoundRect(humX + 1, humY + 2, humW, humH, 6, SHADOW_DARK);
  tft.fillRoundRect(humX, humY, humW, humH, 6, PANEL_BG);
  tft.drawRoundRect(humX, humY, humW, humH, 6, HIGHLIGHT_EDGE);
  tft.setFreeFont(&FreeSans9pt7b); tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT, PANEL_BG);
  tft.drawString(humBuf, humX + humW/2, humY + humH/2);

  tft.fillRoundRect(TSTAT_PANEL_R_X + 25, 140, TSTAT_PANEL_R_W - 50, 56, 4, wellBg);

  float displaySP; uint16_t spColor;
  if (tstat.sysMode == MODE_HEAT) { displaySP = tstat.setpointHeat; spColor = ORANGE_HEAT; }
  else if (tstat.sysMode == MODE_COOL) { displaySP = tstat.setpointCool; spColor = TSTAT_BLUE; }
  else { displaySP = tstat.setpoint; spColor = tstat.sysMode == MODE_AUTO ? GREEN_OK : TEXT_DIM; }

  tft.setFreeFont(&FreeSansBold18pt7b); tft.setTextDatum(MC_DATUM);
  char spBuf[8]; snprintf(spBuf, sizeof(spBuf), "%.0f", displaySP);
  tft.setTextColor(SHADOW_DARK, wellBg); tft.drawString(spBuf, TSTAT_PANEL_R_X + TSTAT_PANEL_R_W/2 + 1, 172);
  tft.setTextColor(spColor, wellBg); tft.drawString(spBuf, TSTAT_PANEL_R_X + TSTAT_PANEL_R_W/2, 171);

  int btnY = SCR_H - 34;
  draw3DBottomButton(8, btnY, 120, 28, 4, modeColor, "MODE");
  draw3DBottomButton(138, btnY, 120, 28, 4, TEXT_DIM, "FAN");

  int onCnt = 0;
  for (int i = 0; i < monitor.deviceCount; i++) if (monitor.devices[i].online) onCnt++;
  char monBuf[20]; snprintf(monBuf, sizeof(monBuf), "MONITORS (%d)", onCnt);
  draw3DBottomButton(268, btnY, 206, 28, 4, CYAN_ACCENT, monBuf);
}

void drawThermostatPage() {
  if (!tstatFrameDrawn) drawTstatFrame();
  drawTstatDynamic();
}

void drawTstatModeSelect() {
  tft.fillScreen(BG_COLOR);
  draw3DPanel(40, 8, SCR_W - 80, 36, 6);
  tft.setFreeFont(&FreeSans12pt7b); tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, PANEL_BG);
  tft.drawString("System Mode", SCR_W / 2, 26);

  int btnW = 200, btnH = 44, startX = (SCR_W - btnW) / 2, gap = 10, y = 55;
  uint16_t colors[] = { TSTAT_BLUE, ORANGE_HEAT, GREEN_OK, TEXT_DIM };
  const char* labels[] = { "COOL", "HEAT", "AUTO", "OFF" };
  SystemMode modes[] = { MODE_COOL, MODE_HEAT, MODE_AUTO, MODE_OFF };

  tft.setFreeFont(&FreeSans12pt7b);
  for (int i = 0; i < 4; i++) {
    bool active = (tstat.sysMode == modes[i]);
    if (active) { draw3DButton(startX, y, btnW, btnH, 8, colors[i], labels[i], true); }
    else {
      tft.fillRoundRect(startX + 1, y + 2, btnW, btnH, 8, SHADOW_DARK);
      tft.fillRoundRect(startX, y, btnW, btnH, 8, PANEL_BG);
      tft.drawRoundRect(startX, y, btnW, btnH, 8, colors[i]);
      tft.setTextDatum(MC_DATUM); tft.setTextColor(colors[i], PANEL_BG);
      tft.drawString(labels[i], startX + btnW/2, y + btnH/2);
    }
    y += btnH + gap;
  }
  draw3DBottomButton((SCR_W - 100) / 2, SCR_H - 40, 100, 28, 4, TEXT_LABEL, "BACK");
}

void drawTstatFanSelect() {
  tft.fillScreen(BG_COLOR);
  draw3DPanel(40, 14, SCR_W - 80, 36, 6);
  tft.setFreeFont(&FreeSans12pt7b); tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, PANEL_BG);
  tft.drawString("Fan Mode", SCR_W / 2, 32);

  int btnW = 200, btnH = 56, startX = (SCR_W - btnW) / 2, gap = 20, y = 70;

  tft.setFreeFont(&FreeSans12pt7b);
  if (tstat.fanMode == FAN_AUTO) { draw3DButton(startX, y, btnW, btnH, 8, TSTAT_BLUE, "AUTO", true); }
  else {
    tft.fillRoundRect(startX + 1, y + 2, btnW, btnH, 8, SHADOW_DARK);
    tft.fillRoundRect(startX, y, btnW, btnH, 8, PANEL_BG);
    tft.drawRoundRect(startX, y, btnW, btnH, 8, TSTAT_BLUE);
    tft.setTextDatum(MC_DATUM); tft.setTextColor(TSTAT_BLUE, PANEL_BG);
    tft.drawString("AUTO", startX + btnW/2, y + btnH/2);
  }

  y += btnH + gap;
  if (tstat.fanMode == FAN_ON) { draw3DButton(startX, y, btnW, btnH, 8, GREEN_OK, "ON", true); }
  else {
    tft.fillRoundRect(startX + 1, y + 2, btnW, btnH, 8, SHADOW_DARK);
    tft.fillRoundRect(startX, y, btnW, btnH, 8, PANEL_BG);
    tft.drawRoundRect(startX, y, btnW, btnH, 8, GREEN_OK);
    tft.setTextDatum(MC_DATUM); tft.setTextColor(GREEN_OK, PANEL_BG);
    tft.drawString("ON", startX + btnW/2, y + btnH/2);
  }
  draw3DBottomButton((SCR_W - 100) / 2, SCR_H - 40, 100, 28, 4, TEXT_LABEL, "BACK");
}

bool handleThermostatTouch(int tx, int ty) {
  if (tstatScreen == TSTAT_MODE_SELECT) {
    int btnW = 200, btnH = 44, startX = (SCR_W - btnW) / 2, gap = 10, y = 55;
    SystemMode modes[] = { MODE_COOL, MODE_HEAT, MODE_AUTO, MODE_OFF };
    for (int i = 0; i < 4; i++) {
      if (tx >= startX && tx < startX + btnW && ty >= y && ty < y + btnH) {
        tstat.sysMode = modes[i]; saveTstatSettings();
        tstatScreen = TSTAT_MAIN; tstatFrameDrawn = false;
        drawThermostatPage(); return true;
      }
      y += btnH + gap;
    }
    if (ty >= SCR_H - 40 && ty < SCR_H - 12 && tx >= (SCR_W-100)/2 && tx < (SCR_W+100)/2) {
      tstatScreen = TSTAT_MAIN; tstatFrameDrawn = false; drawThermostatPage(); return true;
    }
    return true;
  }

  if (tstatScreen == TSTAT_FAN_SELECT) {
    int btnW = 200, btnH = 56, startX = (SCR_W - btnW) / 2, gap = 20;
    if (tx >= startX && tx < startX + btnW && ty >= 70 && ty < 70 + btnH) {
      tstat.fanMode = FAN_AUTO; saveTstatSettings();
      tstatScreen = TSTAT_MAIN; tstatFrameDrawn = false; drawThermostatPage(); return true;
    }
    if (tx >= startX && tx < startX + btnW && ty >= 70 + btnH + gap && ty < 70 + 2*btnH + gap) {
      tstat.fanMode = FAN_ON; saveTstatSettings();
      tstatScreen = TSTAT_MAIN; tstatFrameDrawn = false; drawThermostatPage(); return true;
    }
    if (ty >= SCR_H - 40 && ty < SCR_H - 12 && tx >= (SCR_W-100)/2 && tx < (SCR_W+100)/2) {
      tstatScreen = TSTAT_MAIN; tstatFrameDrawn = false; drawThermostatPage(); return true;
    }
    return true;
  }

  int plusX = TSTAT_PANEL_R_X + 14, plusY = 52, plusW = TSTAT_PANEL_R_W - 28, plusH = 56;
  if (tx >= plusX && tx < plusX + plusW && ty >= plusY && ty < plusY + plusH) {
    if (tstat.sysMode == MODE_HEAT) tstat.setpointHeat = min(90.0f, tstat.setpointHeat + 1.0f);
    else if (tstat.sysMode == MODE_COOL) tstat.setpointCool = min(90.0f, tstat.setpointCool + 1.0f);
    else if (tstat.sysMode == MODE_AUTO) tstat.setpoint = min(90.0f, tstat.setpoint + 1.0f);
    saveTstatSettings(); drawThermostatPage(); return true;
  }

  int minusY = 210;
  if (tx >= plusX && tx < plusX + plusW && ty >= minusY && ty < minusY + plusH) {
    if (tstat.sysMode == MODE_HEAT) tstat.setpointHeat = max(50.0f, tstat.setpointHeat - 1.0f);
    else if (tstat.sysMode == MODE_COOL) tstat.setpointCool = max(60.0f, tstat.setpointCool - 1.0f);
    else if (tstat.sysMode == MODE_AUTO) tstat.setpoint = max(60.0f, tstat.setpoint - 1.0f);
    saveTstatSettings(); drawThermostatPage(); return true;
  }

  int btnY = SCR_H - 34;
  if (tx >= 8 && tx < 128 && ty >= btnY && ty < SCR_H) {
    tstatScreen = TSTAT_MODE_SELECT; tstatFrameDrawn = false; drawTstatModeSelect(); return true;
  }
  if (tx >= 138 && tx < 258 && ty >= btnY && ty < SCR_H) {
    tstatScreen = TSTAT_FAN_SELECT; tstatFrameDrawn = false; drawTstatFanSelect(); return true;
  }
  if (tx >= 268 && tx < 474 && ty >= btnY && ty < SCR_H) {
    tstatFrameDrawn = false; onThermostatPage = false; currentPage = 0;
    recalcTotalPages(); drawCurrentPage(); return true;
  }
  return false;
}

// ============================================================
//  Page navigation
// ============================================================
void drawCurrentPage() {
  if (currentPage == 0) drawHomeOverview();
  else if (currentPage <= monitor.deviceCount) drawDevicePage(currentPage - 1);
  else if (currentPage == monitor.deviceCount + 1) drawWeatherPage();
  else drawFilterPage();
}

void recalcTotalPages() { totalPages = 1 + monitor.deviceCount + 1 + 1; }

// ============================================================
//  Data Fetching
// ============================================================
bool fetchMonitoringData() {
  httpsClient.setInsecure();
  httpsClient.setTimeout(10);
  if (!httpsClient.connect(SERVER_HOST, 443)) { Serial.println("[HTTP] Connect failed"); return false; }

  String path = String("/api/shared/") + String(savedToken) + "/monitoring";
  if (DEMO_FILTER_ALERT) path += "?demo=filter";
  httpsClient.print(String("GET ") + path + " HTTP/1.1\r\nHost: " + SERVER_HOST + "\r\nConnection: close\r\n\r\n");

  while (httpsClient.connected()) { String line = httpsClient.readStringUntil('\n'); if (line == "\r") break; }
  String body = "";
  while (httpsClient.available()) body += (char)httpsClient.read();
  httpsClient.stop();

  if (body.length() < 10) return false;

  if (body.length() > 0) {
    int fn = body.indexOf("\r\n");
    if (fn > 0 && fn < 10) {
      String hex = body.substring(0, fn);
      bool isHex = true;
      for (int i = 0; i < (int)hex.length(); i++) { if (!isxdigit(hex.charAt(i))) { isHex = false; break; } }
      if (isHex) {
        body = body.substring(fn + 2);
        int ec = body.lastIndexOf("\r\n0\r\n");
        if (ec > 0) body = body.substring(0, ec);
      }
    }
  }
  int js = body.indexOf('{');
  if (js > 0) body = body.substring(js);

  DynamicJsonDocument doc(16384);
  if (deserializeJson(doc, body)) { Serial.println("[HTTP] JSON parse error"); return false; }

  JsonObject customer = doc["customer"];
  if (!customer.isNull()) monitor.customerName = customer["name"].as<String>();
  monitor.sessionId = doc["sessionId"].as<String>();
  monitor.overallStatus = doc["overallStatus"].as<String>();
  monitor.filterNeeded = doc["filterNeeded"] | false;
  if (DEMO_FILTER_ALERT && demoFilterStage == 0) monitor.filterOrdered = false;
  else monitor.filterOrdered = doc["filterAlreadyOrdered"] | false;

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
  } else { monitor.weather.hasData = false; }

  recalcTotalPages();
  dataLoaded = true;
  Serial.printf("[HTTP] Loaded: %s, %d devices, status=%s\n", monitor.customerName.c_str(), monitor.deviceCount, monitor.overallStatus.c_str());
  return true;
}

void submitFilterOrder() {
  Serial.println("[HTTP] Submitting filter order...");
  httpsClient.setInsecure(); httpsClient.setTimeout(10);
  if (!httpsClient.connect(SERVER_HOST, 443)) return;
  String path = String("/api/shared/") + String(savedToken) + "/filter-order";
  String payload = "{}";
  httpsClient.print(String("POST ") + path + " HTTP/1.1\r\nHost: " + SERVER_HOST +
    "\r\nContent-Type: application/json\r\nContent-Length: " + String(payload.length()) +
    "\r\nConnection: close\r\n\r\n" + payload);
  while (httpsClient.connected()) { String line = httpsClient.readStringUntil('\n'); if (line == "\r") break; }
  String body = "";
  while (httpsClient.available()) body += (char)httpsClient.read();
  httpsClient.stop();
  filterOrderSent = true;
  monitor.filterOrdered = true;
}

// ============================================================
//  WebSocket
// ============================================================
void onWsMessage(websockets::WebsocketsMessage msg) {
  DynamicJsonDocument doc(8192);
  if (deserializeJson(doc, msg.data())) return;
  const char* type = doc["type"];
  if (!type) return;

  if (strcmp(type, "subscribed") == 0) { wsConnected = true; drawCurrentPage(); }
  else if (strcmp(type, "shelly_update") == 0 || strcmp(type, "reading_update") == 0) {
    fetchMonitoringData(); if (!onThermostatPage) drawCurrentPage();
  }
  else if (strcmp(type, "filter_order") == 0) {
    monitor.filterOrdered = true;
    if (DEMO_FILTER_ALERT) demoFilterStage = 1;
    if (currentPage == totalPages - 1) drawFilterPage();
  }
  else if (strcmp(type, "filter_order_status") == 0) {
    const char* st = doc["status"];
    if (st && (strcmp(st, "ordered") == 0 || strcmp(st, "completed") == 0)) {
      if (DEMO_FILTER_ALERT) demoFilterStage = 2;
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
      sub["type"] = "subscribe"; sub["sessionId"] = monitor.sessionId; sub["role"] = "viewer";
      String payload; serializeJson(sub, payload); wsClient.send(payload);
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
//  Screensaver
// ============================================================
void initSSParticles() {
  uint16_t colors[] = { CYAN_ACCENT, TSTAT_BLUE, BLUE_ACCENT, 0x2D7F, 0x07BF };
  for (int i = 0; i < SS_NUM_PARTICLES; i++) {
    ssParticles[i] = { (float)random(0, SCR_W), (float)random(0, SCR_H),
      random(-20, 21) * 0.1f, random(-10, 11) * 0.1f, colors[random(0, 5)], (uint8_t)random(1, 4) };
  }
}

void startScreensaver() {
  screensaverActive = true; ssWavePhase = 0; ssPulse = 0; ssPulseUp = true;
  initSSParticles(); tft.fillScreen(0x0000);
}

void drawSSWaves(float phase) {
  for (int wave = 0; wave < 3; wave++) {
    float amp = 24 + wave * 12, freq = 0.015 + wave * 0.004, yBase = 120 + wave * 40, phaseOff = wave * 1.2;
    uint16_t wc = wave == 0 ? TSTAT_BLUE : wave == 1 ? CYAN_ACCENT : (uint16_t)0x2D7F;
    for (int x = 0; x < SCR_W; x++) {
      tft.drawPixel(x, (int)(yBase + sin(x * freq + phase + phaseOff) * amp), wc);
      tft.drawPixel(x, (int)(yBase + sin(x * freq + phase + phaseOff + 0.3) * (amp - 4)), darkenColor(wc, 4));
    }
  }
}

void drawSSParticles() {
  for (int i = 0; i < SS_NUM_PARTICLES; i++) {
    SSParticle &p = ssParticles[i];
    tft.fillRect((int)p.x, (int)p.y, p.size, p.size, 0x0000);
    p.x += p.vx; p.y += p.vy;
    if (p.x < -5) p.x = SCR_W + 4; if (p.x > SCR_W + 4) p.x = -5;
    if (p.y < -5) p.y = SCR_H + 4; if (p.y > SCR_H + 4) p.y = -5;
    tft.fillCircle((int)p.x, (int)p.y, p.size, p.color);
    if (p.size >= 2) tft.drawPixel((int)p.x - 1, (int)p.y - 1, lightenColor(p.color, 6));
  }
}

void drawSSText(uint8_t pulse) {
  uint8_t glow = min((int)(8 + (pulse >> 2)), 0x1F);
  uint16_t aiC = (0 << 11) | ((glow * 2) << 5) | glow;
  uint16_t iaqC = (0 << 11) | ((glow * 2) << 5) | min((int)glow + 0x0F, 0x1F);

  tft.setTextDatum(MC_DATUM); tft.setFreeFont(&FreeSansBold24pt7b);
  tft.setTextColor(0x0000);
  tft.drawString("AI", SCR_W / 2 - 45, SCR_H - 60);
  tft.drawString("IAQ", SCR_W / 2 + 50, SCR_H - 60);
  tft.setTextColor(darkenColor(BLUE_ACCENT, 4));
  tft.drawString("AI", SCR_W / 2 - 46, SCR_H - 61);
  tft.setTextColor(aiC);
  tft.drawString("AI", SCR_W / 2 - 47, SCR_H - 62);
  tft.setTextColor(darkenColor(CYAN_ACCENT, 4));
  tft.drawString("IAQ", SCR_W / 2 + 49, SCR_H - 61);
  tft.setTextColor(iaqC);
  tft.drawString("IAQ", SCR_W / 2 + 48, SCR_H - 62);
}

void updateScreensaver() {
  tft.fillScreen(0x0000);
  drawSSWaves(ssWavePhase); ssWavePhase += 0.08;
  drawSSParticles();
  if (ssPulseUp) { ssPulse += 3; if (ssPulse >= 250) ssPulseUp = false; }
  else { ssPulse -= 3; if (ssPulse <= 10) ssPulseUp = true; }
  drawSSText(ssPulse);
}

void exitScreensaver() {
  screensaverActive = false; tstatFrameDrawn = false;
  onThermostatPage = true; tstatScreen = TSTAT_MAIN;
  drawThermostatPage();
}

void drawSplashScreen() {
  tft.fillScreen(BG_COLOR);
  tft.setTextDatum(MC_DATUM);
  tft.setFreeFont(&FreeSansBold24pt7b);
  tft.setTextColor(BLUE_ACCENT, BG_COLOR); tft.drawString("AI", SCR_W / 2 - 45, SCR_H / 2 - 30);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR); tft.drawString("IAQ", SCR_W / 2 + 50, SCR_H / 2 - 30);
  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextColor(TEXT_LABEL, BG_COLOR); tft.drawString("Home Comfort Monitor", SCR_W / 2, SCR_H / 2 + 20);
  tft.setTextColor(TEXT_DIM, BG_COLOR); tft.drawString("Absolute Best Air", SCR_W / 2, SCR_H / 2 + 80);
}

// ============================================================
//  Touch handling — normal mode
// ============================================================
void checkTouch() {
  int tx, ty;
  if (!getTouchPoint(tx, ty)) return;

  lastTouchTime = millis();

  if (screensaverActive) { exitScreensaver(); waitForRelease(); return; }

  if (onThermostatPage) { handleThermostatTouch(tx, ty); waitForRelease(); return; }

  if (currentPage == totalPages - 1) {
    if (showingFilterPrompt && ty >= 210 && ty <= 266 && tx >= 100 && tx <= 380) {
      showingFilterPrompt = false;
      if (DEMO_FILTER_ALERT) demoFilterStage = 1;
      submitFilterOrder(); drawFilterPage(); waitForRelease(); return;
    }
    if (DEMO_FILTER_ALERT && demoFilterStage == 2 && ty >= 244 && ty <= 276 && tx >= 160 && tx <= 320) {
      demoFilterStage = 0; filterOrderSent = false;
      monitor.filterOrdered = false; monitor.filterNeeded = true;
      drawFilterPage(); waitForRelease(); return;
    }
  }

  currentPage++;
  if (currentPage >= totalPages) {
    onThermostatPage = true; tstatScreen = TSTAT_MAIN; tstatFrameDrawn = false;
    drawThermostatPage();
  } else {
    lastPageSwitch = millis(); drawCurrentPage();
  }
  waitForRelease();
}

// ============================================================
//  Serial commands
// ============================================================
void checkSerialCommands() {
  if (!Serial.available()) return;
  String cmd = "";
  while (Serial.available()) { char c = Serial.read(); if (c == '\n' || c == '\r') break; cmd += c; }
  cmd.trim();
  if (cmd == "reset" || cmd == "setup") {
    prefs.begin("aiiaq", false); prefs.clear(); prefs.end(); ESP.restart();
  } else if (cmd == "status") {
    Serial.printf("[Status] WiFi: %s | WS: %s | Touch: %s | Customer: %s | Devices: %d\n",
      WiFi.status() == WL_CONNECTED ? "yes" : "no", wsConnected ? "yes" : "no",
      touchChip == TOUCH_FT6236 ? "FT6236" : touchChip == TOUCH_GT911 ? "GT911" : "NONE",
      savedCustName, monitor.deviceCount);
  } else if (cmd == "help") {
    Serial.println("[Commands] reset — clear config | status — show state | help");
  }
}

// ============================================================
//  Setup & Loop
// ============================================================
void setup() {
  Serial.begin(115200);
  Serial.println("\n[AI IAQ] ESP32 + HiLetgo 3.5\" TFT (Capacitive Touch) Starting...");

  tft.init();
  tft.setRotation(1);
  pinMode(BACKLIGHT_PIN, OUTPUT);
  digitalWrite(BACKLIGHT_PIN, HIGH);
  Serial.println("[Display] TFT initialized, backlight ON, rotation=1 (landscape 480x320)");

  Serial.println("[Display] Color test: RED...");
  tft.fillScreen(TFT_RED);
  delay(1000);
  Serial.println("[Display] Color test: BLUE...");
  tft.fillScreen(TFT_BLUE);
  delay(1000);
  Serial.println("[Display] Color test: BLACK...");
  tft.fillScreen(TFT_BLACK);
  delay(1000);
  Serial.println("[Display] Color test done, drawing splash...");

  drawSplashScreen();
  tft.setFreeFont(&FreeSans9pt7b); tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.drawString("Detecting touch...", SCR_W / 2, SCR_H / 2 + 50);

  initTouch();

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
    Serial.println("[Setup] No saved config — entering touch setup");
    setupStep = SETUP_WIFI_SSID;
    customerSearchMode = true;
    inputBuf[0] = 0; inputLen = 0;
    tft.fillScreen(BG_COLOR);
    drawSetupHeader();
    drawInputField("WiFi Network Name (SSID)");
    drawKeyboard();
    return;
  }

  Serial.printf("[Setup] Loaded: SSID=%s Token=%s Customer=%s\n", savedSSID, savedToken, savedCustName);
  drawSplashScreen();

  tft.setFreeFont(&FreeSans12pt7b); tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.drawString("Connecting...", SCR_W / 2, SCR_H / 2 + 50);

  WiFi.mode(WIFI_STA); WiFi.disconnect(true); delay(200);
  WiFi.begin(savedSSID, savedPass);
  unsigned long wifiStart = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - wifiStart < 15000) delay(500);

  if (WiFi.status() != WL_CONNECTED) {
    tft.fillRect(0, SCR_H / 2 + 30, SCR_W, 40, BG_COLOR);
    tft.setTextColor(RED_ACCENT, BG_COLOR);
    tft.drawString("WiFi Failed - Tap to setup", SCR_W / 2, SCR_H / 2 + 50);
    while (true) {
      int tx, ty;
      if (getTouchPoint(tx, ty)) {
        waitForRelease();
        setupStep = SETUP_WIFI_SSID; customerSearchMode = true;
        inputBuf[0] = 0; inputLen = 0;
        tft.fillScreen(BG_COLOR); drawSetupHeader();
        drawInputField("WiFi Network Name (SSID)"); drawKeyboard();
        return;
      }
      delay(50);
    }
  }

  tft.fillRect(0, SCR_H / 2 + 30, SCR_W, 40, BG_COLOR);
  tft.setTextColor(GREEN_OK, BG_COLOR);
  tft.drawString("Loading monitors...", SCR_W / 2, SCR_H / 2 + 50);

  if (!fetchMonitoringData()) {
    tft.fillRect(0, SCR_H / 2 + 30, SCR_W, 40, BG_COLOR);
    tft.setTextColor(RED_ACCENT, BG_COLOR);
    tft.drawString("Load failed", SCR_W / 2, SCR_H / 2 + 50);
    delay(3000);
  }

  tft.fillRect(0, SCR_H / 2 + 30, SCR_W, 40, BG_COLOR);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.drawString("Connecting live feed...", SCR_W / 2, SCR_H / 2 + 50);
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
      delay(100);
      if (setupStep == SETUP_WIFI_SSID || setupStep == SETUP_WIFI_PASS) {
        char key = getKeyAt(tx, ty); handleKeyPress(key);
      }
      else if (setupStep == SETUP_CUSTOMER) {
        if (customerSearchMode) {
          char key = getKeyAt(tx, ty); handleCustomerSearchKeyPress(key);
        } else {
          if (ty >= 86 && ty < 122) {
            customerSearchMode = true; inputBuf[0] = 0; inputLen = 0;
            drawCustomerSearchWithKeyboard();
          } else {
            handleCustomerSearchTouch(tx, ty);
          }
        }
      }
      waitForRelease();
    }
    checkSerialCommands();
    delay(30);
    return;
  }

  checkSerialCommands();

  if (wsClient.available()) wsClient.poll();

  if (!wsConnected && dataLoaded && millis() - lastReconnect > 10000) {
    lastReconnect = millis(); connectWebSocket();
  }

  if (!screensaverActive && millis() - lastTouchTime > SCREENSAVER_TIMEOUT) startScreensaver();

  if (screensaverActive) { updateScreensaver(); checkTouch(); delay(60); return; }

  if (millis() - lastDataRefresh > DATA_REFRESH_INTERVAL) {
    lastDataRefresh = millis(); fetchMonitoringData();
    if (!onThermostatPage) drawCurrentPage();
  }

  if (millis() - lastTstatTempRead > 5000) {
    lastTstatTempRead = millis();
    tstat.currentTemp = readRoomTemp();
    tstat.currentHumidity = readRoomHumidity();
    runThermostatLogic();
    if (onThermostatPage && tstatScreen == TSTAT_MAIN) drawThermostatPage();
  }

  if (!onThermostatPage && millis() - lastPageSwitch > PAGE_SWITCH_INTERVAL) {
    lastPageSwitch = millis(); currentPage++;
    if (currentPage >= totalPages) {
      onThermostatPage = true; tstatScreen = TSTAT_MAIN; tstatFrameDrawn = false;
      drawThermostatPage();
    } else { drawCurrentPage(); }
  }

  checkTouch();

  if (WiFi.status() != WL_CONNECTED) { WiFi.reconnect(); delay(5000); }
  delay(50);
}
