export interface TestoProbe {
  deviceId: string;
  name: string;
  model: string;
  rssi: number;
  connected: boolean;
  readings: Record<string, number | string>;
}

const TESTO_MODEL_PATTERNS: Record<string, { label: string; fields: string[] }> = {
  "549": { label: "549i - Refrigerant Manifold", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp"] },
  "550": { label: "550i/s - Smart Manifold", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp", "superheat", "subcooling"] },
  "557": { label: "557 - Digital Manifold", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp", "superheat", "subcooling"] },
  "552": { label: "552 - Digital Manifold", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp", "superheat", "subcooling"] },
  "570": { label: "570 - Digital Manifold Set", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp", "superheat", "subcooling"] },
  "115": { label: "115i - Clamp Thermometer", fields: ["suctionLineTemp", "liquidLineTemp", "dischargeLineTemp"] },
  "905": { label: "905i - Thermometer", fields: ["outdoorAirTemp"] },
  "605": { label: "605i - Thermo-Hygrometer", fields: ["outdoorAirTemp", "weatherHumidity", "dewPoint"] },
  "610": { label: "610 - Thermo-Hygrometer", fields: ["outdoorAirTemp", "weatherHumidity", "dewPoint"] },
  "635": { label: "635 - Thermo-Hygrometer", fields: ["outdoorAirTemp", "weatherHumidity", "dewPoint"] },
  "510": { label: "510i - Differential Pressure", fields: ["totalExternalStaticPressure"] },
  "512": { label: "512 - Differential Pressure", fields: ["totalExternalStaticPressure"] },
  "405": { label: "405i - Hot Wire Anemometer", fields: ["returnTemp"] },
  "410": { label: "410i - Vane Anemometer", fields: ["returnTemp"] },
  "416": { label: "416 - Vane Anemometer", fields: ["returnTemp"] },
  "417": { label: "417 - Vane Anemometer", fields: ["returnTemp"] },
  "420": { label: "420 - IAQ Anemometer", fields: ["returnTemp", "weatherHumidity"] },
  "440": { label: "440 - Air Velocity/IAQ", fields: ["returnTemp", "weatherHumidity", "totalExternalStaticPressure"] },
  "770": { label: "770-3 - Clamp Meter", fields: ["condenserAmperage"] },
  "760": { label: "760-3 - Digital Multimeter", fields: ["condenserVoltage"] },
  "755": { label: "755 - Digital Multimeter", fields: ["condenserVoltage", "condenserAmperage"] },
  "745": { label: "745 - Digital Multimeter", fields: ["condenserVoltage", "condenserAmperage"] },
  "860": { label: "860i - Thermal Imager", fields: [] },
  "865": { label: "865 - Thermal Imager", fields: [] },
  "868": { label: "868 - Thermal Imager", fields: [] },
  "871": { label: "871 - Thermal Imager", fields: [] },
  "872": { label: "872 - Thermal Imager", fields: [] },
  "883": { label: "883 - Thermal Imager", fields: [] },
  "smart": { label: "Testo Smart Probe", fields: [] },
};

const GENERIC_MEASUREMENT_SERVICE = "00001809-0000-1000-8000-00805f9b34fb";
const GENERIC_TEMPERATURE_CHAR = "00002a1c-0000-1000-8000-00805f9b34fb";
const GENERIC_PRESSURE_CHAR = "00002a6d-0000-1000-8000-00805f9b34fb";

async function getBleClient() {
  const { BleClient } = await import("@capacitor-community/bluetooth-le");
  return BleClient;
}

function buildServiceUUIDs(): string[] {
  return [
    GENERIC_MEASUREMENT_SERVICE,
    "00001809-0000-1000-8000-00805f9b34fb",
    "0000181a-0000-1000-8000-00805f9b34fb",
    "0000fff0-0000-1000-8000-00805f9b34fb",
    "0000ffe0-0000-1000-8000-00805f9b34fb",
    "00001800-0000-1000-8000-00805f9b34fb",
  ];
}

let initialized = false;
const connectedDevices = new Map<string, TestoProbe>();

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => { clearTimeout(timer); resolve(val); },
      (err) => { clearTimeout(timer); reject(err); },
    );
  });
}

export function identifyTestoModel(name: string): { model: string; label: string; fields: string[] } | null {
  if (!name) return null;
  const upper = name.toUpperCase();
  for (const [key, info] of Object.entries(TESTO_MODEL_PATTERNS)) {
    if (upper.includes(key.toUpperCase())) {
      return { model: key, ...info };
    }
  }
  if (upper.includes("TESTO")) {
    return { model: "smart", ...TESTO_MODEL_PATTERNS.smart };
  }
  if (upper.startsWith("NRDIC") || upper.startsWith("NORDIC")) {
    return { model: "smart", label: "Possible Testo Smart Probe (Nordic BLE)", fields: [] };
  }
  return null;
}

export async function initBle(): Promise<{ success: boolean; error?: string }> {
  if (initialized) return { success: true };
  try {
    const BleClient = await getBleClient();

    console.log("[BLE] Requesting BLE permissions...");
    try {
      await withTimeout(BleClient.requestPermissions(), 5000, "BLE requestPermissions");
      console.log("[BLE] Permissions granted");
    } catch (permErr: any) {
      console.warn("[BLE] requestPermissions error (continuing):", permErr?.message || permErr);
    }

    console.log("[BLE] Calling BleClient.initialize()...");
    try {
      await withTimeout(
        BleClient.initialize({ androidNeverForLocation: true }),
        8000,
        "BLE initialize"
      );
      initialized = true;
      console.log("[BLE] Initialize succeeded normally");
      return { success: true };
    } catch (timeoutErr: any) {
      if (timeoutErr?.message?.includes("timed out")) {
        console.warn("[BLE] Initialize timed out - proceeding anyway...");
        initialized = true;
        return { success: true };
      }
      throw timeoutErr;
    }
  } catch (err: any) {
    const msg = err?.message || err?.errorMessage || String(err);
    console.error("[BLE] Init failed:", msg, err);
    initialized = false;
    return { success: false, error: "Bluetooth initialization failed. Please check that Bluetooth is ON and that HVAC Pro has Bluetooth permission in Settings > Privacy & Security > Bluetooth." };
  }
}

export async function checkBluetoothEnabled(): Promise<boolean> {
  try {
    const BleClient = await getBleClient();
    console.log("[BLE] Calling BleClient.isEnabled()...");
    const enabled = await withTimeout(BleClient.isEnabled(), 3000, "BLE isEnabled");
    console.log("[BLE] isEnabled returned:", enabled);
    return enabled;
  } catch (err) {
    console.warn("[BLE] isEnabled check failed, assuming enabled:", err);
    return true;
  }
}

export async function scanForDevices(
  onDeviceFound: (probe: TestoProbe) => void,
  durationMs: number = 15000,
): Promise<void> {
  console.log("[BLE] scanForDevices called, duration:", durationMs);

  console.log("[BLE] Step 1: Initializing BLE...");
  const result = await initBle();
  console.log("[BLE] Step 1 result:", result.success, result.error || "");
  if (!result.success) throw new Error(result.error || "Bluetooth initialization failed");

  console.log("[BLE] Step 2: Checking Bluetooth enabled...");
  const enabled = await checkBluetoothEnabled();
  console.log("[BLE] Step 2 result: enabled =", enabled);
  if (!enabled) throw new Error("Bluetooth is turned off. Please enable Bluetooth in Settings.");

  const BleClient = await getBleClient();
  const seen = new Set<string>();

  console.log("[BLE] Step 3: Calling requestLEScan...");

  try {
    await withTimeout(
      BleClient.requestLEScan(
        { allowDuplicates: false },
        (scanResult) => {
          const device = scanResult.device;
          const name = device.name || scanResult.localName || "";

          if (seen.has(device.deviceId)) return;
          seen.add(device.deviceId);

          console.log(`[BLE] Found device: name="${name}" id=${device.deviceId} rssi=${scanResult.rssi}`);

          if (!name) return;

          const testoInfo = identifyTestoModel(name);

          const probe: TestoProbe = {
            deviceId: device.deviceId,
            name: name,
            model: testoInfo?.model || "unknown",
            rssi: scanResult.rssi || -100,
            connected: false,
            readings: {},
          };

          onDeviceFound(probe);
        },
      ),
      5000,
      "BLE requestLEScan"
    );
    console.log("[BLE] Step 3 complete: scan started successfully");
  } catch (err: any) {
    console.error("[BLE] Step 3 failed:", err?.message || err);
    throw new Error("BLE scan failed to start: " + (err?.message || String(err)));
  }

  setTimeout(async () => {
    try {
      await BleClient.stopLEScan();
      console.log(`[BLE] Scan complete, found ${seen.size} total devices`);
    } catch {}
  }, durationMs);
}

export async function stopScan(): Promise<void> {
  try {
    const BleClient = await getBleClient();
    await BleClient.stopLEScan();
    console.log("[BLE] Scan stopped manually");
  } catch (err) {
    console.warn("[BLE] Stop scan error (non-critical):", err);
  }
}

export async function connectToProbe(deviceId: string): Promise<boolean> {
  const BleClient = await getBleClient();
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      console.log(`[BLE] Connect attempt ${attempt}/2 to ${deviceId}...`);
      await withTimeout(
        BleClient.connect(deviceId, (disconnectedId) => {
          console.log(`[BLE] Device disconnected: ${disconnectedId}`);
          connectedDevices.delete(disconnectedId);
        }),
        30000,
        `BLE connect attempt ${attempt}`
      );
      console.log(`[BLE] Connected to ${deviceId} on attempt ${attempt}`);
      return true;
    } catch (err: any) {
      console.warn(`[BLE] Connect attempt ${attempt} failed:`, err?.message || err);
      if (attempt < 2) {
        console.log(`[BLE] Retrying in 2 seconds...`);
        await new Promise(r => setTimeout(r, 2000));
      }
    }
  }
  console.error(`[BLE] All connect attempts failed for ${deviceId}`);
  return false;
}

export async function disconnectProbe(deviceId: string): Promise<void> {
  try {
    const BleClient = await getBleClient();
    await BleClient.disconnect(deviceId);
    connectedDevices.delete(deviceId);
  } catch (err) {
    console.error(`[BLE] Disconnect failed for ${deviceId}:`, err);
  }
}

export async function discoverServices(deviceId: string): Promise<{ service: string; characteristics: string[] }[]> {
  try {
    const BleClient = await getBleClient();
    const services = await BleClient.getServices(deviceId);
    return services.map((s) => ({
      service: s.uuid,
      characteristics: s.characteristics.map((c) => c.uuid),
    }));
  } catch (err) {
    console.error(`[BLE] Service discovery failed for ${deviceId}:`, err);
    return [];
  }
}

export async function readCharacteristic(
  deviceId: string,
  serviceUUID: string,
  characteristicUUID: string,
): Promise<DataView | null> {
  try {
    const BleClient = await getBleClient();
    const result = await BleClient.read(deviceId, serviceUUID, characteristicUUID);
    return result;
  } catch (err) {
    console.error(`[BLE] Read failed:`, err);
    return null;
  }
}

export async function startNotifications(
  deviceId: string,
  serviceUUID: string,
  characteristicUUID: string,
  onData: (value: DataView) => void,
): Promise<void> {
  const BleClient = await getBleClient();
  await BleClient.startNotifications(deviceId, serviceUUID, characteristicUUID, onData);
}

export async function stopNotifications(
  deviceId: string,
  serviceUUID: string,
  characteristicUUID: string,
): Promise<void> {
  try {
    const BleClient = await getBleClient();
    await BleClient.stopNotifications(deviceId, serviceUUID, characteristicUUID);
  } catch {}
}

export function parseTemperatureValue(data: DataView): number | null {
  try {
    if (data.byteLength >= 4) {
      const raw = data.getInt32(0, true);
      return raw / 100;
    }
    if (data.byteLength >= 2) {
      const raw = data.getInt16(0, true);
      return raw / 100;
    }
    return null;
  } catch {
    return null;
  }
}

export function parsePressureValue(data: DataView): number | null {
  try {
    if (data.byteLength >= 4) {
      const raw = data.getUint32(0, true);
      return raw / 10;
    }
    if (data.byteLength >= 2) {
      const raw = data.getUint16(0, true);
      return raw / 10;
    }
    return null;
  } catch {
    return null;
  }
}

export function convertCtoF(celsius: number): number {
  return Math.round((celsius * 9 / 5 + 32) * 10) / 10;
}

export function convertBarToPsig(bar: number): number {
  return Math.round(bar * 14.5038 * 10) / 10;
}

export function convertPaToinH2O(pa: number): number {
  return Math.round(pa * 0.00401865 * 1000) / 1000;
}

export function isCapacitorNative(): boolean {
  return typeof (window as any).Capacitor !== "undefined" &&
    (window as any).Capacitor?.isNativePlatform?.() === true;
}

export function getConnectedDevices(): Map<string, TestoProbe> {
  return connectedDevices;
}

export interface TestoLiveData {
  [serialOrKey: string]: {
    DeviceId?: string;
    Serial?: string;
    Pressure?: string;
    Temperature?: string;
    Humidity?: string;
    AirTemperature?: string;
    DewPointTemperature?: string;
    WetBulbTemperature?: string;
    AbsHumidity?: string;
    Velocity?: string;
    [key: string]: string | undefined;
  } | string;
}

const TESTO_SMART_API = "http://localhost:54000";
const TESTO_SMART_API_ALT = "http://127.0.0.1:54000";

async function nativeHttpGet(url: string): Promise<any | null> {
  try {
    const { CapacitorHttp } = await import("@capacitor/core");
    const response = await CapacitorHttp.get({
      url,
      connectTimeout: 3000,
      readTimeout: 3000,
      headers: { "Accept": "application/json" },
    });
    if (response.status >= 200 && response.status < 300) {
      return typeof response.data === "string" ? JSON.parse(response.data) : response.data;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchTestoLiveData(): Promise<TestoLiveData | null> {
  if (isCapacitorNative()) {
    console.log("[Testo API] Trying native HTTP to localhost:54000...");
    let data = await nativeHttpGet(`${TESTO_SMART_API}/api/data/live`);
    if (!data) {
      console.log("[Testo API] Trying 127.0.0.1:54000...");
      data = await nativeHttpGet(`${TESTO_SMART_API_ALT}/api/data/live`);
    }
    if (data) {
      console.log("[Testo API] Live data:", JSON.stringify(data));
      return data as TestoLiveData;
    }
    console.log("[Testo API] Native HTTP failed - Testo Smart app may not be running or API not available on iOS");
    return null;
  }

  try {
    const response = await fetch(`${TESTO_SMART_API}/api/data/live`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    console.log("[Testo API] Live data:", JSON.stringify(data));
    return data as TestoLiveData;
  } catch (err: any) {
    console.log("[Testo API] Not available:", err?.message?.substring(0, 60) || "connection failed");
    return null;
  }
}

export function parseTestoLiveReadings(data: TestoLiveData): {
  probes: Array<{
    serial: string;
    model: string;
    label: string;
    readings: Record<string, number | string>;
    fields: string[];
  }>;
} {
  const probes: Array<{
    serial: string;
    model: string;
    label: string;
    readings: Record<string, number | string>;
    fields: string[];
  }> = [];

  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "string" || key === "AppVersion") continue;
    const entry = value as Record<string, string | undefined>;
    const deviceId = entry.DeviceId || "";
    const serial = entry.Serial || key;

    const testoInfo = identifyTestoModel(deviceId) || identifyTestoModel(serial);
    const model = testoInfo?.model || "unknown";
    const label = testoInfo?.label || deviceId || "Testo Probe";
    const fields = testoInfo?.fields || [];

    const readings: Record<string, number | string> = {};
    for (const [rKey, rVal] of Object.entries(entry)) {
      if (!rVal || rKey === "DeviceId" || rKey === "Serial") continue;
      const numMatch = rVal.match(/^([-\d.,]+)/);
      if (numMatch) {
        const numStr = numMatch[1].replace(",", ".");
        const num = parseFloat(numStr);
        if (!isNaN(num)) {
          readings[rKey] = num;
          readings[`${rKey}_unit`] = rVal.replace(numMatch[1], "").trim();
          readings[`${rKey}_display`] = rVal;
        }
      } else {
        readings[rKey] = rVal;
      }
    }

    probes.push({ serial, model, label, readings, fields });
  }

  return { probes };
}

function findReading(readings: Record<string, number | string>, ...patterns: string[]): { value: number; unitKey: string } | null {
  for (const pattern of patterns) {
    const lowerPattern = pattern.toLowerCase();
    for (const [key, val] of Object.entries(readings)) {
      if (typeof val === "number" && key.toLowerCase().includes(lowerPattern) && !key.endsWith("_unit") && !key.endsWith("_display")) {
        return { value: val, unitKey: `${key}_unit` };
      }
    }
  }
  return null;
}

function getUnit(readings: Record<string, number | string>, unitKey: string): string {
  return String(readings[unitKey] || "").toLowerCase();
}

export function mapTestoReadingsToFields(
  readings: Record<string, number | string>,
  model: string,
): Record<string, number> {
  const mapped: Record<string, number> = {};

  console.log("[Testo Map] Raw readings:", JSON.stringify(readings));
  console.log("[Testo Map] Model:", model);

  const pressure = findReading(readings, "pressure");
  if (pressure) {
    const unit = getUnit(readings, pressure.unitKey);
    let psi = pressure.value;
    if (unit.includes("bar")) psi = convertBarToPsig(pressure.value);
    else if (unit.includes("kpa")) psi = pressure.value * 0.145038;
    else if (unit.includes("mpa")) psi = pressure.value * 145.038;
    psi = Math.round(psi * 10) / 10;

    if (["549", "550", "557", "552", "570"].includes(model)) {
      mapped.lowPressure = psi;
    } else {
      mapped.lowPressure = psi;
    }
  }

  const allTemps: Array<{ key: string; value: number; unit: string }> = [];
  for (const [key, val] of Object.entries(readings)) {
    if (typeof val === "number" && !key.endsWith("_unit") && !key.endsWith("_display")) {
      const lk = key.toLowerCase();
      if (lk.includes("temp") || lk.includes("temperature")) {
        allTemps.push({ key, value: val, unit: getUnit(readings, `${key}_unit`) });
      }
    }
  }

  for (const t of allTemps) {
    const lk = t.key.toLowerCase();
    let fahrenheit = t.value;
    if (t.unit.includes("°c") || t.unit === "c") fahrenheit = convertCtoF(t.value);
    fahrenheit = Math.round(fahrenheit * 10) / 10;

    if (lk.includes("suction") || lk.includes("suctionline")) {
      mapped.suctionLineTemp = fahrenheit;
    } else if (lk.includes("liquid") || lk.includes("liquidline")) {
      mapped.liquidLineTemp = fahrenheit;
    } else if (lk.includes("discharge")) {
      mapped.dischargeLineTemp = fahrenheit;
    } else if (lk.includes("return") || lk.includes("indoor") || lk.includes("room")) {
      mapped.returnTemp = fahrenheit;
    } else if (lk.includes("supply") || lk.includes("vent")) {
      mapped.supplyTemp = fahrenheit;
    } else if (lk.includes("outdoor") || lk.includes("ambient") || lk.includes("air")) {
      mapped.outdoorAirTemp = fahrenheit;
    } else if (lk.includes("t115") || lk.includes("115i")) {
      if (!mapped.suctionLineTemp) mapped.suctionLineTemp = fahrenheit;
    } else if (lk.includes("t549") || lk.includes("549i")) {
      // 549i temp comes with pressure, skip as a standalone temp
    } else {
      if (!mapped.suctionLineTemp) mapped.suctionLineTemp = fahrenheit;
    }
  }

  const airTemp = findReading(readings, "airtemperature", "ambienttemp", "ambient");
  if (airTemp && !mapped.outdoorAirTemp) {
    const unit = getUnit(readings, airTemp.unitKey);
    let fahrenheit = airTemp.value;
    if (unit.includes("°c") || unit === "c") fahrenheit = convertCtoF(airTemp.value);
    mapped.outdoorAirTemp = Math.round(fahrenheit * 10) / 10;
  }

  const humidity = findReading(readings, "humidity", "rh");
  if (humidity) {
    mapped.weatherHumidity = Math.round(humidity.value * 10) / 10;
  }

  const dewPoint = findReading(readings, "dewpoint");
  if (dewPoint) {
    const unit = getUnit(readings, dewPoint.unitKey);
    let fahrenheit = dewPoint.value;
    if (unit.includes("°c") || unit === "c") fahrenheit = convertCtoF(dewPoint.value);
    mapped.dewPoint = Math.round(fahrenheit * 10) / 10;
  }

  const velocity = findReading(readings, "velocity", "airspeed", "windspeed");
  if (velocity) {
    mapped.airflowCFM = Math.round(velocity.value * 10) / 10;
  }

  console.log("[Testo Map] Mapped fields:", JSON.stringify(mapped));
  return mapped;
}
