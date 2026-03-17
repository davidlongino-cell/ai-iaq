/*
 * AI IAQ - ESP32 CYD Customer Status Display
 * 
 * Customer-facing live HVAC status monitor with filter ordering.
 * Connects to hvacpro.replit.app via WebSocket and displays
 * system health, indoor comfort, and filter alerts.
 * Tap screen to order a new filter when prompted.
 *
 * Hardware: ESP32-2432S028 (CYD) or any ESP32 + ILI9341 TFT
 * 
 * Libraries required (install via Arduino Library Manager):
 *   - TFT_eSPI by Bodmer
 *   - ArduinoWebsockets by Gil Maimon
 *   - ArduinoJson by Benoit Blanchon
 *
 * TFT_eSPI setup for CYD (ESP32-2432S028):
 *   In Arduino/libraries/TFT_eSPI/User_Setup.h, set:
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
#include <TFT_eSPI.h>

const char* WIFI_SSID     = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* SHARE_TOKEN   = "YOUR_SHARE_TOKEN";

const char* SERVER_HOST   = "hvacpro.replit.app";
const char* API_PATH      = "/api/shared/";
const char* WS_URL        = "wss://hvacpro.replit.app/ws";

TFT_eSPI tft = TFT_eSPI();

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

#define SPLASH_PURPLE      0xA01F
#define SPLASH_RING_BLUE   0x5ADF
#define SPLASH_RING_GREEN  0x3E6C

#define TOUCH_IRQ 36

struct HvacReading {
  float returnTemp;
  float supplyTemp;
  float returnRh;
  float lowPressure;
  float highPressure;
  float superheat;
  float subcooling;
  float suctionLineTemp;
  float liquidLineTemp;
  float dischargeLineTemp;
  float outdoorAirTemp;
  float condenserVoltage;
  float condenserAmperage;
  float totalExternalStaticPressure;
  bool hasReturnTemp;
  bool hasSupplyTemp;
  bool hasReturnRh;
  bool hasLowPressure;
  bool hasHighPressure;
  bool hasSuperheat;
  bool hasSubcooling;
  bool hasSuctionLineTemp;
  bool hasLiquidLineTemp;
  bool hasDischargeLineTemp;
  bool hasOutdoorAirTemp;
  bool hasCondenserVoltage;
  bool hasCondenserAmperage;
  bool hasTotalESP;
};

struct SessionInfo {
  String name;
  String systemType;
  String refrigerantType;
  String sessionId;
  float tonnage;
  bool hasTonnage;
};

struct SystemStatus {
  String overallStatus;
  int failCount;
  int warnCount;
  bool filterNeeded;
  bool filterOrdered;
};

HvacReading currentReading;
SessionInfo session;
SystemStatus sysStatus;

using namespace websockets;
WebsocketsClient wsClient;
WiFiClientSecure httpsClient;

bool wsConnected = false;
bool sessionLoaded = false;
unsigned long lastReconnect = 0;
int currentPage = 0;
const int TOTAL_PAGES = 3;
unsigned long lastPageSwitch = 0;
const unsigned long PAGE_SWITCH_INTERVAL = 10000;
bool showingFilterPrompt = false;
bool filterOrderSent = false;
unsigned long filterPromptShownAt = 0;

uint16_t getStatusColor(float value, float warnLow, float warnHigh, float failLow, float failHigh) {
  if (value < failLow || value > failHigh) return RED_ACCENT;
  if (value < warnLow || value > warnHigh) return AMBER_WARN;
  return GREEN_OK;
}

void drawHeader() {
  tft.fillRect(0, 0, 320, 36, BG_COLOR);

  tft.fillCircle(10, 18, 5, wsConnected ? GREEN_OK : RED_ACCENT);

  tft.setFreeFont(&FreeSansBold9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  String dispName = session.name.length() > 0 ? session.name : "AI IAQ";
  if (dispName.length() > 16) dispName = dispName.substring(0, 16) + "..";
  tft.drawString(dispName, 22, 18);

  uint16_t statusColor = GREEN_OK;
  String statusText = "GOOD";
  if (sysStatus.overallStatus == "fail") {
    statusColor = RED_ACCENT;
    statusText = "ALERT";
  } else if (sysStatus.overallStatus == "warning") {
    statusColor = AMBER_WARN;
    statusText = "CHECK";
  }

  tft.fillRoundRect(254, 5, 60, 26, 4, statusColor);
  tft.setFreeFont(&FreeSansBold9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(BG_COLOR, statusColor);
  tft.drawString(statusText, 284, 18);

  tft.drawFastHLine(0, 36, 320, CARD_BORDER);
}

void drawPageDots() {
  int dotY = 234;
  int totalWidth = TOTAL_PAGES * 12;
  int startX = (320 - totalWidth) / 2;
  tft.fillRect(0, 228, 320, 12, BG_COLOR);
  for (int i = 0; i < TOTAL_PAGES; i++) {
    int dx = startX + i * 12 + 4;
    if (i == currentPage) {
      tft.fillCircle(dx, dotY, 3, BLUE_ACCENT);
    } else {
      tft.drawCircle(dx, dotY, 3, CARD_BORDER);
    }
  }
}

void drawBigTemp(int cx, int cy, float value, bool hasValue, const char* label, uint16_t color) {
  tft.setTextDatum(MC_DATUM);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString(label, cx, cy - 30);

  tft.setFreeFont(&FreeSansBold18pt7b);
  if (hasValue) {
    tft.setTextColor(color, CARD_BG);
    char buf[10];
    dtostrf(value, 0, 0, buf);
    strcat(buf, "\xB0");
    tft.drawString(buf, cx, cy + 6);
  } else {
    tft.setTextColor(TEXT_DIM, CARD_BG);
    tft.drawString("--", cx, cy + 6);
  }
}

void drawComfortPage() {
  tft.fillRect(0, 37, 320, 190, CARD_BG);
  drawHeader();

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT, CARD_BG);
  tft.drawString("YOUR HOME COMFORT", 160, 52);

  float tempSplit = 0;
  bool hasSplit = currentReading.hasReturnTemp && currentReading.hasSupplyTemp;
  if (hasSplit) tempSplit = currentReading.returnTemp - currentReading.supplyTemp;

  uint16_t returnColor = TEXT_WHITE;
  if (currentReading.hasReturnTemp) {
    if (currentReading.returnTemp > 80 || currentReading.returnTemp < 65) returnColor = AMBER_WARN;
    if (currentReading.returnTemp > 85 || currentReading.returnTemp < 60) returnColor = RED_ACCENT;
    else if (currentReading.returnTemp >= 68 && currentReading.returnTemp <= 76) returnColor = GREEN_OK;
  }

  drawBigTemp(85, 105, currentReading.returnTemp, currentReading.hasReturnTemp, "Indoor Temp", returnColor);
  drawBigTemp(235, 105, currentReading.supplyTemp, currentReading.hasSupplyTemp, "Vent Temp", CYAN_ACCENT);

  tft.drawFastVLine(160, 68, 70, CARD_BORDER);

  int infoY = 155;
  tft.setFreeFont(&FreeSans9pt7b);

  if (currentReading.hasReturnRh) {
    tft.setTextDatum(ML_DATUM);
    tft.setTextColor(TEXT_LABEL, CARD_BG);
    tft.drawString("Humidity:", 14, infoY);
    uint16_t rhColor = GREEN_OK;
    if (currentReading.returnRh > 60 || currentReading.returnRh < 30) rhColor = AMBER_WARN;
    if (currentReading.returnRh > 70 || currentReading.returnRh < 20) rhColor = RED_ACCENT;
    tft.setTextDatum(ML_DATUM);
    tft.setTextColor(rhColor, CARD_BG);
    char rhBuf[10];
    dtostrf(currentReading.returnRh, 0, 0, rhBuf);
    strcat(rhBuf, "%");
    tft.drawString(rhBuf, 100, infoY);
  }

  if (hasSplit) {
    tft.setTextDatum(ML_DATUM);
    tft.setTextColor(TEXT_LABEL, CARD_BG);
    tft.drawString("Cooling:", 174, infoY);
    uint16_t splitColor = getStatusColor(tempSplit, 14, 22, 10, 30);
    tft.setTextColor(splitColor, CARD_BG);
    char spBuf[12];
    dtostrf(tempSplit, 0, 1, spBuf);
    strcat(spBuf, "\xB0 split");
    tft.drawString(spBuf, 248, infoY);
  }

  if (sysStatus.overallStatus == "pass") {
    tft.fillRoundRect(30, 180, 260, 36, 6, tft.color565(0, 20, 0));
    tft.drawRoundRect(30, 180, 260, 36, 6, GREEN_OK);
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
    tft.drawString("System Running Normal", 160, 198);
  } else if (sysStatus.overallStatus == "warning") {
    tft.fillRoundRect(30, 180, 260, 36, 6, tft.color565(30, 20, 0));
    tft.drawRoundRect(30, 180, 260, 36, 6, AMBER_WARN);
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(AMBER_WARN, tft.color565(30, 20, 0));
    tft.drawString("Service Recommended", 160, 198);
  } else if (sysStatus.overallStatus == "fail") {
    tft.fillRoundRect(30, 180, 260, 36, 6, tft.color565(30, 0, 0));
    tft.drawRoundRect(30, 180, 260, 36, 6, RED_ACCENT);
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(RED_ACCENT, tft.color565(30, 0, 0));
    tft.drawString("Attention Needed", 160, 198);
  }

  drawPageDots();
}

void drawSystemPage() {
  tft.fillRect(0, 37, 320, 190, CARD_BG);
  drawHeader();

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT, CARD_BG);
  tft.drawString("SYSTEM PERFORMANCE", 160, 52);

  int startY = 62;
  int rowH = 24;
  int col1 = 10;
  int col2 = 168;
  int valW = 142;

  auto drawRow = [&](int x, int y, const char* label, float value, const char* unit, bool hasVal, uint16_t valColor = TEXT_WHITE) {
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(ML_DATUM);
    tft.setTextColor(TEXT_LABEL, CARD_BG);
    tft.drawString(label, x, y + 10);
    tft.setTextDatum(MR_DATUM);
    if (hasVal) {
      tft.setTextColor(valColor, CARD_BG);
      char buf[16];
      if (abs(value) >= 100) snprintf(buf, sizeof(buf), "%.0f%s", value, unit);
      else snprintf(buf, sizeof(buf), "%.1f%s", value, unit);
      tft.drawString(buf, x + valW, y + 10);
    } else {
      tft.setTextColor(TEXT_DIM, CARD_BG);
      tft.drawString("--", x + valW, y + 10);
    }
    tft.drawFastHLine(x, y + 22, valW, CARD_BORDER);
  };

  uint16_t shColor = currentReading.hasSuperheat ? getStatusColor(currentReading.superheat, 5, 15, 3, 25) : TEXT_DIM;
  uint16_t scColor = currentReading.hasSubcooling ? getStatusColor(currentReading.subcooling, 5, 14, 2, 20) : TEXT_DIM;

  drawRow(col1, startY, "Superheat", currentReading.superheat, " F", currentReading.hasSuperheat, shColor);
  drawRow(col2, startY, "Subcool", currentReading.subcooling, " F", currentReading.hasSubcooling, scColor);

  drawRow(col1, startY + rowH, "Low PSI", currentReading.lowPressure, "", currentReading.hasLowPressure, BLUE_ACCENT);
  drawRow(col2, startY + rowH, "High PSI", currentReading.highPressure, "", currentReading.hasHighPressure, RED_ACCENT);

  drawRow(col1, startY + rowH*2, "Suction", currentReading.suctionLineTemp, " F", currentReading.hasSuctionLineTemp);
  drawRow(col2, startY + rowH*2, "Liquid", currentReading.liquidLineTemp, " F", currentReading.hasLiquidLineTemp);

  drawRow(col1, startY + rowH*3, "Volts", currentReading.condenserVoltage, "V", currentReading.hasCondenserVoltage);
  drawRow(col2, startY + rowH*3, "Amps", currentReading.condenserAmperage, "A", currentReading.hasCondenserAmperage);

  drawRow(col1, startY + rowH*4, "Discharge", currentReading.dischargeLineTemp, " F", currentReading.hasDischargeLineTemp);
  drawRow(col2, startY + rowH*4, "Outdoor", currentReading.outdoorAirTemp, " F", currentReading.hasOutdoorAirTemp);

  if (session.systemType.length() > 0) {
    tft.drawFastHLine(10, startY + rowH*5 + 6, 300, CARD_BORDER);
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, CARD_BG);
    String sysLine = session.systemType;
    if (session.refrigerantType.length() > 0) sysLine += " | " + session.refrigerantType;
    if (sysLine.length() > 36) sysLine = sysLine.substring(0, 36);
    tft.drawString(sysLine, 160, startY + rowH*5 + 20);
  }

  drawPageDots();
}

void drawFilterPage() {
  tft.fillRect(0, 37, 320, 190, CARD_BG);
  drawHeader();

  if (sysStatus.filterNeeded && !sysStatus.filterOrdered && !filterOrderSent) {
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(AMBER_WARN, CARD_BG);
    tft.drawString("FILTER CHANGE NEEDED", 160, 56);

    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextColor(TEXT_LABEL, CARD_BG);
    tft.drawString("Your system's diagnostics indicate", 160, 82);
    tft.drawString("it's time for a new air filter.", 160, 100);
    tft.drawString("A clean filter improves air quality,", 160, 122);
    tft.drawString("efficiency, and system life.", 160, 140);

    tft.fillRoundRect(50, 160, 220, 50, 8, BLUE_ACCENT);
    tft.setFreeFont(&FreeSansBold12pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, BLUE_ACCENT);
    tft.drawString("TAP TO ORDER", 160, 180);

    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextColor(TEXT_DIM, BLUE_ACCENT);
    tft.drawString("NEW FILTER", 160, 198);

    showingFilterPrompt = true;
  } else if (sysStatus.filterOrdered || filterOrderSent) {
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, CARD_BG);
    tft.drawString("FILTER ORDER SUBMITTED", 160, 70);

    tft.fillCircle(160, 120, 24, tft.color565(0, 20, 0));
    tft.drawCircle(160, 120, 24, GREEN_OK);
    tft.setFreeFont(&FreeSansBold18pt7b);
    tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
    tft.drawString("\x13", 160, 122);
    tft.setFreeFont(&FreeSansBold12pt7b);
    tft.drawString("OK", 160, 122);

    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextColor(TEXT_LABEL, CARD_BG);
    tft.drawString("Your technician has been notified.", 160, 160);
    tft.drawString("A new filter will be delivered", 160, 180);
    tft.drawString("at your next service visit.", 160, 200);

    showingFilterPrompt = false;
  } else {
    tft.setFreeFont(&FreeSansBold9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, CARD_BG);
    tft.drawString("AIR FILTER STATUS", 160, 56);

    tft.fillCircle(160, 110, 30, tft.color565(0, 20, 0));
    tft.drawCircle(160, 110, 30, GREEN_OK);
    tft.setFreeFont(&FreeSansBold18pt7b);
    tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
    tft.drawString("OK", 160, 114);

    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextColor(TEXT_LABEL, CARD_BG);
    tft.drawString("Your air filter is performing", 160, 158);
    tft.drawString("within normal parameters.", 160, 178);

    tft.setTextColor(TEXT_DIM, CARD_BG);
    tft.drawString("Monitored by Absolute Best Air", 160, 206);

    showingFilterPrompt = false;
  }

  drawPageDots();
}

void drawCurrentPage() {
  switch (currentPage) {
    case 0: drawComfortPage(); break;
    case 1: drawSystemPage(); break;
    case 2: drawFilterPage(); break;
  }
}

void drawSplashGlowBackground() {
  tft.fillScreen(BG_COLOR);
  int cx = 160, cy = 80;
  for (int r = 80; r > 0; r -= 2) {
    uint8_t alpha = map(r, 0, 80, 20, 0);
    uint16_t c = tft.color565(alpha / 2, alpha / 2, alpha);
    tft.drawCircle(cx, cy, r, c);
  }
}

void drawSplashOrbitRing(int cx, int cy, int radius, float angle, uint16_t ringColor, uint16_t dotColor) {
  for (float a = 0; a < 360; a += 6) {
    float rad = a * PI / 180.0;
    int x = cx + (int)(radius * cos(rad));
    int y = cy + (int)(radius * sin(rad));
    if ((int)a % 12 < 6) tft.drawPixel(x, y, ringColor);
  }
  float rad = angle * PI / 180.0;
  int dx = cx + (int)(radius * cos(rad));
  int dy = cy + (int)(radius * sin(rad));
  tft.fillCircle(dx, dy, 3, dotColor);
  tft.drawCircle(dx, dy, 5, tft.color565(
    (dotColor >> 11) * 4, ((dotColor >> 5) & 0x3F) * 2, (dotColor & 0x1F) * 4
  ));
}

void drawSplashLogoCircle(int cx, int cy, int radius) {
  for (int r = radius; r > radius - 3; r--) tft.drawCircle(cx, cy, r, SPLASH_RING_BLUE);
  tft.fillCircle(cx, cy, radius - 4, BG_COLOR);
  for (int r = radius - 6; r > radius - 14; r--) {
    for (float a = -60; a > -120; a -= 2) {
      float rad = a * PI / 180.0;
      tft.drawPixel(cx + (int)(r * cos(rad)), cy + (int)(r * sin(rad)), tft.color565(8, 10, 14));
    }
  }
  tft.setTextDatum(MC_DATUM);
  tft.setFreeFont(&FreeSansBold12pt7b);
  tft.setTextColor(BLUE_ACCENT, BG_COLOR);
  tft.drawString("AI", cx - 16, cy - 4);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("IAQ", cx + 18, cy - 4);
  for (int i = -20; i <= 20; i++) {
    float wave = sin(i * 0.15) * 3;
    uint16_t wc = (i < 0) ? BLUE_ACCENT : CYAN_ACCENT;
    tft.drawPixel(cx + i, cy + 14 + (int)wave, wc);
    tft.drawPixel(cx + i, cy + 15 + (int)wave, wc);
  }
}

void drawSplashBrandText() {
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.drawString("Welcome to", 160, 128);
  tft.setFreeFont(&FreeSansBold18pt7b);
  tft.setTextColor(SPLASH_PURPLE, BG_COLOR);
  tft.drawString("AI", 128, 156);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("IAQ", 192, 156);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextColor(TEXT_LABEL, BG_COLOR);
  tft.drawString("Home Comfort Monitor", 160, 182);
  tft.setTextColor(tft.color565(30, 40, 50), BG_COLOR);
  tft.drawString("Absolute Best Air", 160, 226);
}

void drawSplashSpinner(int cx, int cy, int radius, float angle) {
  for (float a = angle; a < angle + 120; a += 2) {
    float rad = a * PI / 180.0;
    float progress = (a - angle) / 120.0;
    if (progress > 0.3) {
      tft.drawPixel(cx + (int)(radius * cos(rad)), cy + (int)(radius * sin(rad)), BLUE_ACCENT);
      float rad2 = (a + 180) * PI / 180.0;
      tft.drawPixel(cx + (int)(radius * cos(rad2)), cy + (int)(radius * sin(rad2)), SPLASH_RING_GREEN);
    }
  }
}

void drawSplashScreen() {
  drawSplashGlowBackground();
  drawSplashLogoCircle(160, 80, 42);
  drawSplashBrandText();
}

void animateSplash(const char* statusText, int durationMs) {
  unsigned long start = millis();
  float orbitAngle = 0, orbit2Angle = 180, spinAngle = 0;
  while (millis() - start < (unsigned long)durationMs) {
    for (int r = 44; r <= 56; r++) {
      for (float a = 0; a < 360; a += 3) {
        float rad = a * PI / 180.0;
        tft.drawPixel(160 + (int)(r * cos(rad)), 80 + (int)(r * sin(rad)), BG_COLOR);
      }
    }
    int spinY = 198;
    for (int r = 10; r <= 14; r++) {
      for (float a = 0; a < 360; a += 4) {
        float rad = a * PI / 180.0;
        tft.drawPixel(160 + (int)(r * cos(rad)), spinY + (int)(r * sin(rad)), BG_COLOR);
      }
    }
    drawSplashOrbitRing(160, 80, 48, orbitAngle, tft.color565(10, 15, 25), BLUE_ACCENT);
    drawSplashOrbitRing(160, 80, 54, orbit2Angle, tft.color565(8, 12, 20), SPLASH_PURPLE);
    drawSplashSpinner(160, spinY, 12, spinAngle);
    tft.fillRect(60, spinY + 16, 200, 18, BG_COLOR);
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString(statusText, 160, spinY + 24);
    orbitAngle += 4; orbit2Angle -= 3; spinAngle += 8;
    if (orbitAngle >= 360) orbitAngle -= 360;
    if (orbit2Angle < 0) orbit2Angle += 360;
    if (spinAngle >= 360) spinAngle -= 360;
    delay(40);
  }
}

void drawStatusMessage(const char* msg, uint16_t color = TEXT_DIM) {
  tft.fillRect(40, 210, 240, 22, BG_COLOR);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(color, BG_COLOR);
  tft.drawString(msg, 160, 220);
}

void parseReading(JsonObject& reading) {
  currentReading.hasLowPressure = !reading["lowPressure"].isNull();
  if (currentReading.hasLowPressure) currentReading.lowPressure = reading["lowPressure"].as<float>();
  currentReading.hasHighPressure = !reading["highPressure"].isNull();
  if (currentReading.hasHighPressure) currentReading.highPressure = reading["highPressure"].as<float>();
  currentReading.hasSuctionLineTemp = !reading["suctionLineTemp"].isNull();
  if (currentReading.hasSuctionLineTemp) currentReading.suctionLineTemp = reading["suctionLineTemp"].as<float>();
  currentReading.hasLiquidLineTemp = !reading["liquidLineTemp"].isNull();
  if (currentReading.hasLiquidLineTemp) currentReading.liquidLineTemp = reading["liquidLineTemp"].as<float>();
  currentReading.hasSuperheat = !reading["superheat"].isNull();
  if (currentReading.hasSuperheat) currentReading.superheat = reading["superheat"].as<float>();
  currentReading.hasSubcooling = !reading["subcooling"].isNull();
  if (currentReading.hasSubcooling) currentReading.subcooling = reading["subcooling"].as<float>();
  currentReading.hasReturnTemp = !reading["returnTemp"].isNull();
  if (currentReading.hasReturnTemp) currentReading.returnTemp = reading["returnTemp"].as<float>();
  currentReading.hasSupplyTemp = !reading["supplyTemp"].isNull();
  if (currentReading.hasSupplyTemp) currentReading.supplyTemp = reading["supplyTemp"].as<float>();
  currentReading.hasReturnRh = !reading["returnRh"].isNull();
  if (currentReading.hasReturnRh) currentReading.returnRh = reading["returnRh"].as<float>();
  currentReading.hasOutdoorAirTemp = !reading["outdoorAirTemp"].isNull();
  if (currentReading.hasOutdoorAirTemp) currentReading.outdoorAirTemp = reading["outdoorAirTemp"].as<float>();
  currentReading.hasDischargeLineTemp = !reading["dischargeLineTemp"].isNull();
  if (currentReading.hasDischargeLineTemp) currentReading.dischargeLineTemp = reading["dischargeLineTemp"].as<float>();
  currentReading.hasCondenserVoltage = !reading["condenserVoltage"].isNull();
  if (currentReading.hasCondenserVoltage) currentReading.condenserVoltage = reading["condenserVoltage"].as<float>();
  currentReading.hasCondenserAmperage = !reading["condenserAmperage"].isNull();
  if (currentReading.hasCondenserAmperage) currentReading.condenserAmperage = reading["condenserAmperage"].as<float>();
  currentReading.hasTotalESP = !reading["totalExternalStaticPressure"].isNull();
  if (currentReading.hasTotalESP) currentReading.totalExternalStaticPressure = reading["totalExternalStaticPressure"].as<float>();
}

bool fetchSession() {
  drawStatusMessage("Fetching session...");
  httpsClient.setInsecure();
  httpsClient.setTimeout(10);
  if (!httpsClient.connect(SERVER_HOST, 443)) {
    drawStatusMessage("HTTPS connect failed", RED_ACCENT);
    return false;
  }

  String path = String(API_PATH) + String(SHARE_TOKEN);
  httpsClient.print(String("GET ") + path + " HTTP/1.1\r\n" +
                     "Host: " + SERVER_HOST + "\r\n" +
                     "Connection: close\r\n\r\n");

  while (httpsClient.connected()) {
    String line = httpsClient.readStringUntil('\n');
    if (line == "\r") break;
  }

  String body = "";
  while (httpsClient.available()) {
    body += (char)httpsClient.read();
  }
  httpsClient.stop();

  if (body.length() < 10) {
    drawStatusMessage("Empty response", RED_ACCENT);
    return false;
  }

  if (body.length() > 0) {
    int firstNewline = body.indexOf("\r\n");
    if (firstNewline > 0 && firstNewline < 10) {
      String possibleHex = body.substring(0, firstNewline);
      bool isHex = true;
      for (int i = 0; i < (int)possibleHex.length(); i++) {
        char c = possibleHex.charAt(i);
        if (!isxdigit(c)) { isHex = false; break; }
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
    Serial.printf("[HTTP] JSON parse error: %s\n", err.c_str());
    drawStatusMessage("JSON parse error", RED_ACCENT);
    return false;
  }

  JsonObject sess = doc["session"];
  session.sessionId = sess["id"].as<String>();
  session.name = sess["name"].as<String>();
  session.systemType = sess["systemType"].as<String>();
  session.refrigerantType = sess["refrigerantType"].as<String>();
  session.hasTonnage = !sess["nominalTonnage"].isNull();
  if (session.hasTonnage) session.tonnage = sess["nominalTonnage"].as<float>();

  sysStatus.overallStatus = doc["overallStatus"].as<String>();
  sysStatus.failCount = doc["failCount"] | 0;
  sysStatus.warnCount = doc["warnCount"] | 0;
  sysStatus.filterNeeded = doc["filterNeeded"] | false;
  sysStatus.filterOrdered = doc["filterAlreadyOrdered"] | false;

  JsonArray readings = doc["readings"];
  if (readings.size() > 0) {
    JsonObject lastReading = readings[readings.size() - 1];
    parseReading(lastReading);
  }

  Serial.printf("[HTTP] Session loaded: %s (status: %s, filter: %s)\n",
    session.name.c_str(), sysStatus.overallStatus.c_str(),
    sysStatus.filterNeeded ? "NEEDED" : "ok");

  sessionLoaded = true;
  return true;
}

void submitFilterOrder() {
  Serial.println("[HTTP] Submitting filter order...");

  httpsClient.setInsecure();
  httpsClient.setTimeout(10);
  if (!httpsClient.connect(SERVER_HOST, 443)) {
    Serial.println("[HTTP] Filter order connect failed");
    return;
  }

  String path = String(API_PATH) + String(SHARE_TOKEN) + "/filter-order";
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
  while (httpsClient.available()) {
    body += (char)httpsClient.read();
  }
  httpsClient.stop();

  Serial.printf("[HTTP] Filter order response: %s\n", body.substring(0, 200).c_str());
  filterOrderSent = true;
  sysStatus.filterOrdered = true;
}

void onWsMessage(WebsocketsMessage msg) {
  DynamicJsonDocument doc(8192);
  DeserializationError err = deserializeJson(doc, msg.data());
  if (err) return;

  const char* type = doc["type"];
  if (!type) return;

  if (strcmp(type, "subscribed") == 0) {
    Serial.println("[WS] Subscribed successfully");
    wsConnected = true;
    drawCurrentPage();
  }
  else if (strcmp(type, "reading_update") == 0) {
    JsonObject reading = doc["reading"];
    parseReading(reading);
    drawCurrentPage();
  }
  else if (strcmp(type, "session_update") == 0) {
    JsonObject sess = doc["session"];
    session.name = sess["name"].as<String>();
    session.systemType = sess["systemType"].as<String>();
    session.refrigerantType = sess["refrigerantType"].as<String>();
    drawHeader();
  }
  else if (strcmp(type, "testo_live_update") == 0) {
    JsonObject data = doc["data"];
    if (!data.isNull()) {
      if (data.containsKey("lowPressure") && !data["lowPressure"].isNull()) {
        currentReading.lowPressure = data["lowPressure"].as<float>();
        currentReading.hasLowPressure = true;
      }
      if (data.containsKey("highPressure") && !data["highPressure"].isNull()) {
        currentReading.highPressure = data["highPressure"].as<float>();
        currentReading.hasHighPressure = true;
      }
      if (data.containsKey("suctionLineTemp") && !data["suctionLineTemp"].isNull()) {
        currentReading.suctionLineTemp = data["suctionLineTemp"].as<float>();
        currentReading.hasSuctionLineTemp = true;
      }
      if (data.containsKey("liquidLineTemp") && !data["liquidLineTemp"].isNull()) {
        currentReading.liquidLineTemp = data["liquidLineTemp"].as<float>();
        currentReading.hasLiquidLineTemp = true;
      }
      if (data.containsKey("superheat") && !data["superheat"].isNull()) {
        currentReading.superheat = data["superheat"].as<float>();
        currentReading.hasSuperheat = true;
      }
      if (data.containsKey("subcooling") && !data["subcooling"].isNull()) {
        currentReading.subcooling = data["subcooling"].as<float>();
        currentReading.hasSubcooling = true;
      }
      drawCurrentPage();
    }
  }
  else if (strcmp(type, "filter_order") == 0) {
    sysStatus.filterOrdered = true;
    if (currentPage == 2) drawFilterPage();
  }
  else if (strcmp(type, "error") == 0) {
    Serial.printf("[WS] Error: %s\n", doc["message"].as<const char*>());
    wsConnected = false;
    drawHeader();
  }
}

void onWsEvent(WebsocketsEvent event, String data) {
  if (event == WebsocketsEvent::ConnectionOpened) {
    Serial.println("[WS] Connected");
    DynamicJsonDocument sub(256);
    sub["type"] = "subscribe";
    sub["sessionId"] = session.sessionId;
    sub["role"] = "viewer";
    String payload;
    serializeJson(sub, payload);
    wsClient.send(payload);
  }
  else if (event == WebsocketsEvent::ConnectionClosed) {
    Serial.println("[WS] Disconnected");
    wsConnected = false;
    drawHeader();
  }
}

bool connectWebSocket() {
  wsClient.onMessage(onWsMessage);
  wsClient.onEvent(onWsEvent);
  wsClient.setInsecure();
  return wsClient.connect(WS_URL);
}

void checkTouch() {
  if (digitalRead(TOUCH_IRQ) == LOW) {
    if (showingFilterPrompt && currentPage == 2) {
      showingFilterPrompt = false;
      drawStatusMessage("Ordering filter...", BLUE_ACCENT);
      submitFilterOrder();
      drawFilterPage();
      delay(600);
      return;
    }

    currentPage = (currentPage + 1) % TOTAL_PAGES;
    lastPageSwitch = millis();
    drawCurrentPage();
    delay(400);
  }
}

void setup() {
  Serial.begin(115200);
  Serial.println("\n[AI IAQ] Customer Status Display Starting...");

  tft.init();
  tft.setRotation(1);
  tft.fillScreen(BG_COLOR);

  pinMode(21, OUTPUT);
  digitalWrite(21, HIGH);
  pinMode(TOUCH_IRQ, INPUT);

  drawSplashScreen();
  animateSplash("Starting up...", 1500);

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  unsigned long wifiStart = millis();
  float wAngle = 0, w2Angle = 180, wSpin = 0;
  while (WiFi.status() != WL_CONNECTED && millis() - wifiStart < 15000) {
    for (int r = 44; r <= 56; r++) {
      for (float a = 0; a < 360; a += 3) {
        float rad = a * PI / 180.0;
        tft.drawPixel(160 + (int)(r * cos(rad)), 80 + (int)(r * sin(rad)), BG_COLOR);
      }
    }
    int spinY = 198;
    for (int r = 10; r <= 14; r++) {
      for (float a = 0; a < 360; a += 4) {
        float rad = a * PI / 180.0;
        tft.drawPixel(160 + (int)(r * cos(rad)), spinY + (int)(r * sin(rad)), BG_COLOR);
      }
    }
    drawSplashOrbitRing(160, 80, 48, wAngle, tft.color565(10, 15, 25), BLUE_ACCENT);
    drawSplashOrbitRing(160, 80, 54, w2Angle, tft.color565(8, 12, 20), SPLASH_PURPLE);
    drawSplashSpinner(160, spinY, 12, wSpin);
    tft.fillRect(60, spinY + 16, 200, 18, BG_COLOR);
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("Connecting WiFi...", 160, spinY + 24);
    wAngle += 4; w2Angle -= 3; wSpin += 8;
    if (wAngle >= 360) wAngle -= 360;
    if (w2Angle < 0) w2Angle += 360;
    if (wSpin >= 360) wSpin -= 360;
    delay(40);
    Serial.print(".");
  }

  if (WiFi.status() != WL_CONNECTED) {
    drawStatusMessage("WiFi Failed!", RED_ACCENT);
    Serial.println("\n[WiFi] Connection failed");
    return;
  }

  Serial.printf("\n[WiFi] Connected: %s\n", WiFi.localIP().toString().c_str());
  animateSplash("WiFi connected", 800);

  animateSplash("Loading session...", 500);
  if (!fetchSession()) {
    drawStatusMessage("Session load failed", RED_ACCENT);
    delay(3000);
    return;
  }
  animateSplash("Session loaded", 600);

  animateSplash("Connecting live feed...", 500);
  if (!connectWebSocket()) {
    drawStatusMessage("WebSocket failed", RED_ACCENT);
    delay(2000);
  } else {
    animateSplash("Connected!", 800);
  }

  drawCurrentPage();
  lastPageSwitch = millis();
}

void loop() {
  if (wsClient.available()) {
    wsClient.poll();
  }

  if (!wsConnected && sessionLoaded && millis() - lastReconnect > 10000) {
    lastReconnect = millis();
    Serial.println("[WS] Reconnecting...");
    connectWebSocket();
  }

  if (millis() - lastPageSwitch > PAGE_SWITCH_INTERVAL) {
    lastPageSwitch = millis();
    currentPage = (currentPage + 1) % TOTAL_PAGES;
    drawCurrentPage();
  }

  checkTouch();

  if (WiFi.status() != WL_CONNECTED) {
    drawStatusMessage("WiFi lost...", AMBER_WARN);
    WiFi.reconnect();
    delay(5000);
  }

  delay(50);
}
