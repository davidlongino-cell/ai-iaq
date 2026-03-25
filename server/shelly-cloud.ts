import { db } from "./db";
import { shellyDevices, shellyReadings, customers, commissioningBaselines, equipment } from "@shared/schema";
import { eq, and, desc } from "drizzle-orm";
import { ai } from "./replit_integrations/image/client";
import { runPredictiveAnalysis } from "./predictive-engine";

const SHELLY_CLOUD_AUTH_KEY = process.env.SHELLY_CLOUD_AUTH_KEY || "";
const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY || "";

interface WeatherData {
  temperature: number;
  humidity: number;
  dewPoint: number;
  surfacePressure: number;
}

const weatherCache = new Map<string, { data: WeatherData; fetchedAt: number }>();
const WEATHER_CACHE_TTL = 10 * 60 * 1000;

async function geocodeAndCacheCustomer(customerId: string): Promise<{ lat: number; lng: number } | null> {
  const [customer] = await db.select().from(customers).where(eq(customers.id, customerId));
  if (!customer || !customer.address) return null;

  if (customer.latitude != null && customer.longitude != null) {
    return { lat: customer.latitude, lng: customer.longitude };
  }

  if (!GOOGLE_MAPS_API_KEY) return null;

  try {
    const geocodeUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(customer.address)}&key=${GOOGLE_MAPS_API_KEY}`;
    const res = await fetch(geocodeUrl);
    const data = await res.json() as any;
    if (!data.results?.length) return null;

    const { lat, lng } = data.results[0].geometry.location;
    await db.update(customers)
      .set({ latitude: lat, longitude: lng })
      .where(eq(customers.id, customerId));

    console.log(`[weather] Geocoded "${customer.name}" → ${lat.toFixed(4)}, ${lng.toFixed(4)}`);
    return { lat, lng };
  } catch (e: any) {
    console.error(`[weather] Geocode failed for "${customer.address}":`, e.message);
    return null;
  }
}

async function fetchWeatherForCoords(lat: number, lng: number): Promise<WeatherData | null> {
  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = weatherCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < WEATHER_CACHE_TTL) {
    return cached.data;
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,dew_point_2m,surface_pressure&temperature_unit=fahrenheit&timezone=auto`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = await res.json() as any;
    const current = json.current;
    if (!current) return null;

    const data: WeatherData = {
      temperature: current.temperature_2m,
      humidity: current.relative_humidity_2m,
      dewPoint: current.dew_point_2m,
      surfacePressure: current.surface_pressure,
    };

    weatherCache.set(cacheKey, { data, fetchedAt: Date.now() });
    return data;
  } catch (e: any) {
    console.error(`[weather] Fetch failed for ${lat},${lng}:`, e.message);
    return null;
  }
}

export async function getWeatherForDevice(deviceDbId: string): Promise<WeatherData | null> {
  const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, deviceDbId));
  if (!device?.customerId) return null;

  const coords = await geocodeAndCacheCustomer(device.customerId);
  if (!coords) return null;

  return fetchWeatherForCoords(coords.lat, coords.lng);
}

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
      const allKeys = Object.keys(deviceData).filter(k => !k.startsWith("_") && k !== "cloud" && k !== "sys" && k !== "wifi" && k !== "ble" && k !== "mqtt");
      console.log(`[shelly-cloud] Discovered device ${deviceId} (${info.model || "unknown"} "${info.name || ""}") — keys: ${allKeys.join(", ") || "none"}`);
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

  const statusKeys = Object.keys(deviceStatus);
  const sensorKeys = statusKeys.filter(k =>
    k.startsWith("temperature:") || k.startsWith("humidity:") || k.startsWith("dht:")
  );

  if (sensorKeys.length > 0) {
    console.log(`[shelly-cloud] Device ${cloudDeviceId} sensor components: ${sensorKeys.join(", ")}`);
  } else if (statusKeys.length > 0) {
    console.log(`[shelly-cloud] Device ${cloudDeviceId} status keys (no sensors found): ${statusKeys.join(", ")}`);
  }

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
    if (key.startsWith("dht:")) {
      const sensorId = parseInt(key.split(":")[1]);
      const dhtTempId = 200 + sensorId;
      const dhtHumId = 300 + sensorId;
      if (value?.tC != null || value?.tF != null) {
        const label = mapping[`dhtTemp${sensorId}`] || `DHT Temp ${sensorId}`;
        sensors.push({
          id: dhtTempId,
          type: "temperature",
          label,
          tC: value.tC ?? null,
          tF: value.tF ?? null,
          rh: null,
        });
      }
      if (value?.rh != null) {
        const label = mapping[`dhtHumidity${sensorId}`] || `DHT Humidity ${sensorId}`;
        sensors.push({
          id: dhtHumId,
          type: "humidity",
          label,
          tC: null,
          tF: null,
          rh: value.rh,
        });
      }
      console.log(`[shelly-cloud] DHT sensor detected: dht:${sensorId} → tC=${value?.tC} tF=${value?.tF} rh=${value?.rh}`);
    }
  }

  return {
    online: data.online === true || (data.cloud?.connected === true),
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

interface AiStateResult {
  state: string;
  label: string;
  insight: string;
  confidence: string;
  classifiedAt: string;
}

const aiStateCache = new Map<string, { result: AiStateResult; at: number }>();
const AI_STATE_TTL = 75_000;
const aiInFlight = new Set<string>();

export async function classifySystemStateWithAI(
  deviceDbId: string,
  lastStatus: any,
  sensorRoles: Record<string, string>,
  customerId: string | null,
): Promise<AiStateResult | null> {
  const cached = aiStateCache.get(deviceDbId);
  if (cached && Date.now() - cached.at < AI_STATE_TTL) return cached.result;
  if (aiInFlight.has(deviceDbId)) return cached?.result ?? null;

  aiInFlight.add(deviceDbId);
  try {
    const sensorReadings: Record<string, number | null> = {};
    if (lastStatus.sensors) {
      for (const s of lastStatus.sensors) {
        const key = s.type === "static_pressure"
          ? `static_pressure:${s.id}`
          : `${s.type === "temperature" ? "temperature" : "humidity"}:${s.id}`;
        const role = sensorRoles[key] || sensorRoles[String(s.id)] || sensorRoles[s.label];
        if (role) {
          if (s.type === "temperature") sensorReadings[`${role}_temp_F`] = s.tF;
          if (s.rh != null) sensorReadings[`${role}_humidity`] = s.rh;
          if (s.type === "static_pressure" && s.inWC != null) sensorReadings[`${role}_inWC`] = s.inWC;
        } else if (s.type === "static_pressure" && s.inWC != null) {
          sensorReadings[`static_pressure_inWC`] = s.inWC;
        }
      }
    }

    const deviceTempF = lastStatus.deviceTempC != null ? (lastStatus.deviceTempC * 9 / 5) + 32 : null;
    const includeDeviceTemp = deviceTempF != null && deviceTempF > 180;

    let equipInfo = "";
    if (customerId) {
      const baselines = await db.select().from(commissioningBaselines)
        .where(and(
          eq(commissioningBaselines.customerId, customerId),
          eq(commissioningBaselines.isActive, "true")
        ))
        .orderBy(desc(commissioningBaselines.createdAt))
        .limit(1);

      if (baselines.length > 0) {
        const b = baselines[0];
        const parts: string[] = [];
        if (b.tonnage) parts.push(`${b.tonnage} ton`);
        if (b.seerRating) parts.push(`${b.seerRating} SEER`);
        if (b.systemType) parts.push(b.systemType);
        if (b.refrigerantType) parts.push(b.refrigerantType);
        if (b.condenserPower) parts.push(`baseline power: ${b.condenserPower}W`);
        if (parts.length) equipInfo = `\nEQUIPMENT: ${parts.join(", ")}`;
      } else {
        const custEquip = await db.select().from(equipment)
          .where(eq(equipment.customerId, customerId)).limit(1);
        if (custEquip.length > 0) {
          const specs = custEquip[0].specs as any;
          const parts: string[] = [];
          if (specs?.tonnage) parts.push(`${specs.tonnage} ton`);
          if (specs?.seerRating) parts.push(`${specs.seerRating} SEER`);
          if (custEquip[0].type) parts.push(custEquip[0].type);
          if (parts.length) equipInfo = `\nEQUIPMENT: ${parts.join(", ")}`;
        }
      }
    }

    const dataLines: string[] = [];
    if (lastStatus.ctClamp?.amps != null) {
      dataLines.push(`CT Clamp Current: ${lastStatus.ctClamp.amps}A (${lastStatus.ctClamp.watts}W)`);
    }
    if (includeDeviceTemp) dataLines.push(`Device internal temp: ${deviceTempF!.toFixed(0)}°F (OVERHEATING ALERT)`);
    if (lastStatus.weather) {
      dataLines.push(`Outdoor: ${lastStatus.weather.outdoorTemp}°F, ${lastStatus.weather.outdoorHumidity}% RH`);
    }
    const sensorKeys = Object.keys(sensorReadings);
    if (sensorKeys.length > 0) {
      for (const k of sensorKeys) {
        dataLines.push(`Sensor ${k}: ${sensorReadings[k]}`);
      }
    }

    const prompt = `You are an HVAC system state classifier. Classify the operating state of this HVAC system from live sensor data. Use CT clamp current draw (if available) along with temperature sensors, static pressure, humidity, and weather data. Respond ONLY with valid JSON, no markdown.
${equipInfo}

LIVE DATA:
${dataLines.join("\n")}

Classify into exactly ONE state and provide a short technician insight (1 sentence).

IMPORTANT classification rules:
- ALWAYS classify with whatever data is available. Never refuse to classify. If you only have return air temp, classify as "standby" (if temp is stable/room temp range) or "running_unknown" (if temp suggests activity).
- If you have supply AND return temperatures, you MUST classify based on temperature split — do NOT say data is insufficient:
  - Cooling: supply significantly cooler than return (typically 15-22°F split), or suction line is cold
  - Heating: supply warmer than return (split > 8°F), or liquid/suction lines are warm
  - Fan only: small temp split (< 8°F) with blower running
- Static pressure (inWC) above 0.05 inWC indicates the blower is running and there IS airflow.
- CT clamp reading 0A does NOT necessarily mean the system is off — it may only monitor the condenser. Check static pressure and temperature split before concluding the system is off.
- Idle/standby: no meaningful temperature differential AND no static pressure AND no CT clamp draw

States: "cooling", "heating", "fan_only", "defrost", "standby", "idle", "running_unknown"${includeDeviceTemp ? ', "overheat_alert"' : ""}

LABEL rules — the "label" field MUST be one of these exact values:
cooling → "Cooling Mode", heating → "Heating Mode", fan_only → "Fan Only Mode", defrost → "Defrost Cycle", standby → "Standby", idle → "Idle", running_unknown → "Monitoring"${includeDeviceTemp ? ', overheat_alert → "OVERHEAT ALERT"' : ""}
NEVER use labels like "Data Insufficient" or "Unknown" — always pick the best-fit state.

Respond: {"state":"...","label":"...","insight":"...","confidence":"high|medium|low"}`;

    const aiTimeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("AI classification timeout (8s)")), 8000)
    );

    const response = await Promise.race([
      ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      }),
      aiTimeout,
    ]);

    const text = response.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const parsed = JSON.parse(jsonMatch[0]);
    const result: AiStateResult = {
      state: parsed.state || "unknown",
      label: parsed.label || parsed.state || "Unknown",
      insight: parsed.insight || "",
      confidence: parsed.confidence || "low",
      classifiedAt: new Date().toISOString(),
    };

    aiStateCache.set(deviceDbId, { result, at: Date.now() });
    return result;
  } catch (err: any) {
    console.error(`[ai-state] Classification failed for ${deviceDbId}:`, err.message);
    return null;
  } finally {
    aiInFlight.delete(deviceDbId);
  }
}

export async function pollDeviceViaCloud(deviceDbId: string): Promise<ShellyCloudStatusResult | null> {
  const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, deviceDbId));
  if (!device || device.cloudEnabled !== "true" || device.isActive === "false" || !device.cloudDeviceId || !device.cloudServer || device.deviceType === "arduino_r4" || device.deviceType === "arduino_cloud") {
    return null;
  }

  try {
    const status = await getCloudDeviceStatus(device.cloudServer, device.cloudDeviceId, device.sensorMapping);

    let weather: WeatherData | null = null;
    if (device.customerId) {
      const coords = await geocodeAndCacheCustomer(device.customerId);
      if (coords) {
        weather = await fetchWeatherForCoords(coords.lat, coords.lng);
      }
    }

    const lastStatus: any = {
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
    };

    if (weather) {
      lastStatus.weather = {
        outdoorTemp: weather.temperature,
        outdoorHumidity: weather.humidity,
        dewPoint: weather.dewPoint,
      };
    }

    const cachedAi = aiStateCache.get(deviceDbId);
    if (cachedAi) {
      lastStatus.aiState = cachedAi.result;
    } else {
      const existingLastStatus = device.lastStatus as any;
      if (existingLastStatus?.aiState) {
        lastStatus.aiState = existingLastStatus.aiState;
      }
    }

    await db.update(shellyDevices)
      .set({ lastStatus })
      .where(eq(shellyDevices.id, deviceDbId));

    const sensorRoles = (device.sensorRoles as Record<string, string>) || {};
    classifySystemStateWithAI(deviceDbId, lastStatus, sensorRoles, device.customerId)
      .then(aiResult => {
        if (aiResult) {
          lastStatus.aiState = aiResult;
          db.update(shellyDevices)
            .set({ lastStatus })
            .where(eq(shellyDevices.id, deviceDbId))
            .then(() => console.log(`[ai-state] ${device.name}: ${aiResult.state} (${aiResult.confidence}) — ${aiResult.insight}`))
            .catch(() => {});
        }
      })
      .catch(() => {});

    const sensors = status.sensors || [];
    db.insert(shellyReadings).values({
      deviceId: deviceDbId,
      customerId: device.customerId ?? null,
      apower: status.apower ?? null,
      voltage: status.voltage ?? null,
      current: status.current ?? null,
      energyTotal: status.energyTotal ?? null,
      deviceTempC: status.deviceTempC ?? null,
      sensorData: sensors.length > 0 ? sensors : null,
      online: "true",
    }).then(() => {
      console.log(`[shelly-cloud] Saved reading for ${device.name}`);
    }).catch((err) => {
      console.error(`[shelly-cloud] Failed to save reading for ${device.name}:`, err.message);
    });

    runPredictiveAnalysis(
      deviceDbId,
      { ...lastStatus, sensors },
      sensorRoles,
      (device.equipmentConfig as any) ?? null,
      device.customerId ?? null
    ).then(() => {
      console.log(`[predictive] Cloud analysis complete for ${device.name}`);
    }).catch((err) => {
      console.error(`[predictive] Cloud analysis error for ${device.name}:`, err.message);
    });

    return status;
  } catch (err: any) {
    console.error(`[shelly-cloud] Poll failed for ${deviceDbId}:`, err.message);
    const existingStatus = device.lastStatus as any;
    if (existingStatus) {
      const offlineStatus = { ...existingStatus, online: false, lastPollAt: new Date().toISOString() };
      await db.update(shellyDevices)
        .set({ lastStatus: offlineStatus })
        .where(eq(shellyDevices.id, deviceDbId));
      console.log(`[shelly-cloud] Marked ${device.name} offline after failed poll`);
    }
    return null;
  }
}

export async function discoverCloudDevices(server: string): Promise<ShellyCloudDeviceInfo[]> {
  if (!SHELLY_CLOUD_AUTH_KEY) {
    throw new Error("Shelly Cloud auth key not configured");
  }
  return getCloudDevices(server);
}

export async function autoLinkAllDevices(server: string, customerId?: string): Promise<{ linked: number; created: number; skipped: number; errors: string[] }> {
  if (!SHELLY_CLOUD_AUTH_KEY) {
    throw new Error("Shelly Cloud auth key not configured");
  }

  const cloudDevices = await getCloudDevices(server);
  if (cloudDevices.length === 0) {
    return { linked: 0, created: 0, skipped: 0, errors: ["No cloud devices found"] };
  }

  console.log(`[shelly-cloud] Auto-link: found ${cloudDevices.length} cloud device(s): ${cloudDevices.map(d => `${d.id} (${d.name})`).join(", ")}`);

  const allDbDevices = await db.select().from(shellyDevices);
  const unlinkable = allDbDevices.filter(d => (d.cloudEnabled !== "true" || !d.cloudDeviceId) && d.deviceType !== "arduino_r4" && d.deviceType !== "arduino_cloud");

  let linked = 0;
  let created = 0;
  let skipped = 0;
  const errors: string[] = [];

  const matchedCloudIds = new Set<string>();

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
          matchedCloudIds.add(solo.id);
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
      matchedCloudIds.add(match.id);
      linked++;
    } catch (e: any) {
      errors.push(`Failed to link ${dbDevice.name}: ${e.message}`);
    }
  }

  for (const d of allDbDevices) {
    if (d.cloudDeviceId) matchedCloudIds.add(d.cloudDeviceId);
  }

  const unmatchedCloud = cloudDevices.filter(cd => !matchedCloudIds.has(cd.id));
  for (const cloudDev of unmatchedCloud) {
    try {
      const newId = crypto.randomUUID();
      await db.insert(shellyDevices).values({
        id: newId,
        name: cloudDev.name || `Shelly ${cloudDev.id.slice(-6)}`,
        deviceIp: "",
        cloudDeviceId: cloudDev.id,
        cloudServer: cloudDev.server || server,
        cloudEnabled: "true",
        customerId: customerId || null,
        sensorRoles: {},
      });
      console.log(`[shelly-cloud] Auto-link: created new device "${cloudDev.name}" (cloud ID: ${cloudDev.id}) → DB ID: ${newId}`);
      created++;
    } catch (e: any) {
      errors.push(`Failed to create device for cloud ${cloudDev.name}: ${e.message}`);
    }
  }

  return { linked, created, skipped, errors };
}

export function isCloudConfigured(): boolean {
  return !!SHELLY_CLOUD_AUTH_KEY;
}

let autoPollingInterval: ReturnType<typeof setInterval> | null = null;

export function startAutoCloudPolling(intervalMs = 60000) {
  if (autoPollingInterval) {
    clearInterval(autoPollingInterval);
  }

  const hasShelly = !!SHELLY_CLOUD_AUTH_KEY;
  const hasArduino = !!(process.env.ARDUINO_CLOUD_CLIENT_ID && process.env.ARDUINO_CLOUD_CLIENT_SECRET);

  if (!hasShelly && !hasArduino) {
    console.log("[shelly-cloud] No cloud auth keys configured, skipping auto-polling");
    return;
  }

  console.log(`[shelly-cloud] Starting auto cloud polling every ${intervalMs / 1000}s (shelly=${hasShelly}, arduino=${hasArduino})`);

  const pollAllCloudDevices = async () => {
    try {
      const allDevices = await db.select().from(shellyDevices);
      const cloudDevices = allDevices.filter(d => d.cloudEnabled === "true" && d.isActive !== "false" && d.deviceType !== "arduino_r4" && d.deviceType !== "arduino_cloud");

      if (hasShelly && allDevices.length > cloudDevices.length) {
        const skippedDevices = allDevices.filter(d => d.cloudEnabled !== "true");
        console.log(`[shelly-cloud] Poll: ${cloudDevices.length} cloud-enabled, ${skippedDevices.length} skipped: ${skippedDevices.map(d => `${d.name}(enabled=${d.cloudEnabled},cloudId=${d.cloudDeviceId || "none"})`).join(", ")}`);
      }

      if (hasShelly && cloudDevices.length > 0) {
        const activeCloudDevices = cloudDevices.filter(d => d.isActive !== "false");
        const byCloudId = new Map<string, typeof activeCloudDevices>();
        for (const device of activeCloudDevices) {
          if (!device.cloudDeviceId) continue;
          const key = `${device.cloudServer}|${device.cloudDeviceId}`;
          if (!byCloudId.has(key)) byCloudId.set(key, []);
          byCloudId.get(key)!.push(device);
        }

        let polled = 0;
        let failed = 0;
        for (const [, devices] of byCloudId) {
          const primary = devices[0];
          try {
            const status = await pollDeviceViaCloud(primary.id);
            if (!status) {
              for (const failedDevice of devices) {
                const existingStatus = failedDevice.lastStatus as any;
                if (existingStatus && existingStatus.online !== false) {
                  const offlineStatus = { ...existingStatus, online: false, lastPollAt: new Date().toISOString() };
                  await db.update(shellyDevices)
                    .set({ lastStatus: offlineStatus })
                    .where(eq(shellyDevices.id, failedDevice.id));
                }
              }
              failed += devices.length;
            } else {
              polled++;
              if (devices.length > 1) {
                const [polledDevice] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, primary.id));
                if (polledDevice?.lastStatus) {
                  for (let i = 1; i < devices.length; i++) {
                    let weather: WeatherData | null = null;
                    if (devices[i].customerId) {
                      const coords = await geocodeAndCacheCustomer(devices[i].customerId);
                      if (coords) weather = await fetchWeatherForCoords(coords.lat, coords.lng);
                    }
                    const sharedStatus: any = { ...(polledDevice.lastStatus as any) };
                    if (weather) {
                      sharedStatus.weather = {
                        outdoorTemp: weather.temperature,
                        outdoorHumidity: weather.humidity,
                        dewPoint: weather.dewPoint,
                      };
                    }
                    await db.update(shellyDevices)
                      .set({ lastStatus: sharedStatus })
                      .where(eq(shellyDevices.id, devices[i].id));

                    const secondarySensors = status.sensors || [];
                    db.insert(shellyReadings).values({
                      deviceId: devices[i].id,
                      customerId: devices[i].customerId ?? null,
                      apower: status.apower ?? null,
                      voltage: status.voltage ?? null,
                      current: status.current ?? null,
                      energyTotal: status.energyTotal ?? null,
                      deviceTempC: status.deviceTempC ?? null,
                      sensorData: secondarySensors.length > 0 ? secondarySensors : null,
                      online: "true",
                    }).then(() => {
                      console.log(`[shelly-cloud] Saved reading for ${devices[i].name} (shared)`);
                    }).catch(() => {});

                    const secondaryRoles = (devices[i].sensorRoles as Record<string, string>) || {};
                    runPredictiveAnalysis(
                      devices[i].id,
                      { ...sharedStatus, sensors: secondarySensors },
                      secondaryRoles,
                      (devices[i].equipmentConfig as any) ?? null,
                      devices[i].customerId ?? null
                    ).then(() => {
                      console.log(`[predictive] Cloud analysis complete for ${devices[i].name} (shared)`);
                    }).catch(() => {});

                    polled++;
                  }
                }
              }
            }
          } catch (e: any) {
            for (const failedDevice of devices) {
              const existingStatus = failedDevice.lastStatus as any;
              if (existingStatus) {
                const offlineStatus = { ...existingStatus, online: false, lastPollAt: new Date().toISOString() };
                await db.update(shellyDevices)
                  .set({ lastStatus: offlineStatus })
                  .where(eq(shellyDevices.id, failedDevice.id));
              }
            }
            failed += devices.length;
          }
        }
        if (polled > 0 || failed > 0) {
          console.log(`[shelly-cloud] Auto-poll: ${polled} succeeded, ${failed} failed`);
        }
      }

      const arduinoCloudDevices = allDevices.filter(d => {
        const ls = d.lastStatus as any;
        return ls?.arduinoCloud?.thingId;
      });

      if (arduinoCloudDevices.length > 0) {
        let acPolled = 0;
        let acFailed = 0;
        try {
          const { isConfigured, fetchThingReadings, safeParseFloat } = await import("./arduino-cloud");
          if (isConfigured()) {
            for (const device of arduinoCloudDevices) {
              try {
                const ls = device.lastStatus as any;
                const thingId = ls.arduinoCloud.thingId;
                const readings = await fetchThingReadings(thingId);

                const sensorData: any[] = [];
                let ctAmps: number | null = null;
                let ctWatts: number | null = null;

                for (const prop of readings.properties) {
                  const vn = (prop.variable_name || prop.name || "").toLowerCase();
                  const val = prop.last_value;
                  if (vn.includes("ct_amps") || vn.includes("ctamps") || vn.includes("current")) {
                    ctAmps = safeParseFloat(val);
                  } else if (vn.includes("ct_watts") || vn.includes("ctwatts") || vn.includes("power") || vn.includes("watt")) {
                    ctWatts = safeParseFloat(val);
                  } else if (vn.includes("temp") || vn.includes("ds18b20")) {
                    const tC = safeParseFloat(val);
                    if (tC != null) sensorData.push({ id: prop.name, type: "temperature", label: prop.name, tC, tF: tC * 9 / 5 + 32, source: "arduino_cloud" });
                  } else if (vn.includes("humid") || vn.includes("rh")) {
                    const rh = safeParseFloat(val);
                    if (rh != null) sensorData.push({ id: prop.name, type: "humidity", label: prop.name, rh, source: "arduino_cloud" });
                  } else if (vn.includes("pressure") || vn.includes("psi")) {
                    const psi = safeParseFloat(val);
                    if (psi != null) sensorData.push({ id: prop.name, type: "pressure", label: prop.name, psi, source: "arduino_cloud" });
                  }
                }

                if (ctAmps != null && ctWatts == null) ctWatts = ctAmps * 240;

                await db.insert(shellyReadings).values({
                  deviceId: device.id,
                  customerId: device.customerId || null,
                  apower: ctWatts,
                  current: ctAmps,
                  voltage: null,
                  energyTotal: null,
                  deviceTempC: null,
                  sensorData,
                  online: "true",
                });

                const newStatus: any = {
                  ...ls,
                  online: true,
                  sensors: sensorData,
                  lastPollAt: new Date().toISOString(),
                  ctClamp: ctAmps != null ? { amps: ctAmps, watts: ctWatts } : ls.ctClamp || null,
                  arduinoCloud: { ...ls.arduinoCloud, lastFetched: new Date().toISOString(), thingName: readings.thingName },
                };

                if (ls.aiState) newStatus.aiState = ls.aiState;

                await db.update(shellyDevices).set({ lastStatus: newStatus }).where(eq(shellyDevices.id, device.id));

                const sensorRoles = (device.sensorRoles as Record<string, string>) || {};
                classifySystemStateWithAI(device.id, newStatus, sensorRoles, device.customerId)
                  .then(aiResult => {
                    if (aiResult) {
                      newStatus.aiState = aiResult;
                      db.update(shellyDevices).set({ lastStatus: newStatus }).where(eq(shellyDevices.id, device.id)).catch(() => {});
                    }
                  })
                  .catch(() => {});

                acPolled++;
              } catch (e: any) {
                console.error(`[arduino-cloud] Poll ${device.name} failed:`, e.message);
                const ls = device.lastStatus as any;
                if (ls) {
                  const offlineStatus = { ...ls, online: false, lastPollAt: new Date().toISOString() };
                  await db.update(shellyDevices).set({ lastStatus: offlineStatus }).where(eq(shellyDevices.id, device.id));
                }
                acFailed++;
              }
            }
            if (acPolled > 0 || acFailed > 0) {
              console.log(`[arduino-cloud] Auto-poll: ${acPolled} succeeded, ${acFailed} failed`);
            }
          }
        } catch (e: any) {
          console.error("[arduino-cloud] Auto-poll module error:", e.message);
        }
      }
    } catch (err: any) {
      console.error("[shelly-cloud] Auto-poll error:", err.message);
    }
  };

  pollAllCloudDevices();
  autoPollingInterval = setInterval(pollAllCloudDevices, intervalMs);
}
