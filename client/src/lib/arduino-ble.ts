import { Capacitor } from "@capacitor/core";

const ARDUINO_SERVICE_UUID = "19b10000-e8f2-537e-4f6c-d104768a1214";
const CONFIG_CHAR_UUID = "19b10002-e8f2-537e-4f6c-d104768a1214";
const STATUS_CHAR_UUID = "19b10003-e8f2-537e-4f6c-d104768a1214";

export interface BleArduinoDevice {
  deviceId: string;
  name: string;
  rssi: number;
}

export interface BleWifiConfig {
  ssid: string;
  password: string;
  serverHost?: string;
  deviceId?: string;
}

let bleClient: any = null;
let bleInitialized = false;

async function getBleClient() {
  if (bleClient) return bleClient;
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const mod = await import("@capacitor-community/bluetooth-le");
    bleClient = mod.BleClient;
    return bleClient;
  } catch {
    return null;
  }
}

export async function initBle(): Promise<boolean> {
  const client = await getBleClient();
  if (!client) return false;
  if (bleInitialized) return true;
  try {
    await client.initialize({ androidNeverForLocation: true });
    bleInitialized = true;
    return true;
  } catch (e: any) {
    if (e.message?.includes("already initialized")) {
      bleInitialized = true;
      return true;
    }
    return false;
  }
}

export async function scanForArduinoDevices(
  timeoutMs: number = 8000
): Promise<BleArduinoDevice[]> {
  const client = await getBleClient();
  if (!client) throw new Error("BLE not available — use the native app");

  const devices: BleArduinoDevice[] = [];

  try {
    await client.requestLEScan(
      {
        services: [ARDUINO_SERVICE_UUID],
        allowDuplicates: false,
      },
      (result: any) => {
        const name = result.localName || result.device?.name || "";
        const id = result.device?.deviceId || "";
        if (name.startsWith("AI-IAQ") && id && !devices.find(d => d.deviceId === id)) {
          devices.push({
            deviceId: id,
            name: name,
            rssi: result.rssi || -50,
          });
        }
      }
    );
  } catch (e: any) {
    if (!e.message?.includes("already scanning")) throw e;
  }

  await new Promise(resolve => setTimeout(resolve, timeoutMs));

  try { await client.stopLEScan(); } catch {}

  return devices;
}

export async function connectAndConfigure(
  deviceId: string,
  config: BleWifiConfig
): Promise<{ success: boolean; error?: string }> {
  const client = await getBleClient();
  if (!client) return { success: false, error: "BLE not available" };

  try {
    try { await client.disconnect(deviceId); } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));

    await client.connect(deviceId, () => {}, { timeout: 15000 });
    await new Promise(resolve => setTimeout(resolve, 1000));

    const payload = JSON.stringify({
      cmd: "wifi",
      ssid: config.ssid,
      pass: config.password,
      server: config.serverHost || "hvacpro.replit.app",
      devId: config.deviceId || "",
    });

    const encoder = new TextEncoder();
    const encoded = encoder.encode(payload);
    const buffer = encoded.buffer;

    await client.write(
      deviceId,
      ARDUINO_SERVICE_UUID,
      CONFIG_CHAR_UUID,
      new DataView(buffer),
      { timeout: 10000 }
    );

    await new Promise(resolve => setTimeout(resolve, 500));

    try { await client.disconnect(deviceId); } catch {}

    return { success: true };
  } catch (e: any) {
    try { await client.disconnect(deviceId); } catch {}
    return { success: false, error: e.message || "Connection failed" };
  }
}

export async function disconnectArduino(deviceId: string): Promise<void> {
  const client = await getBleClient();
  if (!client) return;
  try { await client.disconnect(deviceId); } catch {}
}

export const ARDUINO_BLE_UUIDS = {
  service: ARDUINO_SERVICE_UUID,
  config: CONFIG_CHAR_UUID,
  status: STATUS_CHAR_UUID,
};
