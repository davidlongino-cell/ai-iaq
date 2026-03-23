import { Capacitor } from "@capacitor/core";

export interface FieldpieceProbe {
  deviceId: string;
  name: string;
  model: string;
  label: string;
  rssi: number;
  connected: boolean;
  readings: Record<string, number | string>;
  fields: string[];
  services?: { service: string; characteristics: string[] }[];
}

export const FIELDPIECE_MODEL_PATTERNS: Record<string, { label: string; fields: string[]; category: string }> = {
  "SMAN480":  { label: "SMAN480 - Wireless 4-Port Manifold", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp", "superheat", "subcooling"], category: "manifold" },
  "SMAN460":  { label: "SMAN460 - Wireless 4-Port Manifold", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp", "superheat", "subcooling"], category: "manifold" },
  "SMAN380":  { label: "SMAN380 - Wireless 3-Port Manifold", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp", "superheat", "subcooling"], category: "manifold" },
  "SMAN360":  { label: "SMAN360 - Wireless 3-Port Manifold", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp", "superheat", "subcooling"], category: "manifold" },
  "SMAN4":    { label: "SMAN4 - Digital Manifold", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp", "superheat", "subcooling"], category: "manifold" },
  "SMAN3":    { label: "SMAN3 - Digital Manifold", fields: ["lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp", "superheat", "subcooling"], category: "manifold" },
  "SDP2":     { label: "SDP2 - Dual-Port Differential Pressure", fields: ["totalExternalStaticPressure"], category: "pressure" },
  "SDMN6":    { label: "SDMN6 - Dual-Port Manometer", fields: ["totalExternalStaticPressure"], category: "pressure" },
  "SRP2":     { label: "SRP2 - Dual-Input Pressure", fields: ["lowPressure", "highPressure"], category: "pressure" },
  "SRP2C":    { label: "SRP2C - Wireless Pressure Probe", fields: ["lowPressure", "highPressure"], category: "pressure" },
  "SDT2":     { label: "SDT2 - Dual-Temp Wireless", fields: ["suctionLineTemp", "liquidLineTemp"], category: "temperature" },
  "SDT1":     { label: "SDT1 - Single Temp Probe", fields: ["suctionLineTemp"], category: "temperature" },
  "SMDK7":    { label: "SMDK7 - Dual-Temp Kit", fields: ["suctionLineTemp", "liquidLineTemp"], category: "temperature" },
  "SPK1":     { label: "SPK1 - Pipe Clamp Temp", fields: ["suctionLineTemp"], category: "temperature" },
  "SPK2":     { label: "SPK2 - Dual Pipe Clamp", fields: ["suctionLineTemp", "liquidLineTemp"], category: "temperature" },
  "SAX5":     { label: "SAX5 - Wireless Psychrometer", fields: ["returnTemp", "returnRh", "supplyTemp", "supplyRh"], category: "psychrometer" },
  "SAX3":     { label: "SAX3 - Psychrometer Accessory", fields: ["returnTemp", "returnRh"], category: "psychrometer" },
  "STA2":     { label: "STA2 - In-Duct Anemometer", fields: ["returnTemp", "airVelocityFpm"], category: "anemometer" },
  "STA1":     { label: "STA1 - Hot Wire Anemometer", fields: ["returnTemp", "airVelocityFpm"], category: "anemometer" },
  "SCM4":     { label: "SCM4 - Dual-Port CO Monitor", fields: [], category: "co" },
  "SC76":     { label: "SC76 - Clamp Meter", fields: ["condenserAmperage"], category: "electrical" },
  "SC680":    { label: "SC680 - Wireless Clamp Meter", fields: ["condenserAmperage"], category: "electrical" },
  "SC480":    { label: "SC480 - Wireless Clamp Meter", fields: ["condenserAmperage"], category: "electrical" },
  "SC260":    { label: "SC260 - Compact Clamp Meter", fields: ["condenserAmperage"], category: "electrical" },
  "HVAC":     { label: "Fieldpiece HVAC Probe", fields: [], category: "unknown" },
  "FLDPC":    { label: "Fieldpiece Probe", fields: [], category: "unknown" },
  "Fieldpiece": { label: "Fieldpiece Probe", fields: [], category: "unknown" },
  "JL3":      { label: "JL3 - Job Link Transmitter", fields: [], category: "transmitter" },
  "JL2":      { label: "JL2 - Job Link Transmitter", fields: [], category: "transmitter" },
};

const FP_CUSTOM_SERVICE_UUIDS = [
  "0000fff0-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "0000ffa0-0000-1000-8000-00805f9b34fb",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
];

const GENERIC_SERVICES = [
  "00001809-0000-1000-8000-00805f9b34fb",
  "0000181a-0000-1000-8000-00805f9b34fb",
  "00001800-0000-1000-8000-00805f9b34fb",
  "00001801-0000-1000-8000-00805f9b34fb",
];

async function getBleClient() {
  const pkg = ["@", "capacitor-community", "/", "bluetooth-le"].join("");
  const mod = await import(/* @vite-ignore */ pkg);
  return mod.BleClient || mod.default?.BleClient;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => { clearTimeout(timer); resolve(val); },
      (err) => { clearTimeout(timer); reject(err); },
    );
  });
}

let initialized = false;
const connectedDevices = new Map<string, FieldpieceProbe>();
const activeNotifications = new Map<string, { service: string; characteristic: string }[]>();

export function identifyFieldpieceModel(name: string): { model: string; label: string; fields: string[]; category: string } | null {
  if (!name) return null;
  const upper = name.toUpperCase().replace(/[\s\-_]/g, "");

  for (const [key, info] of Object.entries(FIELDPIECE_MODEL_PATTERNS)) {
    if (upper.includes(key.toUpperCase())) {
      return { model: key, ...info };
    }
  }

  if (upper.includes("FIELDPIECE") || upper.includes("FLDPC") || upper.includes("FP_") || upper.includes("FP-")) {
    return { model: "Fieldpiece", label: "Fieldpiece Probe", fields: [], category: "unknown" };
  }

  return null;
}

export function isFieldpieceDevice(name: string): boolean {
  return identifyFieldpieceModel(name) !== null;
}

export async function initBle(): Promise<{ success: boolean; error?: string }> {
  if (initialized) return { success: true };
  try {
    const BleClient = await getBleClient();
    try {
      await withTimeout(BleClient.requestPermissions(), 5000, "BLE requestPermissions");
    } catch (permErr: any) {
      console.warn("[Fieldpiece BLE] requestPermissions warning:", permErr?.message || permErr);
    }

    try {
      await withTimeout(
        BleClient.initialize({ androidNeverForLocation: true }),
        8000,
        "BLE initialize"
      );
      initialized = true;
      return { success: true };
    } catch (timeoutErr: any) {
      if (timeoutErr?.message?.includes("timed out")) {
        initialized = true;
        return { success: true };
      }
      throw timeoutErr;
    }
  } catch (err: any) {
    const msg = err?.message || String(err);
    console.error("[Fieldpiece BLE] Init failed:", msg);
    initialized = false;
    return { success: false, error: "Bluetooth initialization failed. Please check that Bluetooth is ON and permissions are granted." };
  }
}

export async function scanForFieldpieceDevices(
  onDeviceFound: (probe: FieldpieceProbe) => void,
  durationMs: number = 15000,
): Promise<void> {
  const result = await initBle();
  if (!result.success) throw new Error(result.error || "Bluetooth initialization failed");

  const BleClient = await getBleClient();
  const seen = new Set<string>();

  console.log("[Fieldpiece BLE] Starting scan...");

  try {
    await withTimeout(
      BleClient.requestLEScan(
        { allowDuplicates: false },
        (scanResult) => {
          const device = scanResult.device;
          const name = device.name || scanResult.localName || "";

          if (seen.has(device.deviceId)) return;
          seen.add(device.deviceId);

          if (!name) return;

          const fpInfo = identifyFieldpieceModel(name);
          if (!fpInfo) return;

          console.log(`[Fieldpiece BLE] Found: "${name}" id=${device.deviceId} rssi=${scanResult.rssi} → ${fpInfo.label}`);

          const probe: FieldpieceProbe = {
            deviceId: device.deviceId,
            name,
            model: fpInfo.model,
            label: fpInfo.label,
            rssi: scanResult.rssi || -100,
            connected: false,
            readings: {},
            fields: fpInfo.fields,
          };

          onDeviceFound(probe);
        },
      ),
      5000,
      "BLE requestLEScan"
    );
    console.log("[Fieldpiece BLE] Scan started");
  } catch (err: any) {
    console.error("[Fieldpiece BLE] Scan start failed:", err?.message || err);
    throw new Error("BLE scan failed: " + (err?.message || String(err)));
  }

  setTimeout(async () => {
    try {
      await BleClient.stopLEScan();
      console.log(`[Fieldpiece BLE] Scan complete, found ${seen.size} devices`);
    } catch {}
  }, durationMs);
}

export async function stopScan(): Promise<void> {
  try {
    const BleClient = await getBleClient();
    await BleClient.stopLEScan();
  } catch {}
}

export async function connectToProbe(deviceId: string): Promise<boolean> {
  const BleClient = await getBleClient();
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      console.log(`[Fieldpiece BLE] Connect attempt ${attempt}/2 to ${deviceId}...`);
      await withTimeout(
        BleClient.connect(deviceId, (disconnectedId) => {
          console.log(`[Fieldpiece BLE] Disconnected: ${disconnectedId}`);
          connectedDevices.delete(disconnectedId);
          cleanupNotifications(disconnectedId);
        }),
        30000,
        `BLE connect attempt ${attempt}`
      );
      console.log(`[Fieldpiece BLE] Connected to ${deviceId}`);
      return true;
    } catch (err: any) {
      console.warn(`[Fieldpiece BLE] Attempt ${attempt} failed:`, err?.message || err);
      if (attempt < 2) await new Promise(r => setTimeout(r, 2000));
    }
  }
  return false;
}

export async function disconnectProbe(deviceId: string): Promise<void> {
  await cleanupNotifications(deviceId);
  try {
    const BleClient = await getBleClient();
    await BleClient.disconnect(deviceId);
    connectedDevices.delete(deviceId);
  } catch (err) {
    console.error(`[Fieldpiece BLE] Disconnect failed:`, err);
  }
}

async function cleanupNotifications(deviceId: string): Promise<void> {
  const notifs = activeNotifications.get(deviceId) || [];
  const BleClient = await getBleClient();
  for (const n of notifs) {
    try {
      await BleClient.stopNotifications(deviceId, n.service, n.characteristic);
    } catch {}
  }
  activeNotifications.delete(deviceId);
}

export async function discoverServices(deviceId: string): Promise<{ service: string; characteristics: string[] }[]> {
  try {
    const BleClient = await getBleClient();
    const services = await BleClient.getServices(deviceId);
    const result = services.map(s => ({
      service: s.uuid,
      characteristics: s.characteristics.map(c => c.uuid),
    }));
    console.log(`[Fieldpiece BLE] ${deviceId} services:`, result.map(s => `${s.service} (${s.characteristics.length} chars)`).join(", "));
    return result;
  } catch (err) {
    console.error(`[Fieldpiece BLE] Service discovery failed:`, err);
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
    return await BleClient.read(deviceId, serviceUUID, characteristicUUID);
  } catch {
    return null;
  }
}

export async function startNotifications(
  deviceId: string,
  serviceUUID: string,
  characteristicUUID: string,
  onData: (value: DataView) => void,
): Promise<boolean> {
  try {
    const BleClient = await getBleClient();
    await BleClient.startNotifications(deviceId, serviceUUID, characteristicUUID, onData);
    const existing = activeNotifications.get(deviceId) || [];
    existing.push({ service: serviceUUID, characteristic: characteristicUUID });
    activeNotifications.set(deviceId, existing);
    return true;
  } catch (err) {
    console.warn(`[Fieldpiece BLE] startNotifications failed for ${characteristicUUID}:`, err);
    return false;
  }
}

function parseFloat32LE(dv: DataView, offset: number): number | null {
  try {
    if (dv.byteLength >= offset + 4) return Math.round(dv.getFloat32(offset, true) * 100) / 100;
    return null;
  } catch { return null; }
}

function parseInt16LE(dv: DataView, offset: number): number | null {
  try {
    if (dv.byteLength >= offset + 2) return dv.getInt16(offset, true);
    return null;
  } catch { return null; }
}

function parseInt32LE(dv: DataView, offset: number): number | null {
  try {
    if (dv.byteLength >= offset + 4) return dv.getInt32(offset, true);
    return null;
  } catch { return null; }
}

function dvToHex(dv: DataView, maxBytes?: number): string {
  const len = maxBytes ? Math.min(dv.byteLength, maxBytes) : dv.byteLength;
  const hex: string[] = [];
  for (let i = 0; i < len; i++) {
    hex.push(dv.getUint8(i).toString(16).padStart(2, "0"));
  }
  return hex.join(" ");
}

function dvToAscii(dv: DataView): string {
  let s = "";
  for (let i = 0; i < dv.byteLength; i++) {
    const b = dv.getUint8(i);
    s += (b >= 32 && b <= 126) ? String.fromCharCode(b) : ".";
  }
  return s;
}

function dvAllInterpretations(dv: DataView): Record<string, any> {
  const interp: Record<string, any> = {};
  const len = dv.byteLength;

  if (len >= 1) interp.u8_0 = dv.getUint8(0);
  if (len >= 2) {
    interp.i16le_0 = dv.getInt16(0, true);
    interp.u16le_0 = dv.getUint16(0, true);
    interp.i16be_0 = dv.getInt16(0, false);
    interp.u16be_0 = dv.getUint16(0, false);
    interp["i16le/10"] = dv.getInt16(0, true) / 10;
    interp["i16le/100"] = dv.getInt16(0, true) / 100;
  }
  if (len >= 4) {
    interp.i32le_0 = dv.getInt32(0, true);
    interp.f32le_0 = Math.round(dv.getFloat32(0, true) * 1000) / 1000;
    interp.f32be_0 = Math.round(dv.getFloat32(0, false) * 1000) / 1000;
    interp["i32le/10"] = dv.getInt32(0, true) / 10;
    interp["i32le/100"] = dv.getInt32(0, true) / 100;
  }
  if (len >= 8) {
    interp.f32le_4 = Math.round(dv.getFloat32(4, true) * 1000) / 1000;
    interp.f64le_0 = Math.round(dv.getFloat64(0, true) * 1000) / 1000;
  }
  if (len >= 12) {
    interp.f32le_8 = Math.round(dv.getFloat32(8, true) * 1000) / 1000;
  }
  if (len >= 16) {
    interp.f32le_12 = Math.round(dv.getFloat32(12, true) * 1000) / 1000;
  }

  for (let offset = 0; offset + 2 <= len && offset < 20; offset += 2) {
    const val = dv.getInt16(offset, true) / 10;
    if (val >= -50 && val <= 999) {
      interp[`i16le/${offset}/div10`] = val;
    }
  }

  return interp;
}

const rawDataLog: Array<{
  timestamp: number;
  deviceId: string;
  deviceName: string;
  service: string;
  characteristic: string;
  category: string;
  byteLength: number;
  hex: string;
  ascii: string;
  interpretations: Record<string, any>;
}> = [];

export function getRawDataLog() { return rawDataLog; }
export function clearRawDataLog() { rawDataLog.length = 0; }

export function parseFieldpieceData(
  data: DataView,
  category: string,
  deviceId?: string,
  deviceName?: string,
  serviceUUID?: string,
  charUUID?: string,
): Record<string, number> {
  const readings: Record<string, number> = {};
  const len = data.byteLength;
  const hex = dvToHex(data);
  const ascii = dvToAscii(data);
  const interp = dvAllInterpretations(data);

  const logEntry = {
    timestamp: Date.now(),
    deviceId: deviceId || "?",
    deviceName: deviceName || "?",
    service: serviceUUID || "?",
    characteristic: charUUID || "?",
    category,
    byteLength: len,
    hex,
    ascii,
    interpretations: interp,
  };
  rawDataLog.push(logEntry);
  if (rawDataLog.length > 500) rawDataLog.splice(0, rawDataLog.length - 500);

  console.log(
    `[FP RAW] ${deviceName || "?"} | svc=${serviceUUID?.substring(0, 8)} char=${charUUID?.substring(0, 8)} | ${len}B | hex: ${hex} | ascii: "${ascii}"` +
    `\n  interp: ${JSON.stringify(interp)}`
  );

  if (len >= 2) {
    const raw16 = parseInt16LE(data, 0);
    if (raw16 !== null) {
      if (category === "manifold" || category === "pressure") {
        const psi = raw16 / 10;
        if (psi >= -14.7 && psi <= 999) {
          readings._raw_pressure = psi;
        }
      }
      if (category === "manifold" || category === "temperature") {
        const tempF = raw16 / 10;
        if (tempF >= -40 && tempF <= 300) {
          readings._raw_temp = tempF;
        }
      }
    }
  }

  if (len >= 4) {
    const f32 = parseFloat32LE(data, 0);
    if (f32 !== null) {
      if (category === "pressure" && f32 >= -5 && f32 <= 5) {
        readings._raw_static_pressure = Math.round(f32 * 1000) / 1000;
      }
      if ((category === "manifold" || category === "pressure") && f32 >= -20 && f32 <= 800) {
        readings._raw_pressure_f32 = Math.round(f32 * 10) / 10;
      }
      if ((category === "manifold" || category === "temperature") && f32 >= -40 && f32 <= 300) {
        readings._raw_temp_f32 = Math.round(f32 * 10) / 10;
      }
    }
  }

  if (category === "manifold" && len >= 8) {
    const p1 = parseFloat32LE(data, 0);
    const p2 = parseFloat32LE(data, 4);
    if (p1 !== null && p2 !== null) {
      if (p1 >= -20 && p1 <= 800 && p2 >= -20 && p2 <= 800) {
        readings._low_pressure = Math.round(Math.min(p1, p2) * 10) / 10;
        readings._high_pressure = Math.round(Math.max(p1, p2) * 10) / 10;
      }
    }
  }

  if (category === "manifold" && len >= 16) {
    const t1 = parseFloat32LE(data, 8);
    const t2 = parseFloat32LE(data, 12);
    if (t1 !== null && t2 !== null && t1 >= -40 && t1 <= 300 && t2 >= -40 && t2 <= 300) {
      readings._suction_temp = Math.round(t1 * 10) / 10;
      readings._liquid_temp = Math.round(t2 * 10) / 10;
    }
  }

  if (category === "psychrometer" && len >= 8) {
    const temp = parseFloat32LE(data, 0);
    const rh = parseFloat32LE(data, 4);
    if (temp !== null && rh !== null && temp >= -40 && temp <= 200 && rh >= 0 && rh <= 100) {
      readings._air_temp = Math.round(temp * 10) / 10;
      readings._humidity = Math.round(rh * 10) / 10;
    }
  }

  if (category === "anemometer" && len >= 4) {
    const velocity = parseFloat32LE(data, 0);
    if (velocity !== null && velocity >= 0 && velocity <= 10000) {
      readings._velocity_fpm = Math.round(velocity);
    }
  }

  if (category === "electrical" && len >= 4) {
    const amps = parseFloat32LE(data, 0);
    if (amps !== null && amps >= 0 && amps <= 999) {
      readings._amperage = Math.round(amps * 10) / 10;
    }
  }

  return readings;
}

export type FieldpieceAssignment = "suctionLineTemp" | "liquidLineTemp" | "dischargeLineTemp" | "returnTemp" | "supplyTemp" | "outdoorAirTemp" | "lowPressure" | "highPressure" | "totalExternalStaticPressure" | "condenserAmperage" | "returnRh" | "supplyRh" | "airVelocityFpm" | "auto";

export const FP_ASSIGNMENT_LABELS: Record<FieldpieceAssignment, string> = {
  auto: "Auto-Detect",
  suctionLineTemp: "Suction Line Temp",
  liquidLineTemp: "Liquid Line Temp",
  dischargeLineTemp: "Discharge Line Temp",
  returnTemp: "Return Air Temp",
  supplyTemp: "Supply Air Temp",
  outdoorAirTemp: "Outdoor Air Temp",
  lowPressure: "Low Side Pressure",
  highPressure: "High Side Pressure",
  totalExternalStaticPressure: "Static Pressure",
  condenserAmperage: "Compressor Amps",
  returnRh: "Return Humidity",
  supplyRh: "Supply Humidity",
  airVelocityFpm: "Air Velocity",
};

export function mapFieldpieceReadingsToFields(
  readings: Record<string, number | string>,
  model: string,
  category: string,
  assignment?: FieldpieceAssignment,
): Record<string, number> {
  const mapped: Record<string, number> = {};
  const info = FIELDPIECE_MODEL_PATTERNS[model];
  const cat = info?.category || category;

  if (cat === "manifold") {
    if (typeof readings._low_pressure === "number") mapped.lowPressure = readings._low_pressure as number;
    if (typeof readings._high_pressure === "number") mapped.highPressure = readings._high_pressure as number;
    if (typeof readings._suction_temp === "number") mapped.suctionLineTemp = readings._suction_temp as number;
    if (typeof readings._liquid_temp === "number") mapped.liquidLineTemp = readings._liquid_temp as number;

    if (!mapped.lowPressure && typeof readings._raw_pressure_f32 === "number") {
      mapped.lowPressure = readings._raw_pressure_f32 as number;
    }
    if (!mapped.lowPressure && typeof readings._raw_pressure === "number") {
      mapped.lowPressure = readings._raw_pressure as number;
    }
    if (!mapped.suctionLineTemp && typeof readings._raw_temp_f32 === "number") {
      mapped.suctionLineTemp = readings._raw_temp_f32 as number;
    }
    if (!mapped.suctionLineTemp && typeof readings._raw_temp === "number") {
      mapped.suctionLineTemp = readings._raw_temp as number;
    }
  }

  if (cat === "pressure") {
    if (typeof readings._raw_static_pressure === "number") {
      mapped.totalExternalStaticPressure = readings._raw_static_pressure as number;
    } else if (typeof readings._raw_pressure_f32 === "number") {
      if (assignment === "lowPressure") mapped.lowPressure = readings._raw_pressure_f32 as number;
      else if (assignment === "highPressure") mapped.highPressure = readings._raw_pressure_f32 as number;
      else mapped.lowPressure = readings._raw_pressure_f32 as number;
    } else if (typeof readings._raw_pressure === "number") {
      if (assignment === "lowPressure") mapped.lowPressure = readings._raw_pressure as number;
      else if (assignment === "highPressure") mapped.highPressure = readings._raw_pressure as number;
      else mapped.lowPressure = readings._raw_pressure as number;
    }
  }

  if (cat === "temperature") {
    const temp = (typeof readings._raw_temp_f32 === "number" ? readings._raw_temp_f32 : readings._raw_temp) as number | undefined;
    if (temp !== undefined) {
      if (assignment === "liquidLineTemp") mapped.liquidLineTemp = temp;
      else if (assignment === "dischargeLineTemp") mapped.dischargeLineTemp = temp;
      else if (assignment === "returnTemp") mapped.returnTemp = temp;
      else if (assignment === "supplyTemp") mapped.supplyTemp = temp;
      else if (assignment === "outdoorAirTemp") mapped.outdoorAirTemp = temp;
      else mapped.suctionLineTemp = temp;
    }
  }

  if (cat === "psychrometer") {
    if (typeof readings._air_temp === "number") {
      if (assignment === "supplyTemp") mapped.supplyTemp = readings._air_temp as number;
      else mapped.returnTemp = readings._air_temp as number;
    }
    if (typeof readings._humidity === "number") {
      if (assignment === "supplyRh") mapped.supplyRh = readings._humidity as number;
      else mapped.returnRh = readings._humidity as number;
    }
  }

  if (cat === "anemometer") {
    if (typeof readings._velocity_fpm === "number") mapped.airVelocityFpm = readings._velocity_fpm as number;
    if (typeof readings._air_temp === "number") mapped.returnTemp = readings._air_temp as number;
  }

  if (cat === "electrical") {
    if (typeof readings._amperage === "number") mapped.condenserAmperage = readings._amperage as number;
  }

  return mapped;
}

export async function connectAndSubscribe(
  probe: FieldpieceProbe,
  onReadings: (readings: Record<string, number>) => void,
): Promise<boolean> {
  const connected = await connectToProbe(probe.deviceId);
  if (!connected) return false;

  const services = await discoverServices(probe.deviceId);
  if (services.length === 0) {
    console.warn("[Fieldpiece BLE] No services found");
    return false;
  }

  probe.services = services;
  connectedDevices.set(probe.deviceId, probe);

  const info = identifyFieldpieceModel(probe.name);
  const category = info?.category || "unknown";

  console.log(`\n========== [FP DISCOVERY] ==========`);
  console.log(`Device: ${probe.name} (${probe.deviceId})`);
  console.log(`Model: ${probe.model} | Category: ${category}`);
  console.log(`Services found: ${services.length}`);
  for (const svc of services) {
    const isStandard = svc.service.toLowerCase().startsWith("00001800") || svc.service.toLowerCase().startsWith("00001801");
    console.log(`  SVC: ${svc.service} ${isStandard ? "(standard GAP/GATT)" : "(CUSTOM)"}`);
    for (const ch of svc.characteristics) {
      console.log(`    CHAR: ${ch}`);
    }
  }
  console.log(`====================================\n`);

  let subscribed = false;
  let totalCharsAttempted = 0;
  let totalNotifySuccess = 0;
  let totalReadSuccess = 0;

  for (const svc of services) {
    const svcLower = svc.service.toLowerCase();
    const isStandard = svcLower.startsWith("00001800") || svcLower.startsWith("00001801");

    for (const charUuid of svc.characteristics) {
      totalCharsAttempted++;

      const ok = await startNotifications(probe.deviceId, svc.service, charUuid, (dv: DataView) => {
        const parsed = parseFieldpieceData(dv, category, probe.deviceId, probe.name, svc.service, charUuid);
        if (Object.keys(parsed).length > 0) {
          Object.assign(probe.readings, parsed);
          const mapped = mapFieldpieceReadingsToFields(probe.readings, probe.model, category);
          if (Object.keys(mapped).length > 0) {
            onReadings(mapped);
          }
        }
      });

      if (ok) {
        totalNotifySuccess++;
        subscribed = true;
        console.log(`[FP NOTIFY OK] ${svc.service.substring(0, 8)}.../${charUuid.substring(0, 8)}... ${isStandard ? "(std)" : "(custom)"}`);
      } else {
        const data = await readCharacteristic(probe.deviceId, svc.service, charUuid);
        if (data && data.byteLength > 0) {
          totalReadSuccess++;
          console.log(`[FP READ OK] ${svc.service.substring(0, 8)}.../${charUuid.substring(0, 8)}... ${data.byteLength}B ${isStandard ? "(std)" : "(custom)"}`);
          const parsed = parseFieldpieceData(data, category, probe.deviceId, probe.name, svc.service, charUuid);
          if (Object.keys(parsed).length > 0) {
            Object.assign(probe.readings, parsed);
            const mapped = mapFieldpieceReadingsToFields(probe.readings, probe.model, category);
            if (Object.keys(mapped).length > 0) {
              onReadings(mapped);
              subscribed = true;
            }
          }
        } else {
          console.log(`[FP SKIP] ${svc.service.substring(0, 8)}.../${charUuid.substring(0, 8)}... (no notify, no readable data)`);
        }
      }
    }
  }

  console.log(`\n[FP SUMMARY] ${probe.name}: ${totalCharsAttempted} chars attempted, ${totalNotifySuccess} notify, ${totalReadSuccess} read, subscribed=${subscribed}`);
  console.log(`[FP SUMMARY] Raw log has ${rawDataLog.length} entries. Call getRawDataLog() to export.\n`);

  return subscribed;
}

export function isCapacitorNative(): boolean {
  return Capacitor.isNativePlatform();
}

export function getConnectedDevices(): Map<string, FieldpieceProbe> {
  return connectedDevices;
}

export function getAssignmentOptionsForCategory(category: string): FieldpieceAssignment[] {
  switch (category) {
    case "manifold":
      return ["auto", "lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp"];
    case "pressure":
      return ["auto", "lowPressure", "highPressure", "totalExternalStaticPressure"];
    case "temperature":
      return ["auto", "suctionLineTemp", "liquidLineTemp", "dischargeLineTemp", "returnTemp", "supplyTemp", "outdoorAirTemp"];
    case "psychrometer":
      return ["auto", "returnTemp", "supplyTemp", "returnRh", "supplyRh"];
    case "anemometer":
      return ["auto", "airVelocityFpm", "returnTemp"];
    case "electrical":
      return ["auto", "condenserAmperage"];
    default:
      return ["auto"];
  }
}
