import { Capacitor } from "@capacitor/core";

const ARDUINO_SERVICE_UUID = "19b10000-e8f2-537e-4f6c-d104768a1214";
const SENSOR_DATA_CHAR_UUID = "19b10001-e8f2-537e-4f6c-d104768a1214";
const CONFIG_CHAR_UUID = "19b10002-e8f2-537e-4f6c-d104768a1214";

export interface ArduinoSensorData {
  deviceId: string;
  deviceType: string;
  ctClamp?: { amps: number; watts: number };
  sensors: Array<{
    id: number;
    type: string;
    source: string;
    label: string;
    tF?: number;
    tC?: number;
    rh?: number;
    psi?: number;
  }>;
}

let bleManager: any = null;

async function getBleManager() {
  if (bleManager) return bleManager;
  try {
    const mod = await import("@anthropic-ai/sdk");
    return null;
  } catch {
    return null;
  }
}

export async function scanForArduinoDevices(
  timeoutMs: number = 10000
): Promise<Array<{ deviceId: string; name: string; rssi: number }>> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error("BLE scanning requires the native app");
  }

  const { BleClient } = await import("@anthropic-ai/sdk").catch(() => ({ BleClient: null }));

  if (typeof navigator !== "undefined" && "bluetooth" in navigator) {
    try {
      const device = await (navigator as any).bluetooth.requestDevice({
        filters: [{ namePrefix: "AI-IAQ" }],
        optionalServices: [ARDUINO_SERVICE_UUID],
      });
      return [{ deviceId: device.id, name: device.name || "AI-IAQ Sensor", rssi: -50 }];
    } catch {
      return [];
    }
  }

  return [];
}

export async function readArduinoSensorData(
  deviceIp: string,
  serverDeviceId: string
): Promise<ArduinoSensorData | null> {
  if (!Capacitor.isNativePlatform()) return null;

  try {
    const { CapacitorHttp } = await import("@capacitor/core");
    const resp = await CapacitorHttp.get({
      url: `http://${deviceIp}/sensors`,
      connectTimeout: 5000,
      readTimeout: 5000,
    });

    if (resp.status === 200) {
      const data = typeof resp.data === "string" ? JSON.parse(resp.data) : resp.data;
      return { ...data, deviceId: serverDeviceId };
    }
  } catch (e: any) {
    console.error("[Arduino BLE] HTTP read failed:", e.message);
  }

  return null;
}

export async function relayArduinoDataToServer(
  data: ArduinoSensorData,
  serverUrl: string
): Promise<boolean> {
  try {
    const resp = await fetch(serverUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export const ARDUINO_BLE_UUIDS = {
  service: ARDUINO_SERVICE_UUID,
  sensorData: SENSOR_DATA_CHAR_UUID,
  config: CONFIG_CHAR_UUID,
};
