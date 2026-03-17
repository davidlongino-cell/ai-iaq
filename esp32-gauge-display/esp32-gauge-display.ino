/*
 * AI IAQ - ESP32 CYD Live Gauge Display
 * 
 * Connects to hvacpro.replit.app via WebSocket and displays
 * live HVAC readings (pressures, temps, superheat, subcooling)
 * on a 2.8" ILI9341 TFT (ESP32 Cheap Yellow Display / CYD).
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

// ============================================================
//  CONFIGURATION - Edit these values
// ============================================================
const char* WIFI_SSID     = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* SHARE_TOKEN   = "YOUR_SHARE_TOKEN";

const char* SERVER_HOST   = "hvacpro.replit.app";
const char* API_PATH      = "/api/shared/";
const char* WS_URL        = "wss://hvacpro.replit.app/ws";

// ============================================================
//  Display & Colors
// ============================================================
TFT_eSPI tft = TFT_eSPI();

#define BG_COLOR      0x0861   // Dark navy (#0d1b2a)
#define CARD_BG       0x1082   // Slightly lighter navy
#define CARD_BORDER   0x2104   // Subtle border
#define TEXT_WHITE    0xFFFF
#define TEXT_DIM      0x7BEF   // Gray
#define TEXT_LABEL    0x6B6D   // Dimmer gray
#define BLUE_ACCENT   0x3B9F   // Blue (#3b82f6)
#define RED_ACCENT    0xF800   // Red
#define GREEN_OK      0x07E0   // Green
#define AMBER_WARN    0xFD20   // Amber/Orange
#define CYAN_ACCENT   0x07FF   // Cyan

// ============================================================
//  Data Model
// ============================================================
struct HvacReading {
  float lowPressure;
  float highPressure;
  float suctionLineTemp;
  float liquidLineTemp;
  float superheat;
  float subcooling;
  float returnTemp;
  float supplyTemp;
  float returnRh;
  float outdoorAirTemp;
  float dischargeLineTemp;
  float condenserVoltage;
  float condenserAmperage;
  bool hasLowPressure;
  bool hasHighPressure;
  bool hasSuctionLineTemp;
  bool hasLiquidLineTemp;
  bool hasSuperheat;
  bool hasSubcooling;
  bool hasReturnTemp;
  bool hasSupplyTemp;
  bool hasReturnRh;
  bool hasOutdoorAirTemp;
  bool hasDischargeLineTemp;
  bool hasCondenserVoltage;
  bool hasCondenserAmperage;
};

struct SessionInfo {
  String name;
  String systemType;
  String refrigerantType;
  String sessionId;
  float tonnage;
  bool hasTonnage;
};

HvacReading currentReading;
SessionInfo session;

using namespace websockets;
WebsocketsClient wsClient;
WiFiClientSecure httpsClient;

bool wsConnected = false;
bool sessionLoaded = false;
unsigned long lastReconnect = 0;
unsigned long lastScreenRefresh = 0;
int currentPage = 0;    // 0 = gauges, 1 = temps, 2 = electrical
const int TOTAL_PAGES = 3;
unsigned long lastPageSwitch = 0;
const unsigned long PAGE_SWITCH_INTERVAL = 8000; // auto-rotate every 8s

// ============================================================
//  Gauge Drawing
// ============================================================
void drawArcGauge(int cx, int cy, int radius, float value, float minVal, float maxVal,
                  const char* label, const char* unit, uint16_t color, bool hasValue) {
  float startAngle = 135.0;
  float endAngle = 405.0;
  float totalAngle = endAngle - startAngle;

  // Background arc
  for (float a = startAngle; a <= endAngle; a += 2.0) {
    float rad = a * PI / 180.0;
    int x = cx + (int)(radius * cos(rad));
    int y = cy + (int)(radius * sin(rad));
    tft.drawPixel(x, y, CARD_BORDER);
  }

  if (hasValue) {
    float clamped = constrain(value, minVal, maxVal);
    float valueAngle = startAngle + ((clamped - minVal) / (maxVal - minVal)) * totalAngle;

    // Value arc
    for (float a = startAngle; a <= valueAngle; a += 1.5) {
      float rad = a * PI / 180.0;
      for (int r = radius - 2; r <= radius + 2; r++) {
        int x = cx + (int)(r * cos(rad));
        int y = cy + (int)(r * sin(rad));
        tft.drawPixel(x, y, color);
      }
    }

    // Needle
    float needleRad = valueAngle * PI / 180.0;
    int nx = cx + (int)((radius - 8) * cos(needleRad));
    int ny = cy + (int)((radius - 8) * sin(needleRad));
    tft.drawLine(cx, cy, nx, ny, color);
    tft.fillCircle(cx, cy, 3, color);

    // Value text
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, CARD_BG);
    tft.setTextSize(1);
    tft.setFreeFont(&FreeSansBold12pt7b);
    char buf[16];
    if (abs(value) >= 100) {
      dtostrf(value, 0, 0, buf);
    } else {
      dtostrf(value, 0, 1, buf);
    }
    tft.drawString(buf, cx, cy + radius + 18);
  } else {
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, CARD_BG);
    tft.setTextSize(1);
    tft.setFreeFont(&FreeSansBold12pt7b);
    tft.drawString("--", cx, cy + radius + 18);
  }

  // Unit
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.drawString(unit, cx, cy + radius + 36);

  // Label
  tft.setTextColor(TEXT_DIM, CARD_BG);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.drawString(label, cx, cy - radius - 12);

  // Center dot
  tft.fillCircle(cx, cy, 2, BG_COLOR);
}

// ============================================================
//  Status Color Helper
// ============================================================
uint16_t getStatusColor(float value, float warnLow, float warnHigh, float failLow, float failHigh) {
  if (value < failLow || value > failHigh) return RED_ACCENT;
  if (value < warnLow || value > warnHigh) return AMBER_WARN;
  return GREEN_OK;
}

// ============================================================
//  Data Row Drawing
// ============================================================
void drawDataRow(int x, int y, int w, const char* label, float value, const char* unit,
                 bool hasValue, uint16_t valueColor = TEXT_WHITE) {
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString(label, x + 6, y + 10);

  tft.setTextDatum(MR_DATUM);
  if (hasValue) {
    tft.setTextColor(valueColor, CARD_BG);
    char buf[24];
    if (abs(value) >= 100) {
      snprintf(buf, sizeof(buf), "%.0f %s", value, unit);
    } else {
      snprintf(buf, sizeof(buf), "%.1f %s", value, unit);
    }
    tft.drawString(buf, x + w - 6, y + 10);
  } else {
    tft.setTextColor(TEXT_DIM, CARD_BG);
    tft.drawString("--", x + w - 6, y + 10);
  }

  // Separator line
  tft.drawFastHLine(x + 4, y + 22, w - 8, CARD_BORDER);
}

// ============================================================
//  Screen Pages
// ============================================================
void drawHeader() {
  tft.fillRect(0, 0, 320, 32, BG_COLOR);

  // Status dot
  tft.fillCircle(8, 16, 4, wsConnected ? GREEN_OK : RED_ACCENT);

  // Session name
  tft.setFreeFont(&FreeSansBold9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  String dispName = session.name.length() > 0 ? session.name : "AI IAQ";
  if (dispName.length() > 18) dispName = dispName.substring(0, 18) + "..";
  tft.drawString(dispName, 18, 16);

  // System type / refrigerant badge
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MR_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  String badge = session.refrigerantType.length() > 0 ? session.refrigerantType : "";
  tft.drawString(badge, 314, 16);

  // Separator
  tft.drawFastHLine(0, 32, 320, CARD_BORDER);
}

void drawPageIndicator() {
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

void drawGaugePage() {
  tft.fillRect(0, 33, 320, 194, CARD_BG);
  drawHeader();

  // Page title
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(BLUE_ACCENT, CARD_BG);
  tft.drawString("PRESSURES & PERFORMANCE", 160, 46);

  // Left gauge - Low side
  drawArcGauge(85, 115, 40,
    currentReading.lowPressure, 0, 300,
    "Low Side", "PSIG", BLUE_ACCENT,
    currentReading.hasLowPressure);

  // Right gauge - High side
  drawArcGauge(235, 115, 40,
    currentReading.highPressure, 0, 600,
    "High Side", "PSIG", RED_ACCENT,
    currentReading.hasHighPressure);

  // Bottom row - Superheat & Subcooling
  int rowY = 185;
  int boxW = 148;

  // Superheat box
  tft.drawRoundRect(6, rowY, boxW, 38, 4, CARD_BORDER);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString("SH:", 14, rowY + 19);
  tft.setTextDatum(MR_DATUM);
  if (currentReading.hasSuperheat) {
    uint16_t shColor = getStatusColor(currentReading.superheat, 5, 15, 3, 25);
    tft.setTextColor(shColor, CARD_BG);
    char buf[12];
    dtostrf(currentReading.superheat, 0, 1, buf);
    strcat(buf, " F");
    tft.drawString(buf, boxW - 2, rowY + 19);
  } else {
    tft.setTextColor(TEXT_DIM, CARD_BG);
    tft.drawString("--", boxW - 2, rowY + 19);
  }

  // Subcooling box
  tft.drawRoundRect(166, rowY, boxW, 38, 4, CARD_BORDER);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString("SC:", 174, rowY + 19);
  tft.setTextDatum(MR_DATUM);
  if (currentReading.hasSubcooling) {
    uint16_t scColor = getStatusColor(currentReading.subcooling, 5, 14, 2, 20);
    tft.setTextColor(scColor, CARD_BG);
    char buf[12];
    dtostrf(currentReading.subcooling, 0, 1, buf);
    strcat(buf, " F");
    tft.drawString(buf, 314 - 2, rowY + 19);
  } else {
    tft.setTextColor(TEXT_DIM, CARD_BG);
    tft.drawString("--", 314 - 2, rowY + 19);
  }

  drawPageIndicator();
}

void drawTempsPage() {
  tft.fillRect(0, 33, 320, 194, CARD_BG);
  drawHeader();

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(BLUE_ACCENT, CARD_BG);
  tft.drawString("TEMPERATURES", 160, 46);

  int startY = 56;
  int rowH = 26;

  float tempSplit = 0;
  bool hasTempSplit = currentReading.hasReturnTemp && currentReading.hasSupplyTemp;
  if (hasTempSplit) tempSplit = currentReading.returnTemp - currentReading.supplyTemp;

  drawDataRow(4, startY, 312, "Return Air",
    currentReading.returnTemp, "F", currentReading.hasReturnTemp);

  drawDataRow(4, startY + rowH, 312, "Supply Air",
    currentReading.supplyTemp, "F", currentReading.hasSupplyTemp);

  uint16_t splitColor = GREEN_OK;
  if (hasTempSplit) splitColor = getStatusColor(tempSplit, 14, 22, 10, 30);
  drawDataRow(4, startY + rowH * 2, 312, "Temp Split",
    tempSplit, "F", hasTempSplit, splitColor);

  drawDataRow(4, startY + rowH * 3, 312, "Suction Line",
    currentReading.suctionLineTemp, "F", currentReading.hasSuctionLineTemp);

  drawDataRow(4, startY + rowH * 4, 312, "Liquid Line",
    currentReading.liquidLineTemp, "F", currentReading.hasLiquidLineTemp);

  drawDataRow(4, startY + rowH * 5, 312, "Discharge",
    currentReading.dischargeLineTemp, "F", currentReading.hasDischargeLineTemp);

  if (currentReading.hasReturnRh) {
    drawDataRow(4, startY + rowH * 6, 312, "Humidity",
      currentReading.returnRh, "%", currentReading.hasReturnRh);
  } else {
    drawDataRow(4, startY + rowH * 6, 312, "Outdoor Temp",
      currentReading.outdoorAirTemp, "F", currentReading.hasOutdoorAirTemp);
  }

  drawPageIndicator();
}

void drawElectricalPage() {
  tft.fillRect(0, 33, 320, 194, CARD_BG);
  drawHeader();

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(BLUE_ACCENT, CARD_BG);
  tft.drawString("ELECTRICAL & SYSTEM", 160, 46);

  int startY = 56;
  int rowH = 26;

  drawDataRow(4, startY, 312, "Cond. Voltage",
    currentReading.condenserVoltage, "V", currentReading.hasCondenserVoltage);

  drawDataRow(4, startY + rowH, 312, "Cond. Amps",
    currentReading.condenserAmperage, "A", currentReading.hasCondenserAmperage);

  drawDataRow(4, startY + rowH * 2, 312, "Superheat",
    currentReading.superheat, "F", currentReading.hasSuperheat,
    currentReading.hasSuperheat ? getStatusColor(currentReading.superheat, 5, 15, 3, 25) : TEXT_DIM);

  drawDataRow(4, startY + rowH * 3, 312, "Subcooling",
    currentReading.subcooling, "F", currentReading.hasSubcooling,
    currentReading.hasSubcooling ? getStatusColor(currentReading.subcooling, 5, 14, 2, 20) : TEXT_DIM);

  float tempSplit = 0;
  bool hasTempSplit = currentReading.hasReturnTemp && currentReading.hasSupplyTemp;
  if (hasTempSplit) tempSplit = currentReading.returnTemp - currentReading.supplyTemp;
  drawDataRow(4, startY + rowH * 4, 312, "Temp Split",
    tempSplit, "F", hasTempSplit);

  // System info section
  tft.drawFastHLine(4, startY + rowH * 5 + 8, 312, CARD_BORDER);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString("System:", 10, startY + rowH * 5 + 22);
  tft.setTextColor(TEXT_WHITE, CARD_BG);
  tft.setTextDatum(MR_DATUM);
  String sysInfo = session.systemType.length() > 20 ? session.systemType.substring(0, 20) : session.systemType;
  tft.drawString(sysInfo, 310, startY + rowH * 5 + 22);

  if (session.hasTonnage) {
    tft.setTextDatum(ML_DATUM);
    tft.setTextColor(TEXT_LABEL, CARD_BG);
    tft.drawString("Tonnage:", 10, startY + rowH * 6 + 8);
    tft.setTextColor(TEXT_WHITE, CARD_BG);
    tft.setTextDatum(MR_DATUM);
    char tonBuf[8];
    dtostrf(session.tonnage, 0, 1, tonBuf);
    tft.drawString(tonBuf, 310, startY + rowH * 6 + 8);
  }

  drawPageIndicator();
}

void drawCurrentPage() {
  switch (currentPage) {
    case 0: drawGaugePage(); break;
    case 1: drawTempsPage(); break;
    case 2: drawElectricalPage(); break;
  }
}

// ============================================================
//  Splash Screen - Animated boot sequence
// ============================================================

#define SPLASH_GLOW_BLUE   0x2B5F   // Soft blue glow
#define SPLASH_GLOW_CYAN   0x1E9F   // Soft cyan/green glow
#define SPLASH_PURPLE      0xA01F   // Purple accent (#a78bfa)
#define SPLASH_RING_BLUE   0x5ADF   // Ring gradient blue
#define SPLASH_RING_GREEN  0x3E6C   // Ring gradient green

void drawSplashGlowBackground() {
  tft.fillScreen(BG_COLOR);

  // Radial glow behind logo area
  int cx = 160, cy = 80;
  for (int r = 80; r > 0; r -= 2) {
    uint8_t alpha = map(r, 0, 80, 20, 0);
    uint16_t c = tft.color565(alpha / 2, alpha / 2, alpha);
    tft.drawCircle(cx, cy, r, c);
  }
}

void drawSplashOrbitRing(int cx, int cy, int radius, float angle, uint16_t ringColor, uint16_t dotColor) {
  // Dashed orbit ring
  for (float a = 0; a < 360; a += 6) {
    float rad = a * PI / 180.0;
    int x = cx + (int)(radius * cos(rad));
    int y = cy + (int)(radius * sin(rad));
    if ((int)a % 12 < 6) {
      tft.drawPixel(x, y, ringColor);
    }
  }

  // Orbiting dot
  float rad = angle * PI / 180.0;
  int dx = cx + (int)(radius * cos(rad));
  int dy = cy + (int)(radius * sin(rad));
  tft.fillCircle(dx, dy, 3, dotColor);

  // Dot glow
  tft.drawCircle(dx, dy, 5, tft.color565(
    (dotColor >> 11) * 4,
    ((dotColor >> 5) & 0x3F) * 2,
    (dotColor & 0x1F) * 4
  ));
}

void drawSplashLogoCircle(int cx, int cy, int radius) {
  // Outer gradient ring
  for (int r = radius; r > radius - 3; r--) {
    tft.drawCircle(cx, cy, r, SPLASH_RING_BLUE);
  }

  // Inner dark circle
  tft.fillCircle(cx, cy, radius - 4, BG_COLOR);

  // Shine highlight on top
  for (int r = radius - 6; r > radius - 14; r--) {
    float startA = -60, endA = -120;
    for (float a = startA; a > endA; a -= 2) {
      float rad = a * PI / 180.0;
      int x = cx + (int)(r * cos(rad));
      int y = cy + (int)(r * sin(rad));
      tft.drawPixel(x, y, tft.color565(8, 10, 14));
    }
  }

  // "AI IAQ" text inside the circle (replaces the logo image)
  tft.setTextDatum(MC_DATUM);
  tft.setFreeFont(&FreeSansBold12pt7b);
  tft.setTextColor(BLUE_ACCENT, BG_COLOR);
  tft.drawString("AI", cx - 16, cy - 4);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("IAQ", cx + 18, cy - 4);

  // Small wave accent line under text
  for (int i = -20; i <= 20; i++) {
    float wave = sin(i * 0.15) * 3;
    uint16_t wc = (i < 0) ? BLUE_ACCENT : CYAN_ACCENT;
    tft.drawPixel(cx + i, cy + 14 + (int)wave, wc);
    tft.drawPixel(cx + i, cy + 15 + (int)wave, wc);
  }
}

void drawSplashBrandText() {
  int brandY = 148;

  // "Welcome to" tagline
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.drawString("Welcome to", 160, brandY - 20);

  // "AI IAQ" large brand text
  tft.setFreeFont(&FreeSansBold18pt7b);
  tft.setTextColor(SPLASH_PURPLE, BG_COLOR);
  tft.drawString("AI", 128, brandY + 8);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("IAQ", 192, brandY + 8);

  // Subtitle
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextColor(TEXT_LABEL, BG_COLOR);
  tft.drawString("HVAC Diagnostic Display", 160, brandY + 34);

  // Company name at bottom
  tft.setTextColor(tft.color565(30, 40, 50), BG_COLOR);
  tft.drawString("Absolute Best Air", 160, 226);
}

void drawSplashSpinner(int cx, int cy, int radius, float angle) {
  // Spinner arc (partial circle)
  for (float a = angle; a < angle + 120; a += 2) {
    float rad = a * PI / 180.0;
    int x = cx + (int)(radius * cos(rad));
    int y = cy + (int)(radius * sin(rad));
    float progress = (a - angle) / 120.0;
    if (progress > 0.3) {
      tft.drawPixel(x, y, BLUE_ACCENT);
    }

    // Second spinner layer
    float rad2 = (a + 180) * PI / 180.0;
    int x2 = cx + (int)(radius * cos(rad2));
    int y2 = cy + (int)(radius * sin(rad2));
    if (progress > 0.3) {
      tft.drawPixel(x2, y2, SPLASH_RING_GREEN);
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
  float orbitAngle = 0;
  float orbit2Angle = 180;
  float spinAngle = 0;

  while (millis() - start < (unsigned long)durationMs) {
    // Clear orbit area
    for (int r = 44; r <= 56; r++) {
      for (float a = 0; a < 360; a += 3) {
        float rad = a * PI / 180.0;
        tft.drawPixel(160 + (int)(r * cos(rad)), 80 + (int)(r * sin(rad)), BG_COLOR);
      }
    }

    // Clear spinner area
    int spinY = 198;
    for (int r = 10; r <= 14; r++) {
      for (float a = 0; a < 360; a += 4) {
        float rad = a * PI / 180.0;
        tft.drawPixel(160 + (int)(r * cos(rad)), spinY + (int)(r * sin(rad)), BG_COLOR);
      }
    }

    // Draw orbiting dots
    drawSplashOrbitRing(160, 80, 48, orbitAngle, tft.color565(10, 15, 25), BLUE_ACCENT);
    drawSplashOrbitRing(160, 80, 54, orbit2Angle, tft.color565(8, 12, 20), SPLASH_PURPLE);

    // Draw spinner
    drawSplashSpinner(160, spinY, 12, spinAngle);

    // Status text
    tft.fillRect(60, spinY + 16, 200, 18, BG_COLOR);
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString(statusText, 160, spinY + 24);

    orbitAngle += 4;
    orbit2Angle -= 3;
    spinAngle += 8;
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

// ============================================================
//  JSON Parsing
// ============================================================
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
}

// ============================================================
//  HTTP - Fetch session via share token
// ============================================================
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

  // Skip HTTP headers
  while (httpsClient.connected()) {
    String line = httpsClient.readStringUntil('\n');
    if (line == "\r") break;
  }

  // Read body
  String body = "";
  while (httpsClient.available()) {
    body += (char)httpsClient.read();
  }
  httpsClient.stop();

  if (body.length() < 10) {
    drawStatusMessage("Empty response", RED_ACCENT);
    return false;
  }

  // Handle chunked transfer encoding
  // If body starts with a hex chunk size, strip it
  if (body.length() > 0) {
    int firstNewline = body.indexOf("\r\n");
    if (firstNewline > 0 && firstNewline < 10) {
      // Check if first line is a hex chunk size
      String possibleHex = body.substring(0, firstNewline);
      bool isHex = true;
      for (int i = 0; i < possibleHex.length(); i++) {
        char c = possibleHex.charAt(i);
        if (!isxdigit(c)) { isHex = false; break; }
      }
      if (isHex) {
        body = body.substring(firstNewline + 2);
        // Remove trailing chunk markers
        int endChunk = body.lastIndexOf("\r\n0\r\n");
        if (endChunk > 0) body = body.substring(0, endChunk);
      }
    }
  }

  // Find the start of JSON
  int jsonStart = body.indexOf('{');
  if (jsonStart > 0) body = body.substring(jsonStart);

  DynamicJsonDocument doc(16384);
  DeserializationError err = deserializeJson(doc, body);
  if (err) {
    Serial.printf("[HTTP] JSON parse error: %s\n", err.c_str());
    Serial.printf("[HTTP] Body (first 200): %s\n", body.substring(0, 200).c_str());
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

  // Parse initial readings (use the latest)
  JsonArray readings = doc["readings"];
  if (readings.size() > 0) {
    JsonObject lastReading = readings[readings.size() - 1];
    parseReading(lastReading);
  }

  Serial.printf("[HTTP] Session loaded: %s (%s, %s)\n",
    session.name.c_str(), session.systemType.c_str(), session.refrigerantType.c_str());

  sessionLoaded = true;
  return true;
}

// ============================================================
//  WebSocket
// ============================================================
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
    Serial.println("[WS] Reading update received");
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
      // Merge testo live data into current reading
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
      Serial.println("[WS] Testo live update merged");
    }
  }
  else if (strcmp(type, "error") == 0) {
    Serial.printf("[WS] Error: %s\n", doc["message"].as<const char*>());
    drawStatusMessage("WS Error", RED_ACCENT);
    wsConnected = false;
  }
}

void onWsEvent(WebsocketsEvent event, String data) {
  if (event == WebsocketsEvent::ConnectionOpened) {
    Serial.println("[WS] Connected");
    // Subscribe to session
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
  drawStatusMessage("Connecting WebSocket...");
  wsClient.onMessage(onWsMessage);
  wsClient.onEvent(onWsEvent);
  wsClient.setInsecure();
  return wsClient.connect(WS_URL);
}

// ============================================================
//  Touch Input (CYD has XPT2046 touch)
// ============================================================
// If you have touch enabled, tapping the screen switches pages.
// For CYD, touch is on SPI with CS=33, IRQ=36.
// If using TFT_eSPI touch, uncomment and configure in User_Setup.h:
//   #define TOUCH_CS 33
//   (then use tft.getTouch(&x, &y) below)

void checkTouch() {
  uint16_t tx, ty;
  if (tft.getTouch(&tx, &ty)) {
    currentPage = (currentPage + 1) % TOTAL_PAGES;
    lastPageSwitch = millis();
    drawCurrentPage();
    delay(300); // debounce
  }
}

// ============================================================
//  Setup & Loop
// ============================================================
void setup() {
  Serial.begin(115200);
  Serial.println("\n[AI IAQ] ESP32 Gauge Display Starting...");

  // Init display
  tft.init();
  tft.setRotation(1);  // Landscape
  tft.fillScreen(BG_COLOR);

  // Backlight (CYD uses GPIO 21)
  pinMode(21, OUTPUT);
  digitalWrite(21, HIGH);

  // Animated splash screen
  drawSplashScreen();
  animateSplash("Starting up...", 1500);

  // Connect WiFi with animated splash
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  unsigned long wifiStart = millis();
  float wAngle = 0, w2Angle = 180, wSpin = 0;
  while (WiFi.status() != WL_CONNECTED && millis() - wifiStart < 15000) {
    // Keep animating during WiFi connect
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

  // Fetch session data via HTTPS
  animateSplash("Loading session...", 500);
  if (!fetchSession()) {
    drawStatusMessage("Session load failed", RED_ACCENT);
    delay(3000);
    return;
  }
  animateSplash("Session loaded", 600);

  // Connect WebSocket for live updates
  animateSplash("Connecting live feed...", 500);
  if (!connectWebSocket()) {
    drawStatusMessage("WebSocket failed", RED_ACCENT);
    delay(2000);
  } else {
    animateSplash("Connected!", 800);
  }

  // Transition to gauge display
  drawCurrentPage();
  lastPageSwitch = millis();
}

void loop() {
  // Keep WebSocket alive
  if (wsClient.available()) {
    wsClient.poll();
  }

  // Auto-reconnect WebSocket
  if (!wsConnected && sessionLoaded && millis() - lastReconnect > 10000) {
    lastReconnect = millis();
    Serial.println("[WS] Reconnecting...");
    connectWebSocket();
  }

  // Auto-rotate pages
  if (millis() - lastPageSwitch > PAGE_SWITCH_INTERVAL) {
    lastPageSwitch = millis();
    currentPage = (currentPage + 1) % TOTAL_PAGES;
    drawCurrentPage();
  }

  // Check touch input to manually switch pages
  checkTouch();

  // Reconnect WiFi if needed
  if (WiFi.status() != WL_CONNECTED) {
    drawStatusMessage("WiFi lost...", AMBER_WARN);
    WiFi.reconnect();
    delay(5000);
  }

  delay(50);
}
