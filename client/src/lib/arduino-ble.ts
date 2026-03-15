import { Capacitor } from "@capacitor/core";

const ARDUINO_SERVICE_UUID = "19b10000-e8f2-537e-4f6c-d104768a1214";
const CONFIG_CHAR_UUID = "19b10002-e8f2-537e-4f6c-d104768a1214";
const STATUS_CHAR_UUID = "19b10003-e8f2-537e-4f6c-d104768a1214";

export interface BleArduinoDevice {
  deviceId: string;
  name: string;
}

export interface BleWifiConfig {
  ssid: string;
  password: string;
  serverHost?: string;
  deviceId?: string;
}

let bleClient: any = null;
let bleInitialized = false;
let connectedDeviceId: string | null = null;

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

export async function scanAndConnect(): Promise<BleArduinoDevice | null> {
  const client = await getBleClient();
  if (!client) return null;

  if (connectedDeviceId) {
    try { await client.disconnect(connectedDeviceId); } catch {}
    connectedDeviceId = null;
  }

  try {
    const device = await client.requestDevice({
      services: [ARDUINO_SERVICE_UUID],
      optionalServices: [],
    });

    if (!device) return null;

    const devId = device.deviceId;

    await client.connect(devId, () => {
      connectedDeviceId = null;
    });

    connectedDeviceId = devId;

    await new Promise(resolve => setTimeout(resolve, 1000));

    return {
      deviceId: devId,
      name: device.name || device.localName || "AI-IAQ-Sensor",
    };
  } catch (e: any) {
    if (e.message?.includes("cancel") || e.message?.includes("dismiss")) {
      return null;
    }
    throw e;
  }
}

export async function sendWifiConfig(
  deviceId: string,
  config: BleWifiConfig
): Promise<{ success: boolean; error?: string }> {
  const client = await getBleClient();
  if (!client) return { success: false, error: "BLE not available" };

  try {
    if (connectedDeviceId !== deviceId) {
      try { await client.connect(deviceId, () => { connectedDeviceId = null; }); } catch {}
      connectedDeviceId = deviceId;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }

    const payload = JSON.stringify({
      cmd: "wifi",
      ssid: config.ssid,
      pass: config.password,
      server: config.serverHost || "hvacpro.replit.app",
      devId: config.deviceId || "",
    });

    const encoder = new TextEncoder();
    const encoded = encoder.encode(payload);

    await client.write(
      deviceId,
      ARDUINO_SERVICE_UUID,
      CONFIG_CHAR_UUID,
      new DataView(encoded.buffer)
    );

    await new Promise(resolve => setTimeout(resolve, 500));
    try { await client.disconnect(deviceId); } catch {}
    connectedDeviceId = null;

    return { success: true };
  } catch (e: any) {
    try { await client.disconnect(deviceId); } catch {}
    connectedDeviceId = null;
    return { success: false, error: e.message || "Failed to send config" };
  }
}

export async function disconnectArduino(deviceId: string): Promise<void> {
  const client = await getBleClient();
  if (!client) return;
  try { await client.disconnect(deviceId); } catch {}
  if (connectedDeviceId === deviceId) connectedDeviceId = null;
}

export const ARDUINO_BLE_UUIDS = {
  service: ARDUINO_SERVICE_UUID,
  config: CONFIG_CHAR_UUID,
  status: STATUS_CHAR_UUID,
};
