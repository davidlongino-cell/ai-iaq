/*
 * AI IAQ - ESP32 CYD Customer Home Monitor
 * 
 * Customer-facing live HVAC status display organized by monitor/system.
 * Each Shelly/Arduino monitor gets its own screen section.
 * Pulls live sensor data via share token from hvacpro.replit.app.
 * Filter ordering per system when AI flags a filter change needed.
 *
 * Hardware: ESP32-2432S028 (CYD) or any ESP32 + ILI9341 TFT
 * 
 * Libraries required:
 *   - TFT_eSPI by Bodmer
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
#include <TFT_eSPI.h>

const char* WIFI_SSID     = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* SHARE_TOKEN   = "YOUR_SHARE_TOKEN";

const char* SERVER_HOST   = "hvacpro.replit.app";
const char* WS_URL        = "wss://hvacpro.replit.app/ws";

// Set to true to simulate filter alert for demo/testing
bool DEMO_FILTER_ALERT    = true;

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
#define MAX_DEVICES 6

struct DeviceData {
  String name;
  String deviceType;
  bool online;
  float supplyTemp;
  float returnTemp;
  float suctionLineTemp;
  float liquidLineTemp;
  float humidity;
  float outdoorTemp;
  float voltage;
  float power;
  float tempSplit;
  bool hasSupply;
  bool hasReturn;
  bool hasSuction;
  bool hasLiquid;
  bool hasHumidity;
  bool hasOutdoor;
  bool hasVoltage;
  bool hasPower;
  bool hasTempSplit;
};

struct MonitorState {
  String customerName;
  String sessionId;
  String overallStatus;
  bool filterNeeded;
  bool filterOrdered;
  DeviceData devices[MAX_DEVICES];
  int deviceCount;
};

MonitorState monitor;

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
  tft.setFreeFont(&FreeSansBold9pt7b);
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
    if (i == currentPage) {
      tft.fillCircle(dx, dotY, 4, BLUE_ACCENT);
    } else {
      tft.fillCircle(dx, dotY, 3, CARD_BORDER);
    }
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

  int onlineCount = 0;
  int offlineCount = 0;
  float avgReturn = 0;
  int returnCount = 0;
  float avgHumidity = 0;
  int humidityCount = 0;
  bool anyIssues = false;

  for (int i = 0; i < monitor.deviceCount; i++) {
    if (monitor.devices[i].online) {
      onlineCount++;
      if (monitor.devices[i].hasReturn) {
        avgReturn += monitor.devices[i].returnTemp;
        returnCount++;
      }
      if (monitor.devices[i].hasHumidity) {
        avgHumidity += monitor.devices[i].humidity;
        humidityCount++;
      }
      if (monitor.devices[i].hasTempSplit && (monitor.devices[i].tempSplit < 10 || monitor.devices[i].tempSplit > 30)) {
        anyIssues = true;
      }
    } else {
      offlineCount++;
    }
  }
  if (returnCount > 0) avgReturn /= returnCount;
  if (humidityCount > 0) avgHumidity /= humidityCount;

  int cardY = 60;
  int boxW = 148;
  int boxH = 48;

  tft.fillRoundRect(6, cardY, boxW, boxH, 6, CARD_BG);
  tft.drawRoundRect(6, cardY, boxW, boxH, 6, CARD_BORDER);
  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString("Indoor Temp", 14, cardY + 14);
  tft.setFreeFont(&FreeSansBold12pt7b);
  if (returnCount > 0) {
    tft.setTextColor(GREEN_OK, CARD_BG);
    char buf[10];
    dtostrf(avgReturn, 0, 1, buf);
    strcat(buf, "\xB0""F");
    tft.drawString(buf, 14, cardY + 34);
  } else {
    tft.setTextColor(TEXT_DIM, CARD_BG);
    tft.drawString("--", 14, cardY + 34);
  }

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
    char buf[10];
    dtostrf(avgHumidity, 0, 0, buf);
    strcat(buf, "%");
    tft.drawString(buf, 174, cardY + 34);
  } else {
    tft.setTextColor(TEXT_DIM, CARD_BG);
    tft.drawString("--", 174, cardY + 34);
  }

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

  uint16_t onlineDotColor = dev.online ? GREEN_OK : RED_ACCENT;
  tft.fillCircle(14, 48, 4, onlineDotColor);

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
    tft.setFreeFont(&FreeSans9pt7b);
    tft.drawString("This monitor is currently offline.", 160, 120);
    tft.drawString("Data will appear when it reconnects.", 160, 142);
    drawPageDots();
    return;
  }

  tft.setFreeFont(&FreeSans9pt7b);
  tft.setTextDatum(MR_DATUM);
  tft.setTextColor(GREEN_OK, BG_COLOR);
  tft.drawString("LIVE", 310, 48);

  int col1 = 6;
  int col2 = 163;
  int boxW = 151;
  int boxH = 42;
  int row1Y = 62;
  int row2Y = 110;
  int infoY = 158;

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
      if (strcmp(unit, "%") == 0) {
        dtostrf(value, 0, 0, buf);
      } else {
        dtostrf(value, 0, 1, buf);
      }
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
      char spBuf[12];
      dtostrf(dev.tempSplit, 0, 1, spBuf);
      strcat(spBuf, "\xB0""F");
      tft.drawString(spBuf, infoX + 52, infoY + 14);
      infoX = 140;
    }

    if (dev.hasVoltage) {
      tft.setTextColor(TEXT_LABEL, CARD_BG);
      tft.drawString("Volts:", infoX, infoY + 14);
      tft.setTextColor(TEXT_WHITE, CARD_BG);
      char vBuf[10];
      dtostrf(dev.voltage, 0, 1, vBuf);
      tft.drawString(vBuf, infoX + 52, infoY + 14);
      infoX = 240;
    }

    if (dev.hasPower) {
      tft.setTextColor(TEXT_LABEL, CARD_BG);
      tft.drawString("Pwr:", infoX, infoY + 14);
      tft.setTextColor(TEXT_WHITE, CARD_BG);
      char pBuf[12];
      dtostrf(dev.power, 0, 0, pBuf);
      strcat(pBuf, "W");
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

void drawCurrentPage() {
  if (currentPage == 0) {
    drawHomeOverview();
  } else if (currentPage <= monitor.deviceCount) {
    drawDevicePage(currentPage - 1);
  } else {
    drawFilterPage();
  }
}

void recalcTotalPages() {
  totalPages = 1 + monitor.deviceCount + 1;
}

// ============================================================
//  Splash Screen
// ============================================================
void drawSplashGlowBackground() {
  tft.fillScreen(BG_COLOR);
  int cx = 160, cy = 80;
  for (int r = 80; r > 0; r -= 2) {
    uint8_t alpha = map(r, 0, 80, 20, 0);
    tft.drawCircle(cx, cy, r, tft.color565(alpha / 2, alpha / 2, alpha));
  }
}

void drawSplashOrbitRing(int cx, int cy, int radius, float angle, uint16_t ringColor, uint16_t dotColor) {
  for (float a = 0; a < 360; a += 6) {
    float rad = a * PI / 180.0;
    if ((int)a % 12 < 6)
      tft.drawPixel(cx + (int)(radius * cos(rad)), cy + (int)(radius * sin(rad)), ringColor);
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
    float progress = (a - angle) / 120.0;
    if (progress > 0.3) {
      float rad = a * PI / 180.0;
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
  float o1 = 0, o2 = 180, sp = 0;
  while (millis() - start < (unsigned long)durationMs) {
    for (int r = 44; r <= 56; r++) {
      for (float a = 0; a < 360; a += 3) {
        float rad = a * PI / 180.0;
        tft.drawPixel(160 + (int)(r * cos(rad)), 80 + (int)(r * sin(rad)), BG_COLOR);
      }
    }
    int sy = 198;
    for (int r = 10; r <= 14; r++) {
      for (float a = 0; a < 360; a += 4) {
        float rad = a * PI / 180.0;
        tft.drawPixel(160 + (int)(r * cos(rad)), sy + (int)(r * sin(rad)), BG_COLOR);
      }
    }
    drawSplashOrbitRing(160, 80, 48, o1, tft.color565(10, 15, 25), BLUE_ACCENT);
    drawSplashOrbitRing(160, 80, 54, o2, tft.color565(8, 12, 20), SPLASH_PURPLE);
    drawSplashSpinner(160, sy, 12, sp);
    tft.fillRect(60, sy + 16, 200, 18, BG_COLOR);
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString(statusText, 160, sy + 24);
    o1 += 4; o2 -= 3; sp += 8;
    if (o1 >= 360) o1 -= 360;
    if (o2 < 0) o2 += 360;
    if (sp >= 360) sp -= 360;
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
//  Data Fetching - Monitoring endpoint
// ============================================================
bool fetchMonitoringData() {
  httpsClient.setInsecure();
  httpsClient.setTimeout(10);
  if (!httpsClient.connect(SERVER_HOST, 443)) {
    Serial.println("[HTTP] Connect failed");
    return false;
  }

  String path = String("/api/shared/") + String(SHARE_TOKEN) + "/monitoring";
  if (DEMO_FILTER_ALERT) path += "?demo=filter";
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
  if (!customer.isNull()) {
    monitor.customerName = customer["name"].as<String>();
  }
  monitor.sessionId = doc["sessionId"].as<String>();
  monitor.overallStatus = doc["overallStatus"].as<String>();
  monitor.filterNeeded = doc["filterNeeded"] | false;
  monitor.filterOrdered = doc["filterAlreadyOrdered"] | false;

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

  recalcTotalPages();
  dataLoaded = true;

  Serial.printf("[HTTP] Loaded: %s, %d devices, status=%s\n",
    monitor.customerName.c_str(), monitor.deviceCount, monitor.overallStatus.c_str());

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

  String path = String("/api/shared/") + String(SHARE_TOKEN) + "/filter-order";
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
//  WebSocket - live updates from Shelly polling
// ============================================================
void onWsMessage(WebsocketsMessage msg) {
  DynamicJsonDocument doc(8192);
  DeserializationError err = deserializeJson(doc, msg.data());
  if (err) return;

  const char* type = doc["type"];
  if (!type) return;

  if (strcmp(type, "subscribed") == 0) {
    wsConnected = true;
    drawCurrentPage();
  }
  else if (strcmp(type, "shelly_update") == 0 || strcmp(type, "reading_update") == 0) {
    fetchMonitoringData();
    drawCurrentPage();
  }
  else if (strcmp(type, "filter_order") == 0) {
    monitor.filterOrdered = true;
    if (currentPage == totalPages - 1) drawFilterPage();
  }
  else if (strcmp(type, "error") == 0) {
    wsConnected = false;
    drawHeader();
  }
}

void onWsEvent(WebsocketsEvent event, String data) {
  if (event == WebsocketsEvent::ConnectionOpened) {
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
  else if (event == WebsocketsEvent::ConnectionClosed) {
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

// ============================================================
//  Touch
// ============================================================
void checkTouch() {
  if (digitalRead(TOUCH_IRQ) == LOW) {
    if (showingFilterPrompt && currentPage == totalPages - 1) {
      showingFilterPrompt = false;
      drawStatusMessage("Ordering filter...", BLUE_ACCENT);
      submitFilterOrder();
      drawFilterPage();
      delay(600);
      return;
    }

    currentPage = (currentPage + 1) % totalPages;
    lastPageSwitch = millis();
    drawCurrentPage();
    delay(400);
  }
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
  pinMode(TOUCH_IRQ, INPUT);

  monitor.deviceCount = 0;
  monitor.overallStatus = "pass";

  drawSplashScreen();
  animateSplash("Starting up...", 1500);

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  unsigned long wifiStart = millis();
  float wA = 0, w2A = 180, wS = 0;
  while (WiFi.status() != WL_CONNECTED && millis() - wifiStart < 15000) {
    for (int r = 44; r <= 56; r++) {
      for (float a = 0; a < 360; a += 3) {
        float rad = a * PI / 180.0;
        tft.drawPixel(160 + (int)(r * cos(rad)), 80 + (int)(r * sin(rad)), BG_COLOR);
      }
    }
    int sy = 198;
    for (int r = 10; r <= 14; r++) {
      for (float a = 0; a < 360; a += 4) {
        float rad = a * PI / 180.0;
        tft.drawPixel(160 + (int)(r * cos(rad)), sy + (int)(r * sin(rad)), BG_COLOR);
      }
    }
    drawSplashOrbitRing(160, 80, 48, wA, tft.color565(10, 15, 25), BLUE_ACCENT);
    drawSplashOrbitRing(160, 80, 54, w2A, tft.color565(8, 12, 20), SPLASH_PURPLE);
    drawSplashSpinner(160, sy, 12, wS);
    tft.fillRect(60, sy + 16, 200, 18, BG_COLOR);
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("Connecting WiFi...", 160, sy + 24);
    wA += 4; w2A -= 3; wS += 8;
    if (wA >= 360) wA -= 360;
    if (w2A < 0) w2A += 360;
    if (wS >= 360) wS -= 360;
    delay(40);
  }

  if (WiFi.status() != WL_CONNECTED) {
    drawStatusMessage("WiFi Failed!", RED_ACCENT);
    return;
  }

  Serial.printf("\n[WiFi] Connected: %s\n", WiFi.localIP().toString().c_str());
  animateSplash("WiFi connected", 800);

  animateSplash("Loading monitors...", 500);
  if (!fetchMonitoringData()) {
    drawStatusMessage("Load failed", RED_ACCENT);
    delay(3000);
    return;
  }
  animateSplash("Monitors loaded", 600);

  animateSplash("Connecting live feed...", 500);
  if (!connectWebSocket()) {
    drawStatusMessage("WebSocket failed", RED_ACCENT);
    delay(2000);
  } else {
    animateSplash("Connected!", 800);
  }

  drawCurrentPage();
  lastPageSwitch = millis();
  lastDataRefresh = millis();
}

void loop() {
  if (wsClient.available()) wsClient.poll();

  if (!wsConnected && dataLoaded && millis() - lastReconnect > 10000) {
    lastReconnect = millis();
    connectWebSocket();
  }

  if (millis() - lastDataRefresh > DATA_REFRESH_INTERVAL) {
    lastDataRefresh = millis();
    fetchMonitoringData();
    drawCurrentPage();
  }

  if (millis() - lastPageSwitch > PAGE_SWITCH_INTERVAL) {
    lastPageSwitch = millis();
    currentPage = (currentPage + 1) % totalPages;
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
