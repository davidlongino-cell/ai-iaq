let BleClientModule: any = null;

async function getBleClient() {
  if (!BleClientModule) {
    const pkg = ["@", "capacitor-community", "/", "bluetooth-le"].join("");
    const mod = await import(/* @vite-ignore */ pkg).catch(() => null);
    if (!mod) throw new Error("BLE not available — install on a native device");
    BleClientModule = mod.BleClient || mod.default?.BleClient;
    if (!BleClientModule) throw new Error("BleClient not found");
  }
  return BleClientModule;
}

export const SAUERMANN_MODEL_PATTERNS: Record<string, {
  label: string;
  category: string;
  fields: string[];
}> = {
  "Si-CA": { label: "Sauermann Si-CA Combustion Analyzer", category: "combustion", fields: ["flueTemp", "ambientCOTemp", "o2Percent", "co2Percent", "coPpm", "coAdjusted", "noxPpm", "combustionEfficiency", "excessAir", "stackDraft"] },
  "SI-CA": { label: "Sauermann SI-CA Combustion Analyzer", category: "combustion", fields: ["flueTemp", "ambientCOTemp", "o2Percent", "co2Percent", "coPpm", "coAdjusted", "noxPpm", "combustionEfficiency", "excessAir", "stackDraft"] },
  "SiCA": { label: "Sauermann Si-CA Combustion Analyzer", category: "combustion", fields: ["flueTemp", "ambientCOTemp", "o2Percent", "co2Percent", "coPpm", "coAdjusted", "noxPpm", "combustionEfficiency", "excessAir", "stackDraft"] },
  "Si-AQ": { label: "Sauermann Si-AQ Air Quality Monitor", category: "iaq", fields: ["coPpm", "co2Percent", "ambientCOTemp"] },
  "SI-AQ": { label: "Sauermann SI-AQ Air Quality Monitor", category: "iaq", fields: ["coPpm", "co2Percent", "ambientCOTemp"] },
  "Si-PM": { label: "Sauermann Si-PM Manometer", category: "pressure", fields: ["stackDraft", "overFireDraft"] },
  "SI-PM": { label: "Sauermann SI-PM Manometer", category: "pressure", fields: ["stackDraft", "overFireDraft"] },
  "Si-RM": { label: "Sauermann Si-RM Manifold", category: "manifold", fields: ["lowPressure", "highPressure"] },
  "SI-RM": { label: "Sauermann SI-RM Manifold", category: "manifold", fields: ["lowPressure", "highPressure"] },
  "Sauermann": { label: "Sauermann Device", category: "combustion", fields: ["flueTemp", "o2Percent", "coPpm", "combustionEfficiency"] },
  "SAUE": { label: "Sauermann Device", category: "combustion", fields: ["flueTemp", "o2Percent", "coPpm", "combustionEfficiency"] },
};

export interface SauermannProbe {
  deviceId: string;
  name: string;
  model: string;
  label: string;
  category: string;
  connected: boolean;
  services: Array<{ service: string; characteristics: string[] }>;
  readings: Record<string, number | string>;
}

export type CombustionReading = {
  flueTemp?: number;
  ambientCOTemp?: number;
  o2Percent?: number;
  co2Percent?: number;
  coPpm?: number;
  coAdjusted?: number;
  noxPpm?: number;
  soPpm?: number;
  combustionEfficiency?: number;
  excessAir?: number;
  stackDraft?: number;
  overFireDraft?: number;
};

export function identifySauermannModel(name: string): { label: string; category: string; fields: string[] } | null {
  if (!name) return null;
  const upper = name.toUpperCase();
  for (const [pattern, info] of Object.entries(SAUERMANN_MODEL_PATTERNS)) {
    if (upper.includes(pattern.toUpperCase())) return info;
  }
  return null;
}

const connectedDevices = new Map<string, SauermannProbe>();
const activeNotifications = new Map<string, Array<{ service: string; characteristic: string }>>();

export async function scanForSauermannDevices(
  onFound: (probe: SauermannProbe) => void,
  timeoutMs = 15000,
): Promise<void> {
  const BleClient = await getBleClient();
  await BleClient.initialize();

  const seen = new Set<string>();

  await BleClient.requestLEScan({ allowDuplicates: false }, (result: any) => {
    const name = result.device?.name || result.localName || "";
    const deviceId = result.device?.deviceId;
    if (!deviceId || seen.has(deviceId)) return;

    const info = identifySauermannModel(name);
    if (!info) return;

    seen.add(deviceId);
    const probe: SauermannProbe = {
      deviceId,
      name,
      model: name,
      label: info.label,
      category: info.category,
      connected: false,
      services: [],
      readings: {},
    };
    onFound(probe);
  });

  setTimeout(async () => {
    try { const BleClient = await getBleClient(); await BleClient.stopLEScan(); } catch {}
  }, timeoutMs);
}

export async function stopScan(): Promise<void> {
  try { const BleClient = await getBleClient(); await BleClient.stopLEScan(); } catch {}
}

async function connectToProbe(deviceId: string): Promise<boolean> {
  try {
    const BleClient = await getBleClient();
    await BleClient.connect(deviceId, () => {
      console.log(`[Sauermann BLE] Disconnected: ${deviceId}`);
      const probe = connectedDevices.get(deviceId);
      if (probe) probe.connected = false;
    });
    return true;
  } catch (err) {
    console.warn(`[Sauermann BLE] Connect failed:`, err);
    return false;
  }
}

async function discoverServices(deviceId: string) {
  try {
    const BleClient = await getBleClient();
    const services = await BleClient.getServices(deviceId);
    return services.map((svc: any) => ({
      service: svc.uuid,
      characteristics: (svc.characteristics || []).map((c: any) => c.uuid),
    }));
  } catch (err) {
    console.warn(`[Sauermann BLE] Service discovery failed:`, err);
    return [];
  }
}

async function readCharacteristic(deviceId: string, serviceUUID: string, charUUID: string): Promise<DataView | null> {
  try {
    const BleClient = await getBleClient();
    return await BleClient.read(deviceId, serviceUUID, charUUID);
  } catch { return null; }
}

async function startNotifications(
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
  } catch {
    return false;
  }
}

function dvToHex(dv: DataView): string {
  const hex: string[] = [];
  for (let i = 0; i < dv.byteLength; i++) {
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

function tryAllInterpretations(dv: DataView): Record<string, any> {
  const interp: Record<string, any> = {};
  const len = dv.byteLength;
  if (len >= 2) {
    interp.i16le_0 = dv.getInt16(0, true);
    interp.u16le_0 = dv.getUint16(0, true);
    interp["i16le/10"] = dv.getInt16(0, true) / 10;
    interp["i16le/100"] = dv.getInt16(0, true) / 100;
  }
  if (len >= 4) {
    interp.f32le_0 = Math.round(dv.getFloat32(0, true) * 1000) / 1000;
    interp.f32be_0 = Math.round(dv.getFloat32(0, false) * 1000) / 1000;
  }
  if (len >= 8) {
    interp.f32le_4 = Math.round(dv.getFloat32(4, true) * 1000) / 1000;
  }
  if (len >= 12) interp.f32le_8 = Math.round(dv.getFloat32(8, true) * 1000) / 1000;
  if (len >= 16) interp.f32le_12 = Math.round(dv.getFloat32(12, true) * 1000) / 1000;
  if (len >= 20) interp.f32le_16 = Math.round(dv.getFloat32(16, true) * 1000) / 1000;

  for (let offset = 0; offset + 2 <= len && offset < 40; offset += 2) {
    const val = dv.getInt16(offset, true) / 10;
    if (val >= -50 && val <= 2000) {
      interp[`i16le/${offset}/div10`] = val;
    }
  }
  return interp;
}

const rawDataLog: Array<{
  timestamp: number;
  deviceName: string;
  service: string;
  characteristic: string;
  byteLength: number;
  hex: string;
  ascii: string;
  interpretations: Record<string, any>;
}> = [];

export function getRawDataLog() { return rawDataLog; }
export function clearRawDataLog() { rawDataLog.length = 0; }

export function parseSauermannData(
  data: DataView,
  category: string,
  deviceName?: string,
  serviceUUID?: string,
  charUUID?: string,
): CombustionReading {
  const readings: CombustionReading = {};
  const len = data.byteLength;
  const hex = dvToHex(data);
  const ascii = dvToAscii(data);
  const interp = tryAllInterpretations(data);

  rawDataLog.push({
    timestamp: Date.now(),
    deviceName: deviceName || "?",
    service: serviceUUID || "?",
    characteristic: charUUID || "?",
    byteLength: len,
    hex,
    ascii,
    interpretations: interp,
  });
  if (rawDataLog.length > 500) rawDataLog.splice(0, rawDataLog.length - 500);

  console.log(
    `[SAUE RAW] ${deviceName || "?"} | svc=${serviceUUID?.substring(0, 8)} char=${charUUID?.substring(0, 8)} | ${len}B | hex: ${hex} | ascii: "${ascii}"` +
    `\n  interp: ${JSON.stringify(interp)}`
  );

  if (category === "combustion" && len >= 4) {
    if (len >= 20) {
      const flue = dv_f32(data, 0);
      const ambient = dv_f32(data, 4);
      const o2 = dv_f32(data, 8);
      const co = dv_f32(data, 12);
      const eff = dv_f32(data, 16);
      if (flue !== null && flue > 50 && flue < 1200) readings.flueTemp = r1(flue);
      if (ambient !== null && ambient > -20 && ambient < 150) readings.ambientCOTemp = r1(ambient);
      if (o2 !== null && o2 >= 0 && o2 <= 21) readings.o2Percent = r2(o2);
      if (co !== null && co >= 0 && co <= 10000) readings.coPpm = r0(co);
      if (eff !== null && eff > 0 && eff <= 100) readings.combustionEfficiency = r1(eff);
    }

    if (len >= 8 && !readings.flueTemp) {
      const v1 = dv_i16(data, 0);
      const v2 = dv_i16(data, 2);
      const v3 = dv_i16(data, 4);
      const v4 = dv_i16(data, 6);
      if (v1 !== null) {
        const temp = v1 / 10;
        if (temp > 50 && temp < 1200) readings.flueTemp = r1(temp);
      }
      if (v2 !== null) {
        const o2 = v2 / 100;
        if (o2 >= 0 && o2 <= 21) readings.o2Percent = r2(o2);
      }
      if (v3 !== null) {
        if (v3 >= 0 && v3 <= 10000) readings.coPpm = v3;
      }
      if (v4 !== null) {
        const eff = v4 / 10;
        if (eff > 0 && eff <= 100) readings.combustionEfficiency = r1(eff);
      }
    }
  }

  if (category === "pressure" && len >= 4) {
    const p1 = dv_f32(data, 0);
    if (p1 !== null && p1 >= -2 && p1 <= 2) {
      readings.stackDraft = r3(p1);
    }
  }

  return readings;
}

function dv_f32(dv: DataView, offset: number): number | null {
  try { return dv.byteLength >= offset + 4 ? dv.getFloat32(offset, true) : null; } catch { return null; }
}

function dv_i16(dv: DataView, offset: number): number | null {
  try { return dv.byteLength >= offset + 2 ? dv.getInt16(offset, true) : null; } catch { return null; }
}

function r0(n: number) { return Math.round(n); }
function r1(n: number) { return Math.round(n * 10) / 10; }
function r2(n: number) { return Math.round(n * 100) / 100; }
function r3(n: number) { return Math.round(n * 1000) / 1000; }

export async function connectAndSubscribe(
  probe: SauermannProbe,
  onReadings: (readings: CombustionReading) => void,
): Promise<boolean> {
  const connected = await connectToProbe(probe.deviceId);
  if (!connected) return false;

  const services = await discoverServices(probe.deviceId);
  if (services.length === 0) {
    console.warn("[Sauermann BLE] No services found");
    return false;
  }

  probe.services = services;
  probe.connected = true;
  connectedDevices.set(probe.deviceId, probe);

  console.log(`\n========== [SAUE DISCOVERY] ==========`);
  console.log(`Device: ${probe.name} (${probe.deviceId})`);
  console.log(`Model: ${probe.model} | Category: ${probe.category}`);
  console.log(`Services found: ${services.length}`);
  for (const svc of services) {
    const isStd = svc.service.toLowerCase().startsWith("00001800") || svc.service.toLowerCase().startsWith("00001801");
    console.log(`  SVC: ${svc.service} ${isStd ? "(standard)" : "(CUSTOM)"}`);
    for (const ch of svc.characteristics) {
      console.log(`    CHAR: ${ch}`);
    }
  }
  console.log(`======================================\n`);

  let subscribed = false;

  for (const svc of services) {
    for (const charUuid of svc.characteristics) {
      const ok = await startNotifications(probe.deviceId, svc.service, charUuid, (dv: DataView) => {
        const parsed = parseSauermannData(dv, probe.category, probe.name, svc.service, charUuid);
        if (Object.keys(parsed).length > 0) {
          Object.assign(probe.readings, parsed);
          onReadings(parsed);
        }
      });

      if (ok) {
        subscribed = true;
        console.log(`[SAUE NOTIFY OK] ${svc.service.substring(0, 8)}.../${charUuid.substring(0, 8)}...`);
      } else {
        const data = await readCharacteristic(probe.deviceId, svc.service, charUuid);
        if (data && data.byteLength > 0) {
          console.log(`[SAUE READ OK] ${svc.service.substring(0, 8)}.../${charUuid.substring(0, 8)}... ${data.byteLength}B`);
          const parsed = parseSauermannData(data, probe.category, probe.name, svc.service, charUuid);
          if (Object.keys(parsed).length > 0) {
            Object.assign(probe.readings, parsed);
            onReadings(parsed);
            subscribed = true;
          }
        }
      }
    }
  }

  console.log(`[SAUE SUMMARY] ${probe.name}: subscribed=${subscribed}, raw log has ${rawDataLog.length} entries`);
  return subscribed;
}

export async function disconnectProbe(deviceId: string): Promise<void> {
  try {
    const notifs = activeNotifications.get(deviceId) || [];
    const BleClient = await getBleClient();
    for (const n of notifs) {
      try { await BleClient.stopNotifications(deviceId, n.service, n.characteristic); } catch {}
    }
    activeNotifications.delete(deviceId);
    await BleClient.disconnect(deviceId);
    connectedDevices.delete(deviceId);
  } catch (err) {
    console.warn(`[Sauermann BLE] Disconnect error:`, err);
  }
}

export function getConnectedDevices(): SauermannProbe[] {
  return Array.from(connectedDevices.values());
}

export const COMBUSTION_FIELD_LABELS: Record<string, string> = {
  flueTemp: "Flue/Stack Temperature",
  ambientCOTemp: "Ambient/Room Temperature",
  o2Percent: "Oxygen (O₂)",
  co2Percent: "Carbon Dioxide (CO₂)",
  coPpm: "Carbon Monoxide (CO)",
  coAdjusted: "CO Air-Free",
  noxPpm: "Nitrogen Oxides (NOx)",
  soPpm: "Sulfur Dioxide (SO₂)",
  combustionEfficiency: "Combustion Efficiency",
  excessAir: "Excess Air",
  stackDraft: "Stack/Flue Draft",
  overFireDraft: "Over-Fire Draft",
};

export const COMBUSTION_FIELD_UNITS: Record<string, string> = {
  flueTemp: "°F",
  ambientCOTemp: "°F",
  o2Percent: "%",
  co2Percent: "%",
  coPpm: "ppm",
  coAdjusted: "ppm",
  noxPpm: "ppm",
  soPpm: "ppm",
  combustionEfficiency: "%",
  excessAir: "%",
  stackDraft: "inWC",
  overFireDraft: "inWC",
};

export const COMBUSTION_FIELD_DESCRIPTIONS: Record<string, {
  what: string;
  why: string;
  ideal: string;
  danger: string;
}> = {
  flueTemp: {
    what: "Temperature of exhaust gases leaving the heat exchanger, measured in the flue pipe.",
    why: "Indicates how much heat is being extracted. Too high means wasted energy going up the flue. Too low risks condensation and corrosion in non-condensing equipment.",
    ideal: "Natural Gas: 300-500°F for conventional, 100-150°F for condensing. Oil: 350-600°F.",
    danger: "Below 200°F on non-condensing can cause acidic condensation damage to the heat exchanger and flue.",
  },
  ambientCOTemp: {
    what: "Room temperature near the appliance, used as the baseline for efficiency calculations.",
    why: "The difference between flue temp and ambient temp directly affects efficiency calculations. Needed for accurate combustion efficiency.",
    ideal: "60-80°F typical indoor temperature.",
    danger: "Not a safety concern on its own, but inaccurate ambient readings will skew all efficiency calculations.",
  },
  o2Percent: {
    what: "Percentage of oxygen remaining in the flue gases after combustion.",
    why: "Tells you if the air-to-fuel ratio is correct. Too much O₂ = too much excess air = wasted heat. Too little O₂ = incomplete combustion = CO danger.",
    ideal: "Natural Gas: 3-5% (optimal around 4%). Oil: 2-4%. Propane: 3-5%.",
    danger: "Below 2% risks incomplete combustion and dangerous CO production. Above 9% means severe efficiency loss.",
  },
  co2Percent: {
    what: "Percentage of carbon dioxide in the flue gases. Calculated from O₂ or measured directly.",
    why: "Higher CO₂ (within limits) means more complete combustion and better efficiency. It's inversely related to O₂ — as one goes up, the other goes down.",
    ideal: "Natural Gas: 8-10%. Oil: 10-13%. Propane: 9-12%.",
    danger: "Too high means insufficient air for combustion. Too low means excessive dilution air.",
  },
  coPpm: {
    what: "Parts per million of carbon monoxide in the flue gases. The primary safety measurement.",
    why: "CO is a deadly, odorless gas produced by incomplete combustion. This is the single most important safety reading during combustion analysis.",
    ideal: "Natural Gas: under 100 ppm as-measured. Oil: under 100 ppm. Best practice: under 50 ppm.",
    danger: "CRITICAL: Above 100 ppm as-measured requires immediate action. Above 400 ppm air-free is a shut-down condition. CO kills — take this seriously.",
  },
  coAdjusted: {
    what: "CO reading mathematically adjusted to remove the dilution effect of excess air. Also called 'CO air-free' or 'CO undiluted'.",
    why: "Gives the true CO concentration at the burner regardless of draft or excess air. This is the standard used for code compliance and manufacturer specs.",
    ideal: "Under 100 ppm air-free for gas. Under 200 ppm air-free for oil.",
    danger: "Above 400 ppm air-free: SHUT DOWN immediately. The appliance has a serious combustion problem — cracked heat exchanger, blocked flue, or burner issue.",
  },
  noxPpm: {
    what: "Nitrogen oxides (NO + NO₂) produced during high-temperature combustion.",
    why: "Environmental pollutant regulated by EPA and local codes. High NOx indicates excessively high flame temperatures.",
    ideal: "Below 70 ppm for standard burners. Low-NOx burners should be under 30 ppm.",
    danger: "Above 100 ppm may violate local emissions codes. Not an immediate safety hazard indoors but indicates combustion issues.",
  },
  soPpm: {
    what: "Sulfur dioxide produced primarily during oil combustion from sulfur in the fuel.",
    why: "Causes acid rain outdoors and corrosion in flue systems. Indicates fuel quality issues or combustion problems.",
    ideal: "Under 50 ppm for #2 fuel oil. Gas appliances should show near-zero.",
    danger: "High SO₂ with oil suggests poor fuel quality or needs a fuel additive.",
  },
  combustionEfficiency: {
    what: "Percentage of fuel's energy successfully converted to useful heat. Calculated from flue temp, ambient temp, O₂, and fuel type.",
    why: "The bottom-line number — tells the customer and tech how well the system is running. Higher is better. Directly impacts energy bills.",
    ideal: "Conventional Gas: 78-82%. High-efficiency Gas: 90-98%. Oil: 80-86%.",
    danger: "Below 75% indicates a major problem — wasted fuel, possible safety issues. Compare against the unit's rated AFUE.",
  },
  excessAir: {
    what: "Percentage of air beyond what's theoretically needed for complete combustion. Calculated from O₂%.",
    why: "Some excess air is needed to ensure complete combustion, but too much steals heat. Think of it as diluting the hot flue gases with cold room air.",
    ideal: "Natural Gas: 15-50% (roughly 3-5% O₂). Oil: 10-40%. Lower is more efficient but risky.",
    danger: "Below 10% risks incomplete combustion (CO). Above 100% means severe efficiency loss — check for flue leaks or oversized combustion air openings.",
  },
  stackDraft: {
    what: "Negative pressure in the flue pipe measured with respect to the room. Measured in inches of water column (inWC).",
    why: "Draft pulls combustion gases safely up and out of the building. Too little draft = spillage of flue gases into the building. Too much draft = cooling the flue and reducing efficiency.",
    ideal: "Natural draft: -0.02 to -0.05 inWC. Induced draft (power vent): -0.2 to -1.0 inWC typically.",
    danger: "Positive draft (above 0) means flue gases are coming INTO the building — extreme CO danger. Shut down immediately.",
  },
  overFireDraft: {
    what: "Negative pressure measured in the combustion chamber or breach area above the heat exchanger.",
    why: "Ensures combustion gases flow through the heat exchanger properly before exiting the flue. Critical for detecting heat exchanger problems.",
    ideal: "-0.01 to -0.03 inWC for atmospheric burners.",
    danger: "Positive over-fire draft can indicate a blocked or cracked heat exchanger. Combustion gases may be spilling into conditioned space.",
  },
};

export interface CombustionThreshold {
  parameter: string;
  unit: string;
  passMin?: number;
  passMax?: number;
  warnMin?: number;
  warnMax?: number;
  failMin?: number;
  failMax?: number;
  higherIsBetter?: boolean;
}

export function getCombustionThresholds(fuelType: string): CombustionThreshold[] {
  const isGas = fuelType === "Natural Gas" || fuelType === "Propane (LP)";
  const isOil = fuelType.startsWith("Oil") || fuelType === "Kerosene";

  return [
    {
      parameter: "o2Percent",
      unit: "%",
      passMin: isGas ? 3 : 2,
      passMax: isGas ? 5 : 4,
      warnMin: isGas ? 2 : 1.5,
      warnMax: isGas ? 7 : 6,
      failMin: 0,
      failMax: 9,
    },
    {
      parameter: "co2Percent",
      unit: "%",
      passMin: isGas ? 8 : 10,
      passMax: isGas ? 10 : 13,
      warnMin: isGas ? 6 : 8,
      warnMax: isGas ? 11 : 14,
    },
    {
      parameter: "coPpm",
      unit: "ppm",
      passMin: 0,
      passMax: 50,
      warnMax: 100,
      failMax: 400,
    },
    {
      parameter: "coAdjusted",
      unit: "ppm",
      passMin: 0,
      passMax: isGas ? 100 : 200,
      warnMax: isGas ? 200 : 300,
      failMax: 400,
    },
    {
      parameter: "combustionEfficiency",
      unit: "%",
      passMin: isGas ? 80 : 78,
      passMax: 99,
      warnMin: isGas ? 75 : 72,
      warnMax: 99,
      higherIsBetter: true,
    },
    {
      parameter: "flueTemp",
      unit: "°F",
      passMin: isGas ? 100 : 300,
      passMax: isGas ? 500 : 600,
      warnMax: isGas ? 600 : 700,
      failMax: isGas ? 700 : 800,
    },
    {
      parameter: "excessAir",
      unit: "%",
      passMin: isGas ? 15 : 10,
      passMax: isGas ? 50 : 40,
      warnMax: isGas ? 80 : 60,
      failMax: 150,
    },
    {
      parameter: "stackDraft",
      unit: "inWC",
      passMin: -0.06,
      passMax: -0.01,
      warnMin: -0.10,
      warnMax: 0,
      failMax: 0.01,
    },
    {
      parameter: "noxPpm",
      unit: "ppm",
      passMin: 0,
      passMax: 70,
      warnMax: 100,
      failMax: 200,
    },
  ];
}

export type CombustionStatus = "pass" | "warning" | "fail" | "critical" | "no_data";

export interface CombustionDiagResult {
  parameter: string;
  label: string;
  value: number | null;
  unit: string;
  status: CombustionStatus;
  message: string;
  description: typeof COMBUSTION_FIELD_DESCRIPTIONS[string];
}

export function runCombustionDiagnostics(
  reading: CombustionReading,
  fuelType: string,
): CombustionDiagResult[] {
  const thresholds = getCombustionThresholds(fuelType);
  const results: CombustionDiagResult[] = [];

  for (const th of thresholds) {
    const value = (reading as any)[th.parameter] as number | undefined;
    const label = COMBUSTION_FIELD_LABELS[th.parameter] || th.parameter;
    const desc = COMBUSTION_FIELD_DESCRIPTIONS[th.parameter];

    if (value === undefined || value === null) {
      results.push({ parameter: th.parameter, label, value: null, unit: th.unit, status: "no_data", message: "No data received", description: desc });
      continue;
    }

    let status: CombustionStatus = "pass";
    let message = "Within acceptable range";

    if (th.parameter === "coPpm" || th.parameter === "coAdjusted") {
      if (value > (th.failMax || 999)) {
        status = "critical";
        message = `DANGER: ${value} ${th.unit} — SHUT DOWN IMMEDIATELY. CO at dangerous levels.`;
      } else if (value > (th.warnMax || 999)) {
        status = "fail";
        message = `${value} ${th.unit} exceeds safe limit. Investigate combustion immediately.`;
      } else if (value > (th.passMax || 999)) {
        status = "warning";
        message = `${value} ${th.unit} is elevated. Monitor closely and check burner adjustment.`;
      } else {
        message = `${value} ${th.unit} — within safe operating range.`;
      }
    } else if (th.parameter === "stackDraft") {
      if (value > 0) {
        status = "critical";
        message = `DANGER: Positive draft (${value} inWC) — flue gases spilling into building!`;
      } else if (value > (th.warnMax || 0)) {
        status = "fail";
        message = `Insufficient draft (${value} inWC). Flue gases may not be venting properly.`;
      } else if (value < (th.warnMin || -999)) {
        status = "warning";
        message = `Excessive draft (${value} inWC). May reduce efficiency.`;
      } else {
        message = `Draft at ${value} inWC — adequate for safe venting.`;
      }
    } else if (th.higherIsBetter) {
      if (value < (th.warnMin || 0)) {
        status = "fail";
        message = `${value}${th.unit} is critically low. Major combustion problem.`;
      } else if (value < (th.passMin || 0)) {
        status = "warning";
        message = `${value}${th.unit} is below optimal. System is losing efficiency.`;
      } else {
        message = `${value}${th.unit} — good efficiency.`;
      }
    } else {
      if (th.failMax !== undefined && value > th.failMax) {
        status = "fail";
        message = `${value} ${th.unit} exceeds maximum safe limit of ${th.failMax} ${th.unit}.`;
      } else if (th.failMin !== undefined && value < th.failMin) {
        status = "fail";
        message = `${value} ${th.unit} is below minimum safe limit.`;
      } else if (th.warnMax !== undefined && value > th.warnMax) {
        status = "warning";
        message = `${value} ${th.unit} is above optimal range.`;
      } else if (th.warnMin !== undefined && value < th.warnMin) {
        status = "warning";
        message = `${value} ${th.unit} is below optimal range.`;
      } else if (th.passMax !== undefined && value > th.passMax) {
        status = "warning";
        message = `${value} ${th.unit} is slightly above ideal range.`;
      } else if (th.passMin !== undefined && value < th.passMin) {
        status = "warning";
        message = `${value} ${th.unit} is slightly below ideal range.`;
      } else {
        message = `${value} ${th.unit} — within ideal range.`;
      }
    }

    results.push({ parameter: th.parameter, label, value, unit: th.unit, status, message, description: desc });
  }

  return results;
}
