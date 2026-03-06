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

export function identifyTestoModel(name: string): { model: string; label: string; fields: string[] } | null {
  if (!name) return null;
  const upper = name.toUpperCase();
  for (const [key, info] of Object.entries(TESTO_MODEL_PATTERNS)) {
    if (upper.includes(key)) {
      return { model: key, ...info };
    }
  }
  if (upper.includes("TESTO")) {
    return { model: "smart", ...TESTO_MODEL_PATTERNS.smart };
  }
  return null;
}

export async function initBle(): Promise<{ success: boolean; error?: string }> {
  if (initialized) return { success: true };
  try {
    const cap = (window as any).Capacitor;
    console.log("[BLE] Capacitor available:", !!cap, "isNative:", cap?.isNativePlatform?.(), "plugins:", cap?.Plugins ? Object.keys(cap.Plugins) : "none");
    
    if (!cap || !cap.isNativePlatform?.()) {
      return { success: false, error: "Not running in Capacitor native app. BLE requires the native iOS app." };
    }
    
    const BleClient = await getBleClient();
    console.log("[BLE] BleClient loaded, calling initialize...");
    await BleClient.initialize({ androidNeverForLocation: true });
    console.log("[BLE] Initialized successfully");
    initialized = true;
    return { success: true };
  } catch (err: any) {
    const msg = err?.message || err?.errorMessage || String(err);
    console.error("[BLE] Init failed:", msg, err);
    return { success: false, error: msg };
  }
}

export async function checkBluetoothEnabled(): Promise<boolean> {
  try {
    const BleClient = await getBleClient();
    const enabled = await BleClient.isEnabled();
    return enabled;
  } catch {
    return false;
  }
}

export async function scanForDevices(
  onDeviceFound: (probe: TestoProbe) => void,
  durationMs: number = 10000,
): Promise<void> {
  const result = await initBle();
  if (!result.success) throw new Error(result.error || "Bluetooth initialization failed");

  const enabled = await checkBluetoothEnabled();
  if (!enabled) throw new Error("Bluetooth is turned off. Please enable Bluetooth in Settings.");

  const BleClient = await getBleClient();
  const seen = new Set<string>();

  await BleClient.requestLEScan(
    { allowDuplicates: false },
    (result) => {
      const device = result.device;
      const name = device.name || result.localName || "";

      if (!name || seen.has(device.deviceId)) return;
      seen.add(device.deviceId);

      const testoInfo = identifyTestoModel(name);

      const probe: TestoProbe = {
        deviceId: device.deviceId,
        name: name,
        model: testoInfo?.model || "unknown",
        rssi: result.rssi || -100,
        connected: false,
        readings: {},
      };

      onDeviceFound(probe);
    },
  );

  setTimeout(async () => {
    try {
      await BleClient.stopLEScan();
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
  try {
    const BleClient = await getBleClient();
    await BleClient.connect(deviceId, (disconnectedId) => {
      console.log(`[BLE] Device disconnected: ${disconnectedId}`);
      connectedDevices.delete(disconnectedId);
    });
    return true;
  } catch (err) {
    console.error(`[BLE] Connect failed for ${deviceId}:`, err);
    return false;
  }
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
