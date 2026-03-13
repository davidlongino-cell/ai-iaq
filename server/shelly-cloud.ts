import { db } from "./db";
import { shellyDevices } from "@shared/schema";
import { eq } from "drizzle-orm";

const SHELLY_CLOUD_AUTH_KEY = process.env.SHELLY_CLOUD_AUTH_KEY || "";

export interface ShellyCloudDeviceInfo {
  id: string;
  name: string;
  mac: string;
  model: string;
  gen: number;
  fw_ver: string;
  online: boolean;
  cloud_connected: boolean;
  server: string;
}

export interface ShellyCloudStatusResult {
  online: boolean;
  apower?: number;
  voltage?: number;
  current?: number;
  energyTotal?: number;
  powerFactor?: number;
  frequency?: number;
  deviceTempC?: number;
  relayOn?: boolean;
  sensors: Array<{
    id: number;
    type: string;
    label: string;
    tC: number | null;
    tF: number | null;
    rh: number | null;
  }>;
  lastPollAt: string;
  source: "cloud";
}

async function shellyCloudPost(server: string, endpoint: string, params: Record<string, string> = {}): Promise<any> {
  const url = `https://${server}/${endpoint}`;
  const body = new URLSearchParams({
    auth_key: SHELLY_CLOUD_AUTH_KEY,
    ...params,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      throw new Error(`Shelly Cloud API HTTP ${res.status}`);
    }

    const json = await res.json();
    if (!json.isok && json.errors) {
      throw new Error(`Shelly Cloud API error: ${JSON.stringify(json.errors)}`);
    }
    return json;
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

export async function getCloudDevices(server: string): Promise<ShellyCloudDeviceInfo[]> {
  const result = await shellyCloudPost(server, "device/all_status");
  const devices: ShellyCloudDeviceInfo[] = [];

  if (result.data?.devices_status) {
    for (const [deviceId, deviceData] of Object.entries(result.data.devices_status as Record<string, any>)) {
      const info = deviceData._dev_info || {};
      devices.push({
        id: deviceId,
        name: info.name || deviceId,
        mac: info.mac || "",
        model: info.model || "",
        gen: info.gen || 2,
        fw_ver: info.fw_ver || "",
        online: deviceData.cloud?.connected ?? deviceData._dev_info?.online ?? false,
        cloud_connected: deviceData.cloud?.connected ?? false,
        server,
      });
    }
  }

  return devices;
}

export async function getCloudDeviceStatus(
  server: string,
  cloudDeviceId: string,
  sensorMapping?: Record<string, string> | null
): Promise<ShellyCloudStatusResult> {
  const result = await shellyCloudPost(server, "device/status", { id: cloudDeviceId });

  if (!result.isok || !result.data) {
    return { online: false, sensors: [], lastPollAt: new Date().toISOString(), source: "cloud" };
  }

  const data = result.data;
  const deviceStatus = data.device_status || data;
  const switchData = deviceStatus["switch:0"] || {};
  const mapping = sensorMapping || {};
  const sensors: ShellyCloudStatusResult["sensors"] = [];

  for (const [key, value] of Object.entries(deviceStatus as Record<string, any>)) {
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
    online: data.online ?? true,
    apower: switchData.apower ?? undefined,
    voltage: switchData.voltage ?? undefined,
    current: switchData.current ?? undefined,
    energyTotal: switchData.aenergy?.total ?? undefined,
    powerFactor: switchData.pf ?? undefined,
    frequency: switchData.freq ?? undefined,
    deviceTempC: switchData.temperature?.tC ?? undefined,
    relayOn: switchData.output ?? undefined,
    sensors,
    lastPollAt: new Date().toISOString(),
    source: "cloud",
  };
}

export async function cloudControlRelay(
  server: string,
  cloudDeviceId: string,
  channel: number,
  turnOn: boolean
): Promise<{ success: boolean; message: string }> {
  try {
    const result = await shellyCloudPost(server, "device/relay/control", {
      id: cloudDeviceId,
      channel: channel.toString(),
      turn: turnOn ? "on" : "off",
    });

    if (result.isok) {
      return { success: true, message: `Relay turned ${turnOn ? "on" : "off"}` };
    }
    return { success: false, message: result.errors?.toString() || "Cloud relay control failed" };
  } catch (err: any) {
    return { success: false, message: err.message || "Cloud relay control failed" };
  }
}

export async function pollDeviceViaCloud(deviceDbId: string): Promise<ShellyCloudStatusResult | null> {
  const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, deviceDbId));
  if (!device || device.cloudEnabled !== "true" || !device.cloudDeviceId || !device.cloudServer) {
    return null;
  }

  try {
    const status = await getCloudDeviceStatus(device.cloudServer, device.cloudDeviceId, device.sensorMapping);

    await db.update(shellyDevices)
      .set({
        lastStatus: {
          online: status.online,
          apower: status.apower,
          voltage: status.voltage,
          current: status.current,
          energyTotal: status.energyTotal,
          powerFactor: status.powerFactor,
          frequency: status.frequency,
          deviceTempC: status.deviceTempC,
          sensors: status.sensors,
          lastPollAt: status.lastPollAt,
        },
      })
      .where(eq(shellyDevices.id, deviceDbId));

    return status;
  } catch (err: any) {
    console.error(`[shelly-cloud] Poll failed for ${deviceDbId}:`, err.message);
    return null;
  }
}

export async function discoverCloudDevices(server: string): Promise<ShellyCloudDeviceInfo[]> {
  if (!SHELLY_CLOUD_AUTH_KEY) {
    throw new Error("Shelly Cloud auth key not configured");
  }
  return getCloudDevices(server);
}

export async function autoLinkAllDevices(server: string): Promise<{ linked: number; skipped: number; errors: string[] }> {
  if (!SHELLY_CLOUD_AUTH_KEY) {
    throw new Error("Shelly Cloud auth key not configured");
  }

  const cloudDevices = await getCloudDevices(server);
  if (cloudDevices.length === 0) {
    return { linked: 0, skipped: 0, errors: ["No cloud devices found"] };
  }

  const allDbDevices = await db.select().from(shellyDevices);
  const unlinkable = allDbDevices.filter(d => d.cloudEnabled !== "true" || !d.cloudDeviceId);

  let linked = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const dbDevice of unlinkable) {
    const match = cloudDevices.find(cd =>
      cd.id === dbDevice.cloudDeviceId ||
      (dbDevice.deviceIp && cd.id.includes(dbDevice.deviceIp.replace(/\./g, ""))) ||
      cd.name?.toLowerCase() === dbDevice.name?.toLowerCase()
    );

    if (!match) {
      if (cloudDevices.length === 1 && unlinkable.length === 1) {
        const solo = cloudDevices[0];
        try {
          await db.update(shellyDevices)
            .set({ cloudDeviceId: solo.id, cloudServer: solo.server || server, cloudEnabled: "true" })
            .where(eq(shellyDevices.id, dbDevice.id));
          linked++;
        } catch (e: any) {
          errors.push(`Failed to link ${dbDevice.name}: ${e.message}`);
        }
      } else {
        skipped++;
      }
      continue;
    }

    try {
      await db.update(shellyDevices)
        .set({ cloudDeviceId: match.id, cloudServer: match.server || server, cloudEnabled: "true" })
        .where(eq(shellyDevices.id, dbDevice.id));
      linked++;
    } catch (e: any) {
      errors.push(`Failed to link ${dbDevice.name}: ${e.message}`);
    }
  }

  return { linked, skipped, errors };
}

export function isCloudConfigured(): boolean {
  return !!SHELLY_CLOUD_AUTH_KEY;
}

let autoPollingInterval: ReturnType<typeof setInterval> | null = null;

export function startAutoCloudPolling(intervalMs = 60000) {
  if (autoPollingInterval) {
    clearInterval(autoPollingInterval);
  }
  if (!SHELLY_CLOUD_AUTH_KEY) {
    console.log("[shelly-cloud] No auth key configured, skipping auto-polling");
    return;
  }

  console.log(`[shelly-cloud] Starting auto cloud polling every ${intervalMs / 1000}s`);

  const pollAllCloudDevices = async () => {
    try {
      const cloudDevices = await db.select().from(shellyDevices)
        .where(eq(shellyDevices.cloudEnabled, "true"));

      if (cloudDevices.length === 0) return;

      let polled = 0;
      let failed = 0;
      for (const device of cloudDevices) {
        try {
          await pollDeviceViaCloud(device.id);
          polled++;
        } catch (e: any) {
          failed++;
        }
      }
      if (polled > 0 || failed > 0) {
        console.log(`[shelly-cloud] Auto-poll: ${polled} succeeded, ${failed} failed`);
      }
    } catch (err: any) {
      console.error("[shelly-cloud] Auto-poll error:", err.message);
    }
  };

  pollAllCloudDevices();
  autoPollingInterval = setInterval(pollAllCloudDevices, intervalMs);
}
