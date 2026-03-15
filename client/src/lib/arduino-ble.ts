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

let BleClient: any = null;

async function getBleClient() {
  if (BleClient) return BleClient;
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const mod = await import("@capacitor-community/bluetooth-le");
    BleClient = mod.BleClient;
    return BleClient;
  } catch {
    return null;
  }
}

export async function initBle(): Promise<boolean> {
  const client = await getBleClient();
  if (!client) return false;
  try {
    await client.initialize({ androidNeverForLocation: true });
    return true;
  } catch {
    return false;
  }
}

export async function scanForArduinoDevices(
  timeoutMs: number = 8000
): Promise<BleArduinoDevice[]> {
  const client = await getBleClient();
  if (!client) throw new Error("BLE not available — use the native app");

  const devices: BleArduinoDevice[] = [];

  await client.requestLEScan(
    { services: [ARDUINO_SERVICE_UUID] },
    (result: any) => {
      const name = result.localName || result.device?.name || "";
      if (name.startsWith("AI-IAQ") && !devices.find(d => d.deviceId === result.device.deviceId)) {
        devices.push({
          deviceId: result.device.deviceId,
          name: name,
          rssi: result.rssi || -50,
        });
      }
    }
  );

  await new Promise(resolve => setTimeout(resolve, timeoutMs));

  try {
    await client.stopLEScan();
  } catch {}

  return devices;
}

export async function connectToArduino(deviceId: string): Promise<boolean> {
  const client = await getBleClient();
  if (!client) return false;
  try {
    await client.connect(deviceId, () => {
      console.log("[BLE] Arduino disconnected");
    });
    await client.discoverServices(deviceId);
    return true;
  } catch (e: any) {
    console.error("[BLE] Connect failed:", e.message);
    return false;
  }
}

export async function sendWifiConfig(
  deviceId: string,
  config: BleWifiConfig
): Promise<boolean> {
  const client = await getBleClient();
  if (!client) return false;

  try {
    const payload = JSON.stringify({
      cmd: "wifi",
      ssid: config.ssid,
      pass: config.password,
      server: config.serverHost || "hvacpro.replit.app",
      devId: config.deviceId || "",
    });

    const encoder = new TextEncoder();
    const data = encoder.encode(payload);

    await client.write(
      deviceId,
      ARDUINO_SERVICE_UUID,
      CONFIG_CHAR_UUID,
      data.buffer
    );

    return true;
  } catch (e: any) {
    console.error("[BLE] Write failed:", e.message);
    return false;
  }
}

export async function readArduinoStatus(
  deviceId: string
): Promise<any | null> {
  const client = await getBleClient();
  if (!client) return null;

  try {
    const result = await client.read(
      deviceId,
      ARDUINO_SERVICE_UUID,
      STATUS_CHAR_UUID
    );

    const decoder = new TextDecoder();
    const text = decoder.decode(result);
    return JSON.parse(text);
  } catch (e: any) {
    console.error("[BLE] Read status failed:", e.message);
    return null;
  }
}

export async function disconnectArduino(deviceId: string): Promise<void> {
  const client = await getBleClient();
  if (!client) return;
  try {
    await client.disconnect(deviceId);
  } catch {}
}

export const ARDUINO_BLE_UUIDS = {
  service: ARDUINO_SERVICE_UUID,
  config: CONFIG_CHAR_UUID,
  status: STATUS_CHAR_UUID,
};
