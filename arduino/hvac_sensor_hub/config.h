#ifndef CONFIG_H
#define CONFIG_H

// ============================================================
//  AI IAQ — Arduino HVAC Sensor Hub Configuration
//  Board: Arduino UNO R4 WiFi (ABX00087)
//  WiFi + Device ID can be set here OR sent from app via BLE
// ============================================================

// --- WiFi (leave blank to configure via BLE from the app) ---
#define WIFI_SSID       "Longino"
#define WIFI_PASSWORD   "Dl$19801980"

// --- Server ---
#define SERVER_HOST     "hvacpro.replit.app"
#define DEVICE_ID       "d400de13-86bc-4e12-be8c-bec3e21dec57"
#define API_KEY         ""

// --- Poll interval (ms) ---
#define POLL_INTERVAL_MS  15000

// --- Pin assignments ---
#define PIN_DS18B20       2
#define PIN_DHT22         4
#define PIN_CT_CLAMP      A1
#define PIN_PRESSURE_1    A3
#define PIN_PRESSURE_2    A2

// --- CT clamp calibration (100A split-core CT on compressor) ---
//     UNO R4 WiFi: 14-bit ADC (0-16383), 5V reference
//     100A CT with BUILT-IN 10 ohm burden resistor
//     At 100A primary: secondary = 100A/2000 = 50mA
//     Across 10 ohm internal burden: 50mA * 10 = 0.5V peak
#define CT_RATIO          2000.0
#define CT_BURDEN_OHMS    10.0
#define CT_SAMPLES        1480
#define CT_VOLTAGE_REF    5.0
#define CT_ADC_RESOLUTION 16384.0
#define CT_ADC_MIDPOINT   8192.0
#define MAINS_VOLTAGE     240.0

// --- Pressure transducer calibration (generic 0-500 PSI) ---
#define PRESSURE_MIN_V    0.5
#define PRESSURE_MAX_V    4.5
#define PRESSURE_MIN_PSI  0.0
#define PRESSURE_MAX_PSI  500.0

// --- MPXV7002DP differential pressure sensors (supply + return) ---
//     Used for HVAC duct static pressure
//     Output: 0.5V = -2kPa, 2.5V = 0kPa, 4.5V = +2kPa
//     1 kPa = 4.01865 inWC (inches water column)
#define ENABLE_MPXV7002DP_SUPPLY   true
#define PIN_MPXV7002DP_SUPPLY      A0
#define ENABLE_MPXV7002DP_RETURN   false
#define PIN_MPXV7002DP_RETURN      A1
#define MPXV7002DP_V_ZERO   2.5
#define MPXV7002DP_KPA_PER_V  1.0
#define KPA_TO_INWC         4.01865
#define MPXV7002DP_AUTO_ZERO  true
#define MPXV7002DP_ZERO_SAMPLES  128

// --- BLE ---
#define BLE_DEVICE_NAME   "AI-IAQ-Sensor"
#define BLE_SERVICE_UUID  "19b10000-e8f2-537e-4f6c-d104768a1214"

// --- DS18B20 max sensors on bus ---
#define MAX_DS18B20       4

// --- Enable/disable sensors ---
// DS18B20, DHT22, BMP280 are auto-detected at startup (no enable flag needed)
#define ENABLE_CT_CLAMP   true
#define ENABLE_PRESSURE_1 false
#define ENABLE_PRESSURE_2 false
#define ENABLE_BLE        true
#define ENABLE_WIFI       true

#define BMP280_I2C_ADDR   0x76

// --- EEPROM addresses for BLE provisioning ---
#define EEPROM_MAGIC_ADDR     0
#define EEPROM_SSID_ADDR      4
#define EEPROM_PASS_ADDR      68
#define EEPROM_DEVICEID_ADDR  132
#define EEPROM_SERVER_ADDR    196
#define EEPROM_MAGIC_VALUE    0xABCD1234

#endif
