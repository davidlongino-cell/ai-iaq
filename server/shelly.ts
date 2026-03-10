import { db } from "./db";
import { shellyDevices, shellyReadings } from "@shared/schema";
import { eq, and, lt, desc, gte } from "drizzle-orm";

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

  if (result.online) {
    await db.insert(shellyReadings).values({
      deviceId,
      customerId: device.customerId,
      apower: result.apower ?? null,
      voltage: result.voltage ?? null,
      current: result.current ?? null,
      energyTotal: result.energyTotal ?? null,
      deviceTempC: result.deviceTempC ?? null,
      sensorData: result.sensors.length > 0 ? result.sensors : null,
      online: "true",
    });
  }

  return result;
}

export interface ShellyScanResult {
  ip: string;
  deviceType: string;
  name: string;
  mac: string;
  apower?: number;
  sensorCount: number;
}

export async function scanNetworkForShelly(subnet?: string): Promise<ShellyScanResult[]> {
  const subnets = subnet
    ? [subnet]
    : ["192.168.1", "192.168.0", "192.168.4", "10.0.0", "10.0.1", "172.16.0"];

  const found: ShellyScanResult[] = [];
  const scanned = new Set<string>();

  for (const sub of subnets) {
    const promises: Promise<void>[] = [];
    for (let i = 1; i <= 254; i++) {
      const ip = `${sub}.${i}`;
      if (scanned.has(ip)) continue;
      scanned.add(ip);

      promises.push(
        (async () => {
          try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 1500);
            const res = await fetch(`http://${ip}/shelly`, {
              signal: controller.signal,
            });
            clearTimeout(timeout);
            if (res.ok) {
              const info = await res.json() as Record<string, any>;
              if (info.type || info.app || info.model) {
                let sensorCount = 0;
                try {
                  const statusCtrl = new AbortController();
                  const statusTimeout = setTimeout(() => statusCtrl.abort(), 2000);
                  const statusRes = await fetch(`http://${ip}/rpc/Shelly.GetStatus`, { signal: statusCtrl.signal });
                  clearTimeout(statusTimeout);
                  if (statusRes.ok) {
                    const statusData = await statusRes.json() as Record<string, any>;
                    for (const key of Object.keys(statusData)) {
                      if (key.startsWith("temperature:") || key.startsWith("humidity:")) sensorCount++;
                    }
                  }
                } catch {}
                found.push({
                  ip,
                  deviceType: info.app || info.type || info.model || "Shelly",
                  name: info.name || info.id || `Shelly @ ${ip}`,
                  mac: info.mac || "",
                  apower: undefined,
                  sensorCount,
                });
              }
            }
          } catch {}
        })()
      );
    }
    await Promise.allSettled(promises);
    if (found.length > 0 && !subnet) break;
  }

  return found;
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
        if (result.online) {
          await db.insert(shellyReadings).values({
            deviceId: device.id,
            customerId: device.customerId,
            apower: result.apower ?? null,
            voltage: result.voltage ?? null,
            current: result.current ?? null,
            energyTotal: result.energyTotal ?? null,
            deviceTempC: result.deviceTempC ?? null,
            sensorData: result.sensors.length > 0 ? result.sensors : null,
            online: "true",
          });
        }
        results.set(device.id, result);
      } catch {
        results.set(device.id, { online: false, sensors: [], lastPollAt: new Date().toISOString() });
      }
    })
  );

  return results;
}

export async function cleanupOldReadings(): Promise<number> {
  const oneYearAgo = new Date();
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
  const deleted = await db.delete(shellyReadings).where(lt(shellyReadings.createdAt, oneYearAgo));
  return deleted.rowCount ?? 0;
}

export async function getDeviceReadings(deviceId: string, hours: number = 24): Promise<any[]> {
  const since = new Date();
  since.setHours(since.getHours() - hours);
  return db.select().from(shellyReadings)
    .where(and(eq(shellyReadings.deviceId, deviceId), gte(shellyReadings.createdAt, since)))
    .orderBy(shellyReadings.createdAt);
}

export async function getCustomerReadings(customerId: string, hours: number = 24): Promise<any[]> {
  const since = new Date();
  since.setHours(since.getHours() - hours);
  return db.select().from(shellyReadings)
    .where(and(eq(shellyReadings.customerId, customerId), gte(shellyReadings.createdAt, since)))
    .orderBy(shellyReadings.createdAt);
}
