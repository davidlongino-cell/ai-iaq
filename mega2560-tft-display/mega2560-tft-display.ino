/*
 * AI IAQ - ESP32 + HiLetgo 3.5" TFT Customer Home Monitor
 * 
 * Customer-facing live HVAC status display — same features as the CYD version
 * but adapted for the larger 480x320 ILI9486/ILI9488 screen.
 * No touchscreen — setup via Serial Monitor (type credentials once, saved to flash).
 * Auto-cycles through pages: Home Overview → Device pages → Weather → Filter Status.
 *
 * Hardware:
 *   - ESP32-WROOM-32E (or any ESP32 dev board)
 *   - HiLetgo 3.5" TFT LCD ILI9486/ILI9488 480x320 (8-bit parallel)
 *
 * Libraries required:
 *   - TFT_eSPI by Bodmer (configure User_Setup.h — see below)
 *   - ArduinoWebsockets by Gil Maimon
 *   - ArduinoJson by Benoit Blanchon
 *
 * TFT_eSPI User_Setup.h configuration for 8-bit parallel ILI9486:
 *     #define ILI9486_DRIVER
 *     // or #define ILI9488_DRIVER   (try both if colors look wrong)
 *     #define TFT_WIDTH  320
 *     #define TFT_HEIGHT 480
 *     #define TFT_PARALLEL_8_BIT
 *     // ESP32 pins for 8-bit parallel (match your wiring):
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
 * Wiring (ESP32 → HiLetgo 3.5" shield, directly or via jumpers):
 *   LCD_D0-D7 → TFT_D0-D7 pins above
 *   LCD_CS    → TFT_CS (GPIO 33)
 *   LCD_RS    → TFT_DC (GPIO 15)    (RS = DC = Data/Command)
 *   LCD_WR    → TFT_WR (GPIO 4)
 *   LCD_RD    → TFT_RD (GPIO 2)
 *   LCD_RST   → TFT_RST (GPIO 32)
 *   VCC       → 3.3V
 *   GND       → GND
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <ArduinoWebsockets.h>
#include <ArduinoJson.h>
#include <TFT_eSPI.h>
#include <Preferences.h>

const char* SERVER_HOST = "hvacpro.replit.app";
const char* WS_URL      = "wss://hvacpro.replit.app/ws";

bool DEMO_FILTER_ALERT   = true;
int demoFilterStage      = 0;

TFT_eSPI tft = TFT_eSPI();
Preferences prefs;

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
#define ORANGE_HEAT   0xFC00
#define TSTAT_BLUE    0x3B9F

#define SHADOW_DARK    0x0000
#define SHADOW_MED     0x0841
#define HIGHLIGHT_EDGE 0x2965
#define PANEL_BG       0x1082
#define PANEL_LIGHT    0x18C3

#define MAX_DEVICES 6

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

char savedSSID[64]  = "";
char savedPass[64]  = "";
char savedToken[64] = "";
char savedCustName[64] = "";

bool setupDone = false;

#define SCREENSAVER_TIMEOUT 120000
bool screensaverActive = false;
unsigned long lastActivityTime = 0;
float ssWavePhase = 0;
uint8_t ssPulse = 0;
bool ssPulseUp = true;

struct SSParticle { float x, y, vx, vy; uint16_t color; uint8_t size; };
#define SS_NUM_PARTICLES 16
SSParticle ssParticles[SS_NUM_PARTICLES];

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

uint16_t statusToColor(const String& status) {
  if (status == "fail") return RED_ACCENT;
  if (status == "warning") return AMBER_WARN;
  return GREEN_OK;
}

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

  int cardY = 84;
  int boxW = 220, boxH = 64;
  int gap = 16;
  int col1 = (SCR_W - 2 * boxW - gap) / 2;
  int col2 = col1 + boxW + gap;

  tft.fillRoundRect(col1, cardY, boxW, boxH, 8, CARD_BG);
  tft.drawRoundRect(col1, cardY, boxW, boxH, 8, CARD_BORDER);
  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString("Indoor Temp", col1 + 14, cardY + 20);
  tft.setFreeFont(&FreeSansBold18pt7b);
  if (returnCount > 0) {
    tft.setTextColor(GREEN_OK, CARD_BG);
    char buf[10]; dtostrf(avgReturn, 0, 1, buf); strcat(buf, "\xB0""F");
    tft.drawString(buf, col1 + 14, cardY + 48);
  } else { tft.setTextColor(TEXT_DIM, CARD_BG); tft.drawString("--", col1 + 14, cardY + 48); }

  tft.fillRoundRect(col2, cardY, boxW, boxH, 8, CARD_BG);
  tft.drawRoundRect(col2, cardY, boxW, boxH, 8, CARD_BORDER);
  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString("Humidity", col2 + 14, cardY + 20);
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
  int statW = 2 * boxW + gap;
  tft.fillRoundRect(col1, statY, statW, 38, 8, CARD_BG);
  tft.drawRoundRect(col1, statY, statW, 38, 8, CARD_BORDER);
  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.drawString("Systems:", col1 + 14, statY + 19);
  tft.setTextColor(GREEN_OK, CARD_BG);
  char sysBuf[32]; snprintf(sysBuf, sizeof(sysBuf), "%d online", onlineCount);
  tft.drawString(sysBuf, col1 + 120, statY + 19);
  if (offlineCount > 0) {
    tft.setTextColor(TEXT_DIM, CARD_BG);
    snprintf(sysBuf, sizeof(sysBuf), "/ %d offline", offlineCount);
    tft.drawString(sysBuf, col1 + 250, statY + 19);
  }

  int bannerY = statY + 52;
  int bannerW = 360;
  int bannerX = (SCR_W - bannerW) / 2;
  if (monitor.overallStatus == "pass" && !anyIssues) {
    tft.fillRoundRect(bannerX, bannerY, bannerW, 40, 8, tft.color565(0, 20, 0));
    tft.drawRoundRect(bannerX, bannerY, bannerW, 40, 8, GREEN_OK);
    tft.setFreeFont(&FreeSansBold12pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
    tft.drawString("All Systems Normal", SCR_W / 2, bannerY + 20);
  } else {
    tft.fillRoundRect(bannerX, bannerY, bannerW, 40, 8, tft.color565(30, 20, 0));
    tft.drawRoundRect(bannerX, bannerY, bannerW, 40, 8, AMBER_WARN);
    tft.setFreeFont(&FreeSansBold12pt7b);
    tft.setTextDatum(MC_DATUM);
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

  String title = dev.name;
  title.toUpperCase();
  if (title.length() > 28) title = title.substring(0, 28);

  tft.fillCircle(18, 64, 5, dev.online ? GREEN_OK : RED_ACCENT);
  tft.setFreeFont(&FreeSansBold12pt7b);
  tft.setTextDatum(ML_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString(title, 30, 64);

  if (!dev.online) {
    tft.setFreeFont(&FreeSans12pt7b);
    tft.setTextDatum(MR_DATUM);
    tft.setTextColor(RED_ACCENT, BG_COLOR);
    tft.drawString("OFFLINE", SCR_W - 16, 64);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("This monitor is currently offline.", SCR_W / 2, 160);
    tft.drawString("Data will appear when it reconnects.", SCR_W / 2, 190);
    drawPageDots();
    return;
  }

  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextDatum(MR_DATUM);
  tft.setTextColor(GREEN_OK, BG_COLOR);
  tft.drawString("LIVE", SCR_W - 16, 64);

  int boxW = 220, boxH = 56, gap = 16;
  int col1 = (SCR_W - 2 * boxW - gap) / 2;
  int col2 = col1 + boxW + gap;
  int row1Y = 86, row2Y = 150, infoY = 218;

  auto drawSensorBox = [&](int x, int y, const char* label, float value, bool hasVal, const char* unit, uint16_t valColor = TEXT_WHITE) {
    tft.fillRoundRect(x, y, boxW, boxH, 6, CARD_BG);
    tft.drawRoundRect(x, y, boxW, boxH, 6, CARD_BORDER);
    tft.setFreeFont(&FreeSans12pt7b);
    tft.setTextDatum(ML_DATUM);
    tft.setTextColor(TEXT_LABEL, CARD_BG);
    tft.drawString(label, x + 12, y + 18);
    tft.setFreeFont(&FreeSansBold18pt7b);
    tft.setTextDatum(ML_DATUM);
    if (hasVal) {
      tft.setTextColor(valColor, CARD_BG);
      char buf[16];
      if (strcmp(unit, "%") == 0) dtostrf(value, 0, 0, buf);
      else dtostrf(value, 0, 1, buf);
      strcat(buf, unit);
      tft.drawString(buf, x + 12, y + 42);
    } else {
      tft.setTextColor(TEXT_DIM, CARD_BG);
      tft.drawString("--", x + 12, y + 42);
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
    int statW = 2 * boxW + gap;
    tft.fillRoundRect(col1, infoY, statW, 34, 6, CARD_BG);
    tft.drawRoundRect(col1, infoY, statW, 34, 6, CARD_BORDER);
    tft.setFreeFont(&FreeSans12pt7b);
    tft.setTextDatum(ML_DATUM);
    int infoX = col1 + 14;

    if (dev.hasTempSplit) {
      tft.setTextColor(TEXT_LABEL, CARD_BG);
      tft.drawString("Split:", infoX, infoY + 17);
      uint16_t splitColor = GREEN_OK;
      if (dev.tempSplit < 14 || dev.tempSplit > 22) splitColor = AMBER_WARN;
      if (dev.tempSplit < 10 || dev.tempSplit > 30) splitColor = RED_ACCENT;
      tft.setTextColor(splitColor, CARD_BG);
      char spBuf[12]; dtostrf(dev.tempSplit, 0, 1, spBuf); strcat(spBuf, "\xB0""F");
      tft.drawString(spBuf, infoX + 70, infoY + 17);
      infoX += 180;
    }

    if (dev.hasVoltage) {
      tft.setTextColor(TEXT_LABEL, CARD_BG);
      tft.drawString("Volts:", infoX, infoY + 17);
      tft.setTextColor(TEXT_WHITE, CARD_BG);
      char vBuf[10]; dtostrf(dev.voltage, 0, 1, vBuf);
      tft.drawString(vBuf, infoX + 70, infoY + 17);
      infoX += 160;
    }

    if (dev.hasPower) {
      tft.setTextColor(TEXT_LABEL, CARD_BG);
      tft.drawString("Pwr:", infoX, infoY + 17);
      tft.setTextColor(TEXT_WHITE, CARD_BG);
      char pBuf[12]; dtostrf(dev.power, 0, 0, pBuf); strcat(pBuf, "W");
      tft.drawString(pBuf, infoX + 55, infoY + 17);
    }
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
  tft.fillRect(0, 45, SCR_W, SCR_H - 45, BG_COLOR);
  drawHeader();

  if (!monitor.weather.hasData) {
    tft.setFreeFont(&FreeSans12pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("Weather data unavailable", SCR_W / 2, 170);
    drawPageDots();
    return;
  }

  tft.setFreeFont(&FreeSansBold12pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("LOCAL WEATHER", SCR_W / 2, 64);

  uint16_t wColor = weatherColor(monitor.weather.weatherCode);
  tft.setFreeFont(&FreeSansBold24pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  String tempStr = String((int)round(monitor.weather.temperature)) + "\xB0""F";
  tft.drawString(tempStr, SCR_W / 3, 110);

  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextColor(wColor, BG_COLOR);
  tft.drawString(weatherDescription(monitor.weather.weatherCode), SCR_W / 3, 145);

  int col2x = SCR_W * 2 / 3;
  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextDatum(MC_DATUM);

  tft.setTextColor(TEXT_LABEL, BG_COLOR);
  tft.drawString("Feels Like", col2x, 92);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  tft.drawString(String((int)round(monitor.weather.feelsLike)) + "\xB0""F", col2x, 114);

  tft.setTextColor(TEXT_LABEL, BG_COLOR);
  tft.drawString("Humidity", col2x, 140);
  tft.setTextColor(TEXT_WHITE, BG_COLOR);
  tft.drawString(String(monitor.weather.humidity) + "%", col2x, 162);

  int boxY = 185;
  int boxW = 130, boxH = 72, gap = 16;
  int totalW = 3 * boxW + 2 * gap;
  int startX = (SCR_W - totalW) / 2;

  tft.fillRoundRect(startX, boxY, boxW, boxH, 8, CARD_BG);
  tft.drawRoundRect(startX, boxY, boxW, boxH, 8, CARD_BORDER);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_LABEL, CARD_BG);
  tft.setFreeFont(&FreeSans12pt7b);
  tft.drawString("Wind", startX + boxW / 2, boxY + 22);
  tft.setTextColor(TEXT_WHITE, CARD_BG);
  tft.drawString(String((int)round(monitor.weather.windSpeed)) + " mph", startX + boxW / 2, boxY + 50);

  int bx2 = startX + boxW + gap;
  tft.fillRoundRect(bx2, boxY, boxW, boxH, 8, CARD_BG);
  tft.drawRoundRect(bx2, boxY, boxW, boxH, 8, CARD_BORDER);
  tft.setTextColor(RED_ACCENT, CARD_BG);
  tft.drawString("High", bx2 + boxW / 2, boxY + 22);
  tft.setTextColor(TEXT_WHITE, CARD_BG);
  tft.drawString(String((int)round(monitor.weather.high)) + "\xB0""F", bx2 + boxW / 2, boxY + 50);

  int bx3 = bx2 + boxW + gap;
  tft.fillRoundRect(bx3, boxY, boxW, boxH, 8, CARD_BG);
  tft.drawRoundRect(bx3, boxY, boxW, boxH, 8, CARD_BORDER);
  tft.setTextColor(BLUE_ACCENT, CARD_BG);
  tft.drawString("Low", bx3 + boxW / 2, boxY + 22);
  tft.setTextColor(TEXT_WHITE, CARD_BG);
  tft.drawString(String((int)round(monitor.weather.low)) + "\xB0""F", bx3 + boxW / 2, boxY + 50);

  drawPageDots();
}

void drawFilterPage() {
  tft.fillRect(0, 45, SCR_W, SCR_H - 45, BG_COLOR);
  drawHeader();

  if (monitor.filterNeeded && !monitor.filterOrdered) {
    tft.setFreeFont(&FreeSansBold12pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(AMBER_WARN, BG_COLOR);
    tft.drawString("FILTER CHANGE NEEDED", SCR_W / 2, 72);

    tft.setFreeFont(&FreeSans12pt7b);
    tft.setTextColor(TEXT_LABEL, BG_COLOR);
    tft.drawString("Your system's diagnostics indicate", SCR_W / 2, 106);
    tft.drawString("it's time for a new air filter.", SCR_W / 2, 130);
    tft.drawString("A clean filter improves air quality,", SCR_W / 2, 160);
    tft.drawString("efficiency, and system life.", SCR_W / 2, 184);

    tft.fillRoundRect(120, 210, 240, 50, 8, BLUE_ACCENT);
    tft.setFreeFont(&FreeSansBold12pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(TEXT_WHITE, BLUE_ACCENT);
    tft.drawString("FILTER ALERT", SCR_W / 2, 228);
    tft.setFreeFont(&FreeSans9pt7b);
    tft.setTextColor(TEXT_DIM, BLUE_ACCENT);
    tft.drawString("Your tech has been notified", SCR_W / 2, 250);

  } else if (monitor.filterOrdered) {
    tft.setFreeFont(&FreeSansBold12pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, BG_COLOR);
    tft.drawString("FILTER ORDER SUBMITTED", SCR_W / 2, 80);

    tft.fillCircle(SCR_W / 2, 140, 32, tft.color565(0, 20, 0));
    tft.drawCircle(SCR_W / 2, 140, 32, GREEN_OK);
    tft.setFreeFont(&FreeSansBold18pt7b);
    tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
    tft.drawString("OK", SCR_W / 2, 144);

    tft.setFreeFont(&FreeSans12pt7b);
    tft.setTextColor(TEXT_LABEL, BG_COLOR);
    tft.drawString("Your technician has been notified.", SCR_W / 2, 198);
    tft.drawString("A new filter will be delivered", SCR_W / 2, 224);
    tft.drawString("at your next service visit.", SCR_W / 2, 250);

  } else {
    tft.setFreeFont(&FreeSansBold12pt7b);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(GREEN_OK, BG_COLOR);
    tft.drawString("AIR FILTER STATUS", SCR_W / 2, 72);

    int onlineCount = 0;
    for (int i = 0; i < monitor.deviceCount; i++) {
      if (monitor.devices[i].online) onlineCount++;
    }

    if (onlineCount > 0) {
      int perRow = min(onlineCount, 3);
      int bW = min(160, (420 / max(perRow, 1)));
      int gap = 14;
      int totalW = perRow * bW + (perRow - 1) * gap;
      int startX = (SCR_W - totalW) / 2;
      int drawn = 0;

      for (int i = 0; i < monitor.deviceCount && drawn < 3; i++) {
        if (!monitor.devices[i].online) continue;
        int bx = startX + drawn * (bW + gap);
        int by = 96;
        tft.fillRoundRect(bx, by, bW, 90, 8, tft.color565(0, 20, 0));
        tft.drawRoundRect(bx, by, bW, 90, 8, GREEN_OK);
        tft.fillCircle(bx + bW / 2, by + 32, 18, tft.color565(0, 30, 0));
        tft.drawCircle(bx + bW / 2, by + 32, 18, GREEN_OK);
        tft.setFreeFont(&FreeSansBold12pt7b);
        tft.setTextDatum(MC_DATUM);
        tft.setTextColor(GREEN_OK, tft.color565(0, 30, 0));
        tft.drawString("OK", bx + bW / 2, by + 35);
        tft.setFreeFont(&FreeSans9pt7b);
        tft.setTextColor(TEXT_LABEL, tft.color565(0, 20, 0));
        String devName = monitor.devices[i].name;
        if ((int)devName.length() > (bW / 8)) devName = devName.substring(0, bW / 8);
        tft.drawString(devName, bx + bW / 2, by + 74);
        drawn++;
      }
    } else {
      tft.fillCircle(SCR_W / 2, 150, 32, tft.color565(0, 20, 0));
      tft.drawCircle(SCR_W / 2, 150, 32, GREEN_OK);
      tft.setFreeFont(&FreeSansBold18pt7b);
      tft.setTextColor(GREEN_OK, tft.color565(0, 20, 0));
      tft.drawString("OK", SCR_W / 2, 154);
    }

    tft.setFreeFont(&FreeSans12pt7b);
    tft.setTextColor(TEXT_LABEL, BG_COLOR);
    tft.setTextDatum(MC_DATUM);
    tft.drawString("All filters performing normally", SCR_W / 2, 210);
    tft.setTextColor(TEXT_DIM, BG_COLOR);
    tft.drawString("Monitored by Absolute Best Air", SCR_W / 2, 236);
  }

  drawPageDots();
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

void initSSParticles() {
  uint16_t colors[] = { CYAN_ACCENT, TSTAT_BLUE, BLUE_ACCENT, 0x2D7F, 0x07BF };
  for (int i = 0; i < SS_NUM_PARTICLES; i++) {
    ssParticles[i].x = random(0, SCR_W);
    ssParticles[i].y = random(0, SCR_H);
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
    float amp = 24 + wave * 12;
    float freq = 0.015 + wave * 0.004;
    float yBase = 120 + wave * 40;
    float phaseOff = wave * 1.2;
    uint16_t waveColor;
    switch (wave) {
      case 0: waveColor = TSTAT_BLUE; break;
      case 1: waveColor = CYAN_ACCENT; break;
      default: waveColor = 0x2D7F; break;
    }
    uint16_t dimColor = darkenColor(waveColor, 4);

    for (int x = 0; x < SCR_W; x++) {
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
    if (p.x < -5) p.x = SCR_W + 4;
    if (p.x > SCR_W + 4) p.x = -5;
    if (p.y < -5) p.y = SCR_H + 4;
    if (p.y > SCR_H + 4) p.y = -5;
    tft.fillCircle((int)p.x, (int)p.y, p.size, p.color);
    if (p.size >= 2) tft.drawPixel((int)p.x - 1, (int)p.y - 1, lightenColor(p.color, 6));
  }
}

void drawSSText(uint8_t pulse) {
  uint8_t baseBright = 8;
  uint8_t glow = baseBright + (pulse >> 2);
  if (glow > 0x1F) glow = 0x1F;
  uint16_t aiColor = (0 << 11) | ((glow * 2) << 5) | glow;
  uint16_t iaqColor = (0 << 11) | ((glow * 2) << 5) | (glow > 0x10 ? 0x1F : glow + 0x0F);

  tft.setTextDatum(MC_DATUM);
  tft.setFreeFont(&FreeSansBold24pt7b);

  tft.setTextColor(0x0000);
  tft.drawString("AI", SCR_W / 2 - 45, SCR_H - 60);
  tft.drawString("IAQ", SCR_W / 2 + 50, SCR_H - 60);

  tft.setTextColor(darkenColor(BLUE_ACCENT, 4));
  tft.drawString("AI", SCR_W / 2 - 46, SCR_H - 61);
  tft.setTextColor(aiColor);
  tft.drawString("AI", SCR_W / 2 - 47, SCR_H - 62);

  tft.setTextColor(darkenColor(CYAN_ACCENT, 4));
  tft.drawString("IAQ", SCR_W / 2 + 49, SCR_H - 61);
  tft.setTextColor(iaqColor);
  tft.drawString("IAQ", SCR_W / 2 + 48, SCR_H - 62);
}

void updateScreensaver() {
  tft.fillScreen(0x0000);
  drawSSWaves(ssWavePhase);
  ssWavePhase += 0.08;
  drawSSParticles();
  if (ssPulseUp) { ssPulse += 3; if (ssPulse >= 250) ssPulseUp = false; }
  else { ssPulse -= 3; if (ssPulse <= 10) ssPulseUp = true; }
  drawSSText(ssPulse);
}

void exitScreensaver() {
  screensaverActive = false;
  currentPage = 0;
  drawCurrentPage();
}

void drawSplashScreen() {
  tft.fillScreen(BG_COLOR);
  tft.setTextDatum(MC_DATUM);
  tft.setFreeFont(&FreeSansBold24pt7b);
  tft.setTextColor(BLUE_ACCENT, BG_COLOR);
  tft.drawString("AI", SCR_W / 2 - 45, SCR_H / 2 - 30);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("IAQ", SCR_W / 2 + 50, SCR_H / 2 - 30);

  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextColor(TEXT_LABEL, BG_COLOR);
  tft.drawString("Home Comfort Monitor", SCR_W / 2, SCR_H / 2 + 20);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.drawString("Absolute Best Air", SCR_W / 2, SCR_H / 2 + 80);
}

String serialReadLine(unsigned long timeoutMs = 60000) {
  String result = "";
  unsigned long start = millis();
  while (millis() - start < timeoutMs) {
    while (Serial.available()) {
      char c = Serial.read();
      if (c == '\n' || c == '\r') {
        if (result.length() > 0) return result;
      } else {
        result += c;
      }
    }
    delay(10);
  }
  return result;
}

void runSerialSetup() {
  tft.fillScreen(BG_COLOR);
  tft.setFreeFont(&FreeSansBold12pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("SETUP MODE", SCR_W / 2, 60);
  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextColor(TEXT_LABEL, BG_COLOR);
  tft.drawString("Open Serial Monitor (115200 baud)", SCR_W / 2, 110);
  tft.drawString("and follow the prompts to configure", SCR_W / 2, 140);
  tft.drawString("WiFi and customer settings.", SCR_W / 2, 170);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.drawString("Waiting for input...", SCR_W / 2, 220);

  Serial.println("\n========================================");
  Serial.println("  AI IAQ Display Setup");
  Serial.println("========================================");

  Serial.print("\nEnter WiFi SSID: ");
  String ssid = serialReadLine(120000);
  Serial.println(ssid);
  ssid.toCharArray(savedSSID, sizeof(savedSSID));

  Serial.print("Enter WiFi Password: ");
  String pass = serialReadLine(120000);
  Serial.println("(password received)");
  pass.toCharArray(savedPass, sizeof(savedPass));

  tft.fillRect(0, 200, SCR_W, 50, BG_COLOR);
  tft.setTextColor(CYAN_ACCENT, BG_COLOR);
  tft.drawString("Connecting to WiFi...", SCR_W / 2, 220);

  WiFi.mode(WIFI_STA);
  WiFi.disconnect(true);
  delay(200);
  WiFi.begin(savedSSID, savedPass);
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) { delay(500); Serial.print("."); }
  Serial.println();

  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("WiFi FAILED! Check credentials and restart.");
    tft.fillRect(0, 200, SCR_W, 50, BG_COLOR);
    tft.setTextColor(RED_ACCENT, BG_COLOR);
    tft.drawString("WiFi Failed! Restart to retry.", SCR_W / 2, 220);
    while (true) delay(1000);
  }

  Serial.println("WiFi connected! IP: " + WiFi.localIP().toString());
  tft.fillRect(0, 200, SCR_W, 50, BG_COLOR);
  tft.setTextColor(GREEN_OK, BG_COLOR);
  tft.drawString("WiFi Connected!", SCR_W / 2, 220);

  Serial.println("\nSearching for customers...");
  httpsClient.setInsecure();
  httpsClient.setTimeout(10);
  if (httpsClient.connect(SERVER_HOST, 443)) {
    httpsClient.print(String("GET /api/esp32/customers HTTP/1.1\r\n") +
                       "Host: " + SERVER_HOST + "\r\n" +
                       "Connection: close\r\n\r\n");
    while (httpsClient.connected()) { String line = httpsClient.readStringUntil('\n'); if (line == "\r") break; }
    String body = "";
    while (httpsClient.available()) body += (char)httpsClient.read();
    httpsClient.stop();

    int jsonStart = body.indexOf('[');
    if (jsonStart > 0) body = body.substring(jsonStart);
    int jsonEnd = body.lastIndexOf(']');
    if (jsonEnd > 0) body = body.substring(0, jsonEnd + 1);

    DynamicJsonDocument doc(4096);
    if (!deserializeJson(doc, body)) {
      JsonArray arr = doc.as<JsonArray>();
      Serial.println("\nAvailable customers:");
      int idx = 1;
      for (JsonObject c : arr) {
        Serial.printf("  %d. %s — %s\n", idx, c["name"].as<const char*>(), c["address"].as<const char*>());
        idx++;
      }
      Serial.print("\nEnter customer number: ");
      String numStr = serialReadLine(60000);
      int selected = numStr.toInt() - 1;
      if (selected >= 0 && selected < (int)arr.size()) {
        String custId = arr[selected]["id"].as<String>();
        String custName = arr[selected]["name"].as<String>();

        httpsClient.setInsecure();
        httpsClient.setTimeout(10);
        if (httpsClient.connect(SERVER_HOST, 443)) {
          String payload = "{\"customerId\":\"" + custId + "\"}";
          httpsClient.print(String("POST /api/esp32/setup HTTP/1.1\r\n") +
                             "Host: " + SERVER_HOST + "\r\n" +
                             "Content-Type: application/json\r\n" +
                             "Content-Length: " + String(payload.length()) + "\r\n" +
                             "Connection: close\r\n\r\n" + payload);
          while (httpsClient.connected()) { String line = httpsClient.readStringUntil('\n'); if (line == "\r") break; }
          String resp = "";
          while (httpsClient.available()) resp += (char)httpsClient.read();
          httpsClient.stop();

          int js = resp.indexOf('{');
          if (js > 0) resp = resp.substring(js);
          DynamicJsonDocument setupDoc(1024);
          if (!deserializeJson(setupDoc, resp)) {
            String token = setupDoc["shareToken"].as<String>();
            if (token.length() >= 8) {
              token.toCharArray(savedToken, sizeof(savedToken));
              custName.toCharArray(savedCustName, sizeof(savedCustName));
              prefs.begin("aiiaq", false);
              prefs.putString("ssid", savedSSID);
              prefs.putString("pass", savedPass);
              prefs.putString("token", savedToken);
              prefs.putString("cust", savedCustName);
              prefs.end();
              Serial.printf("\nSetup complete! Customer: %s, Token: %s\n", savedCustName, savedToken);
              Serial.println("Settings saved to flash. Device will auto-connect on reboot.\n");
              setupDone = true;
              return;
            }
          }
        }
      }
    }
  }

  Serial.println("\nCustomer setup failed. You can also set token directly:");
  Serial.print("Enter share token (or 'skip'): ");
  String token = serialReadLine(120000);
  if (token != "skip" && token.length() >= 8) {
    token.toCharArray(savedToken, sizeof(savedToken));
    prefs.begin("aiiaq", false);
    prefs.putString("ssid", savedSSID);
    prefs.putString("pass", savedPass);
    prefs.putString("token", savedToken);
    prefs.end();
    Serial.println("Token saved!");
    setupDone = true;
  } else {
    Serial.println("Setup incomplete. Restart to try again.");
    while (true) delay(1000);
  }
}

void checkSerialCommands() {
  if (!Serial.available()) return;
  String cmd = "";
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') break;
    cmd += c;
  }
  cmd.trim();
  if (cmd == "reset" || cmd == "setup") {
    Serial.println("[CMD] Clearing saved config and entering setup...");
    prefs.begin("aiiaq", false);
    prefs.clear();
    prefs.end();
    ESP.restart();
  } else if (cmd == "status") {
    Serial.printf("[Status] WiFi: %s | WS: %s | Data: %s | Customer: %s | Devices: %d\n",
      WiFi.status() == WL_CONNECTED ? "connected" : "disconnected",
      wsConnected ? "connected" : "disconnected",
      dataLoaded ? "loaded" : "none",
      savedCustName, monitor.deviceCount);
  } else if (cmd == "help") {
    Serial.println("[Commands] reset — clear config & setup | status — show current state | help — this message");
  }
}

void setup() {
  Serial.begin(115200);
  Serial.println("\n[AI IAQ] ESP32 + HiLetgo 3.5\" TFT Display Starting...");

  tft.init();
  tft.setRotation(1);
  tft.fillScreen(BG_COLOR);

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
    Serial.println("[Setup] No saved config — entering serial setup");
    runSerialSetup();
    if (!setupDone) return;
  }

  Serial.printf("[Setup] Loaded: SSID=%s Token=%s Customer=%s\n", savedSSID, savedToken, savedCustName);
  drawSplashScreen();

  tft.setFreeFont(&FreeSans12pt7b);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
  tft.drawString("Connecting...", SCR_W / 2, SCR_H / 2 + 50);

  if (WiFi.status() != WL_CONNECTED) {
    WiFi.mode(WIFI_STA);
    WiFi.disconnect(true);
    delay(200);
    WiFi.begin(savedSSID, savedPass);
    unsigned long wifiStart = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - wifiStart < 15000) delay(500);
  }

  if (WiFi.status() != WL_CONNECTED) {
    tft.fillRect(0, SCR_H / 2 + 30, SCR_W, 40, BG_COLOR);
    tft.setTextColor(RED_ACCENT, BG_COLOR);
    tft.drawString("WiFi Failed — type 'reset' in Serial", SCR_W / 2, SCR_H / 2 + 50);
    delay(5000);
  }

  tft.fillRect(0, SCR_H / 2 + 30, SCR_W, 40, BG_COLOR);
  tft.setTextColor(TEXT_DIM, BG_COLOR);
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

  currentPage = 0;
  drawCurrentPage();
  lastPageSwitch = millis();
  lastDataRefresh = millis();
  lastActivityTime = millis();
  setupDone = true;
}

void loop() {
  if (!setupDone) { delay(100); return; }

  checkSerialCommands();

  if (wsClient.available()) wsClient.poll();

  if (!wsConnected && dataLoaded && millis() - lastReconnect > 10000) {
    lastReconnect = millis();
    connectWebSocket();
  }

  if (!screensaverActive && millis() - lastActivityTime > SCREENSAVER_TIMEOUT) {
    startScreensaver();
  }

  if (screensaverActive) {
    updateScreensaver();
    delay(60);
    return;
  }

  if (millis() - lastDataRefresh > DATA_REFRESH_INTERVAL) {
    lastDataRefresh = millis();
    lastActivityTime = millis();
    fetchMonitoringData();
    drawCurrentPage();
  }

  if (millis() - lastPageSwitch > PAGE_SWITCH_INTERVAL) {
    lastPageSwitch = millis();
    lastActivityTime = millis();
    currentPage++;
    if (currentPage >= totalPages) currentPage = 0;
    drawCurrentPage();
  }

  if (WiFi.status() != WL_CONNECTED) {
    WiFi.reconnect();
    delay(5000);
  }

  delay(50);
}
