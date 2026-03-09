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
  "558": { label: "558 - Digital Manifold with Bluetooth", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp", "superheat", "subcooling"] },
  "552": { label: "552 - Digital Manifold", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp", "superheat", "subcooling"] },
  "570": { label: "570 - Digital Manifold Set", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp", "superheat", "subcooling"] },
  "115": { label: "115i - Clamp Thermometer", fields: ["suctionLineTemp", "liquidLineTemp", "dischargeLineTemp"] },
  "905": { label: "905i - Thermometer", fields: ["outdoorAirTemp"] },
  "605": { label: "605i - Thermo-Hygrometer", fields: ["returnTemp", "returnRh", "supplyTemp", "supplyRh", "outdoorAirTemp", "weatherHumidity"] },
  "610": { label: "610 - Thermo-Hygrometer", fields: ["returnTemp", "returnRh", "supplyTemp", "supplyRh", "outdoorAirTemp", "weatherHumidity"] },
  "635": { label: "635 - Thermo-Hygrometer", fields: ["returnTemp", "returnRh", "supplyTemp", "supplyRh", "outdoorAirTemp", "weatherHumidity"] },
  "510": { label: "510i - Differential Pressure", fields: ["totalExternalStaticPressure"] },
  "512": { label: "512 - Differential Pressure", fields: ["totalExternalStaticPressure"] },
  "405": { label: "405i - Hot Wire Anemometer", fields: ["returnTemp", "airVelocityFpm"] },
  "410": { label: "410i - Vane Anemometer", fields: ["returnTemp", "airVelocityFpm"] },
  "416": { label: "416 - Vane Anemometer", fields: ["returnTemp", "airVelocityFpm"] },
  "417": { label: "417 - Vane Anemometer", fields: ["returnTemp", "airVelocityFpm"] },
  "420": { label: "420 - IAQ Anemometer", fields: ["returnTemp", "airVelocityFpm", "weatherHumidity"] },
  "440": { label: "440 - Air Velocity/IAQ", fields: ["returnTemp", "airVelocityFpm", "weatherHumidity", "totalExternalStaticPressure"] },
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

    console.log(`[Testo Parse] ${label} (${model}) keys:`, Object.keys(readings).filter(k => !k.endsWith("_unit") && !k.endsWith("_display")).join(", "));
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

function findReadingExcluding(readings: Record<string, number | string>, excludePatterns: string[], ...patterns: string[]): { value: number; unitKey: string } | null {
  for (const pattern of patterns) {
    const lowerPattern = pattern.toLowerCase();
    for (const [key, val] of Object.entries(readings)) {
      if (typeof val === "number" && key.toLowerCase().includes(lowerPattern) && !key.endsWith("_unit") && !key.endsWith("_display")) {
        const lk = key.toLowerCase();
        if (excludePatterns.some(ep => lk.includes(ep.toLowerCase()))) continue;
        return { value: val, unitKey: `${key}_unit` };
      }
    }
  }
  return null;
}

function findAllReadings(readings: Record<string, number | string>, ...patterns: string[]): { value: number; unitKey: string; key: string }[] {
  const results: { value: number; unitKey: string; key: string }[] = [];
  const seen = new Set<string>();
  for (const pattern of patterns) {
    const lowerPattern = pattern.toLowerCase();
    for (const [key, val] of Object.entries(readings)) {
      if (typeof val === "number" && key.toLowerCase().includes(lowerPattern) && !key.endsWith("_unit") && !key.endsWith("_display") && !seen.has(key)) {
        results.push({ value: val, unitKey: `${key}_unit`, key });
        seen.add(key);
      }
    }
  }
  return results;
}

function getUnit(readings: Record<string, number | string>, unitKey: string): string {
  return String(readings[unitKey] || "").toLowerCase();
}

export type ProbeAssignment = "suctionLineTemp" | "liquidLineTemp" | "dischargeLineTemp" | "returnTemp" | "supplyTemp" | "outdoorAirTemp" | "lowPressure" | "highPressure" | "auto";

export const PROBE_ASSIGNMENT_LABELS: Record<ProbeAssignment, string> = {
  auto: "Auto-Detect",
  suctionLineTemp: "Suction Line Temp",
  liquidLineTemp: "Liquid Line Temp",
  dischargeLineTemp: "Discharge Line Temp",
  returnTemp: "Return Air Temp",
  supplyTemp: "Supply Air Temp",
  outdoorAirTemp: "Outdoor Air Temp",
  lowPressure: "Low Side Pressure",
  highPressure: "High Side Pressure",
};

export function mapTestoReadingsToFields(
  readings: Record<string, number | string>,
  model: string,
  assignment?: ProbeAssignment,
): Record<string, number> {
  const mapped: Record<string, number> = {};

  const allPressures = findAllReadings(readings, "pressure", "differentialpressure", "staticpressure");
  const isManifold = ["549", "550", "557", "558", "552", "570"].some(m => model.includes(m));
  const isDiffPressure = ["510", "512"].some(m => model.includes(m));

  const hasDiffPressureUnit = allPressures.length >= 1 && (() => {
    const unit = getUnit(readings, allPressures[0].unitKey).toLowerCase();
    return unit.includes("pa") || unit.includes("mbar") || unit.includes("inh") || unit.includes("inwc") || unit.includes("in.wc") || unit.includes("iwg") || unit.includes("\"wc");
  })();
  const hasDiffPressureKey = allPressures.some(p => {
    const lk = p.key.toLowerCase();
    return lk.includes("differential") || lk.includes("static") || lk.includes("dp");
  });
  const effectiveDiffPressure = isDiffPressure || (!isManifold && (hasDiffPressureUnit || hasDiffPressureKey));

  function convertToinH2O(value: number, unitStr: string): number {
    const u = unitStr.toLowerCase();
    if (u.includes("hpa")) return Math.round(value * 100 * 0.00401865 * 1000) / 1000;
    if (u === "pa" || (u.includes("pa") && !u.includes("hpa") && !u.includes("mpa") && !u.includes("kpa"))) return Math.round(value * 0.00401865 * 1000) / 1000;
    if (u.includes("mbar")) return Math.round(value * 0.401865 * 1000) / 1000;
    if (u.includes("kpa")) return Math.round(value * 1000 * 0.00401865 * 1000) / 1000;
    return Math.round(value * 1000) / 1000;
  }

  if (effectiveDiffPressure && allPressures.length >= 1) {
    const pressure = allPressures[0];
    const unit = getUnit(readings, pressure.unitKey);
    mapped.totalExternalStaticPressure = convertToinH2O(pressure.value, unit);
  } else if (allPressures.length >= 2 && isManifold) {
    const pressures = allPressures.map(p => {
      const unit = getUnit(readings, p.unitKey);
      let psi = p.value;
      if (unit.includes("bar")) psi = convertBarToPsig(p.value);
      else if (unit.includes("kpa")) psi = p.value * 0.145038;
      else if (unit.includes("mpa")) psi = p.value * 145.038;
      return { psi: Math.round(psi * 10) / 10, key: p.key };
    });

    let lowAssigned = false;
    let highAssigned = false;
    for (const p of pressures) {
      const lk = p.key.toLowerCase();
      if (!lowAssigned && (lk.includes("low") || lk.includes("lp") || lk.includes("suction"))) {
        mapped.lowPressure = p.psi;
        lowAssigned = true;
      } else if (!highAssigned && (lk.includes("high") || lk.includes("hp") || lk.includes("discharge") || lk.includes("condensat"))) {
        mapped.highPressure = p.psi;
        highAssigned = true;
      }
    }
    if (!lowAssigned || !highAssigned) {
      const sorted = pressures.sort((a, b) => a.psi - b.psi);
      if (!lowAssigned) mapped.lowPressure = sorted[0].psi;
      if (!highAssigned) mapped.highPressure = sorted[sorted.length - 1].psi;
    }
  } else if (allPressures.length === 1 && isManifold) {
    const pressure = allPressures[0];
    const unit = getUnit(readings, pressure.unitKey);
    let psi = pressure.value;
    if (unit.includes("bar")) psi = convertBarToPsig(pressure.value);
    else if (unit.includes("kpa")) psi = pressure.value * 0.145038;
    else if (unit.includes("mpa")) psi = pressure.value * 145.038;
    psi = Math.round(psi * 10) / 10;

    if (assignment === "highPressure") {
      mapped.highPressure = psi;
    } else {
      mapped.lowPressure = psi;
    }
  }

  const allTemps = findAllReadings(readings, "temperature", "temp", "linetemperature");

  if (allTemps.length >= 2 && isManifold) {
    for (const tempR of allTemps) {
      const lk = tempR.key.toLowerCase();
      if (lk.includes("superheat") || lk.includes("subcool") || lk.includes("evaporat") || lk.includes("condensat")) continue;

      const unit = getUnit(readings, tempR.unitKey);
      let fahrenheit = tempR.value;
      if (unit.includes("°c") || unit === "c") fahrenheit = convertCtoF(tempR.value);
      fahrenheit = Math.round(fahrenheit * 10) / 10;

      if (lk.includes("suction") || lk === "temperaturelow") {
        mapped.suctionLineTemp = fahrenheit;
      } else if (lk.includes("liquid") || lk === "temperaturehigh" || lk.includes("discharge")) {
        mapped.liquidLineTemp = fahrenheit;
      } else if (lk.includes("low")) {
        mapped.suctionLineTemp = fahrenheit;
      } else if (lk.includes("high")) {
        mapped.liquidLineTemp = fahrenheit;
      } else if (!mapped.suctionLineTemp) {
        mapped.suctionLineTemp = fahrenheit;
      } else if (!mapped.liquidLineTemp) {
        mapped.liquidLineTemp = fahrenheit;
      }
    }
  } else if (allTemps.length >= 1) {
    const tempReading = allTemps[0];
    const unit = getUnit(readings, tempReading.unitKey);
    let fahrenheit = tempReading.value;
    if (unit.includes("°c") || unit === "c") fahrenheit = convertCtoF(tempReading.value);
    fahrenheit = Math.round(fahrenheit * 10) / 10;

    const isHygro = ["605", "610", "635"].some(m => model.includes(m));
    const isAnemo = ["405", "410", "416", "417", "440", "420"].some(m => model.includes(m));
    if (assignment && assignment !== "auto" && !assignment.includes("Pressure")) {
      mapped[assignment] = fahrenheit;
    } else if (isHygro || isAnemo) {
      mapped.returnTemp = fahrenheit;
    } else {
      const lk = tempReading.key.toLowerCase();
      if (lk.includes("suction")) mapped.suctionLineTemp = fahrenheit;
      else if (lk.includes("liquid")) mapped.liquidLineTemp = fahrenheit;
      else if (lk.includes("discharge")) mapped.dischargeLineTemp = fahrenheit;
      else if (lk.includes("return") || lk.includes("indoor")) mapped.returnTemp = fahrenheit;
      else if (lk.includes("supply") || lk.includes("vent")) mapped.supplyTemp = fahrenheit;
      else if (lk.includes("outdoor") || lk.includes("ambient") || lk.includes("air")) mapped.outdoorAirTemp = fahrenheit;
      else mapped.suctionLineTemp = fahrenheit;
    }
  }

  const humidity = findReadingExcluding(readings, ["abs"], "relativehumidity", "humidity", "rh");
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
    mapped.airVelocityFpm = Math.round(velocity.value * 10) / 10;
  }

  if (isManifold) {
    const sh = findReading(readings, "superheat", "superheating", "sh_value", "ueh");
    if (sh) {
      const unit = getUnit(readings, sh.unitKey);
      let val = sh.value;
      if (unit.includes("°c") || unit.includes("k")) val = val * 9 / 5;
      mapped.superheat = Math.round(val * 10) / 10;
    }
    const sc = findReading(readings, "subcool", "subcooling", "sc_value", "uek");
    if (sc) {
      const unit = getUnit(readings, sc.unitKey);
      let val = sc.value;
      if (unit.includes("°c") || unit.includes("k")) val = val * 9 / 5;
      mapped.subcooling = Math.round(val * 10) / 10;
    }

    const evapTemp = findReading(readings, "evaporating", "evaptemp", "lowsat", "saturationlow", "saturationtemperaturelow", "toh_sat", "to_sat");
    if (evapTemp) {
      const unit = getUnit(readings, evapTemp.unitKey);
      let fahrenheit = evapTemp.value;
      if (unit.includes("°c") || unit === "c") fahrenheit = convertCtoF(evapTemp.value);
      mapped.evaporatingTemp = Math.round(fahrenheit * 10) / 10;
    }
    const condTemp = findReading(readings, "condensating", "condensing", "condtemp", "highsat", "saturationhigh", "saturationtemperaturehigh", "tcu_sat", "tc_sat");
    if (condTemp) {
      const unit = getUnit(readings, condTemp.unitKey);
      let fahrenheit = condTemp.value;
      if (unit.includes("°c") || unit === "c") fahrenheit = convertCtoF(condTemp.value);
      mapped.condensingTemp = Math.round(fahrenheit * 10) / 10;
    }
  }

  if (isManifold) {
    console.log(`[Testo Map] Manifold ${model} mapped:`, JSON.stringify(mapped));
  }

  return mapped;
}
