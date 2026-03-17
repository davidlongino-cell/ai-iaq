# AI IAQ - ESP32 CYD Gauge Display

Live HVAC diagnostic gauges on an ESP32 Cheap Yellow Display (CYD).

## Hardware

- **ESP32-2432S028** (CYD / Cheap Yellow Display) — ~$12 on Amazon/AliExpress
- Or any ESP32 + ILI9341 2.8" TFT (adjust pins in TFT_eSPI config)

## Required Arduino Libraries

Install these via **Arduino IDE > Library Manager**:

1. **TFT_eSPI** by Bodmer
2. **ArduinoWebsockets** by Gil Maimon
3. **ArduinoJson** by Benoit Blanchon

## TFT_eSPI Configuration (CYD)

After installing TFT_eSPI, edit the config file:

**Location:** `Arduino/libraries/TFT_eSPI/User_Setup.h`

Uncomment/set these values:

```c
#define ILI9341_DRIVER
#define TFT_WIDTH  240
#define TFT_HEIGHT 320
#define TFT_MOSI   13
#define TFT_SCLK   14
#define TFT_CS     15
#define TFT_DC      2
#define TFT_RST    -1
#define TFT_BL     21
#define SPI_FREQUENCY 40000000
```

For touch support (to tap through pages), also set:

```c
#define TOUCH_CS   33
```

## Setup

1. Open `esp32-gauge-display.ino` in Arduino IDE
2. Edit the three config values at the top:
   ```c
   const char* WIFI_SSID     = "YOUR_WIFI_SSID";
   const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
   const char* SHARE_TOKEN   = "YOUR_SHARE_TOKEN";
   ```
3. Get your share token: In the app, open a session on the Gauges page and tap **Share** — the token is the last part of the URL (after `/live/`)
4. Select board: **ESP32 Dev Module**
5. Upload

## What It Shows

The display rotates through 3 pages (auto-rotates every 8 seconds, or tap to switch):

**Page 1 — Pressures & Performance**
- Low side pressure gauge (0-300 PSIG)
- High side pressure gauge (0-600 PSIG)
- Superheat and Subcooling with color-coded status

**Page 2 — Temperatures**
- Return/Supply air temps
- Temperature split (color-coded)
- Suction/Liquid/Discharge line temps
- Humidity or outdoor temp

**Page 3 — Electrical & System**
- Condenser voltage and amperage
- SH/SC/Temp split summary
- System type and tonnage info

## How It Works

1. Connects to WiFi
2. Fetches session data via HTTPS using your share token
3. Opens a WebSocket connection for live updates
4. Displays readings in real-time as you enter them in the app
5. Auto-reconnects if connection drops

## LED Status

- Green dot (top-left) = WebSocket connected, receiving live data
- Red dot = Disconnected, attempting to reconnect
