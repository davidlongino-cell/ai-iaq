import { db } from "./db";
import { shellyDevices } from "@shared/schema";
import { eq } from "drizzle-orm";

export interface ShellyPollResult {
  online: boolean;
  apower?: number;
  voltage?: number;
  current?: number;
  energyTotal?: number;
  powerFactor?: number;
  frequency?: number;
  deviceTempC?: number;
  sensors: Array<{
    id: number;
    type: string;
    label: string;
    tC: number | null;
    tF: number | null;
    rh: number | null;
  }>;
  lastPollAt: string;
}

export async function pollShellyDevice(
  deviceIp: string,
  authUser?: string | null,
  authPass?: string | null,
  sensorMapping?: Record<string, string> | null
): Promise<ShellyPollResult> {
  const url = `http://${deviceIp}/rpc/Shelly.GetStatus`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };

  if (authUser && authPass) {
    const creds = Buffer.from(`${authUser}:${authPass}`).toString("base64");
    headers["Authorization"] = `Basic ${creds}`;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    clearTimeout(timeout);

    if (!res.ok) {
      return { online: false, sensors: [], lastPollAt: new Date().toISOString() };
    }

    const data = await res.json() as Record<string, any>;
    const switchData = data["switch:0"] || {};
    const mapping = sensorMapping || {};

    const sensors: ShellyPollResult["sensors"] = [];

    for (const [key, value] of Object.entries(data)) {
      if (key.startsWith("temperature:")) {
        const sensorId = parseInt(key.split(":")[1]);
        const label = mapping[`temperature${sensorId}`] || `Sensor ${sensorId}`;
        sensors.push({
          id: sensorId,
          type: "temperature",
          label,
          tC: value?.tC ?? null,
          tF: value?.tF ?? null,
          rh: null,
        });
      }
      if (key.startsWith("humidity:")) {
        const sensorId = parseInt(key.split(":")[1]);
        const label = mapping[`humidity${sensorId}`] || `Humidity ${sensorId}`;
        sensors.push({
          id: sensorId,
          type: "humidity",
          label,
          tC: null,
          tF: null,
          rh: value?.rh ?? null,
        });
      }
    }

    return {
      online: true,
      apower: switchData.apower ?? undefined,
      voltage: switchData.voltage ?? undefined,
      current: switchData.current ?? undefined,
      energyTotal: switchData.aenergy?.total ?? undefined,
      powerFactor: switchData.pf ?? undefined,
      frequency: switchData.freq ?? undefined,
      deviceTempC: switchData.temperature?.tC ?? undefined,
      sensors,
      lastPollAt: new Date().toISOString(),
    };
  } catch (err) {
    clearTimeout(timeout);
    return { online: false, sensors: [], lastPollAt: new Date().toISOString() };
  }
}

export async function pollAndUpdateDevice(deviceId: string): Promise<ShellyPollResult> {
  const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, deviceId));
  if (!device) throw new Error("Shelly device not found");

  const result = await pollShellyDevice(
    device.deviceIp,
    device.authUser,
    device.authPass,
    device.sensorMapping as Record<string, string> | null
  );

  await db.update(shellyDevices)
    .set({ lastStatus: result })
    .where(eq(shellyDevices.id, deviceId));

  return result;
}

export async function pollAllActiveDevices(): Promise<Map<string, ShellyPollResult>> {
  const devices = await db.select().from(shellyDevices).where(eq(shellyDevices.isActive, "true"));
  const results = new Map<string, ShellyPollResult>();

  await Promise.allSettled(
    devices.map(async (device) => {
      try {
        const result = await pollShellyDevice(
          device.deviceIp,
          device.authUser,
          device.authPass,
          device.sensorMapping as Record<string, string> | null
        );
        await db.update(shellyDevices)
          .set({ lastStatus: result })
          .where(eq(shellyDevices.id, device.id));
        results.set(device.id, result);
      } catch {
        results.set(device.id, { online: false, sensors: [], lastPollAt: new Date().toISOString() });
      }
    })
  );

  return results;
}
