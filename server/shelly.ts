import { db } from "./db";
import { shellyDevices, shellyReadings, shellyCommands, predictiveSnapshots, predictiveAlerts } from "@shared/schema";
import { eq, and, lt, desc, gte } from "drizzle-orm";
import { runPredictiveAnalysis } from "./predictive-engine";
import { runCommissioningAnalysis } from "./predictive-commissioning";

const lastReadingInsert = new Map<string, number>();
const READING_THROTTLE_MS = 60 * 1000;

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
      if (key.startsWith("dht:")) {
        const sensorId = parseInt(key.split(":")[1]);
        if (value?.tC != null || value?.tF != null) {
          const label = mapping[`dhtTemp${sensorId}`] || `DHT Temp ${sensorId}`;
          sensors.push({
            id: 200 + sensorId,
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
            id: 300 + sensorId,
            type: "humidity",
            label,
            tC: null,
            tF: null,
            rh: value.rh,
          });
        }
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

async function shellyRpc(
  deviceIp: string,
  method: string,
  params?: any,
  authUser?: string | null,
  authPass?: string | null
): Promise<any> {
  const url = `http://${deviceIp}/rpc`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (authUser && authPass) {
    const creds = Buffer.from(`${authUser}:${authPass}`).toString("base64");
    headers["Authorization"] = `Basic ${creds}`;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ id: 1, method, params: params || {} }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json.error) throw new Error(json.error.message || JSON.stringify(json.error));
    return json.result;
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

export async function getShellyAddonStatus(
  deviceIp: string,
  authUser?: string | null,
  authPass?: string | null
): Promise<{
  reachable: boolean;
  addonSupported: boolean;
  addonEnabled: boolean;
  sensors: Array<{ key: string; type: string; name: string; value?: any }>;
  rawComponents?: any;
}> {
  try {
    const config = await shellyRpc(deviceIp, "Sys.GetConfig", {}, authUser, authPass);
    const addonEnabled = config?.device?.addon_type === "sensor" || config?.device?.addon_type != null;

    let sensors: Array<{ key: string; type: string; name: string; value?: any }> = [];
    let rawComponents: any = null;

    try {
      const status = await shellyRpc(deviceIp, "Shelly.GetStatus", {}, authUser, authPass);
      for (const [key, value] of Object.entries(status as Record<string, any>)) {
        if (key.startsWith("temperature:")) {
          sensors.push({
            key,
            type: "temperature",
            name: (value as any)?.id?.toString() || key,
            value: { tC: (value as any)?.tC, tF: (value as any)?.tF },
          });
        }
        if (key.startsWith("humidity:")) {
          sensors.push({
            key,
            type: "humidity",
            name: (value as any)?.id?.toString() || key,
            value: { rh: (value as any)?.rh },
          });
        }
      }

      const components = await shellyRpc(deviceIp, "Shelly.GetComponents", {}, authUser, authPass);
      rawComponents = components;
    } catch {}

    return {
      reachable: true,
      addonSupported: true,
      addonEnabled: addonEnabled || sensors.length > 0,
      sensors,
      rawComponents,
    };
  } catch (err: any) {
    if (err.message?.includes("abort")) {
      return { reachable: false, addonSupported: false, addonEnabled: false, sensors: [] };
    }
    return { reachable: true, addonSupported: false, addonEnabled: false, sensors: [] };
  }
}

export async function enableShellyAddon(
  deviceIp: string,
  authUser?: string | null,
  authPass?: string | null
): Promise<{ success: boolean; message: string; needsReboot: boolean }> {
  try {
    await shellyRpc(deviceIp, "Sys.SetConfig", {
      config: { device: { addon_type: "sensor" } },
    }, authUser, authPass);

    return { success: true, message: "Add-On enabled. Device needs a reboot to detect sensors.", needsReboot: true };
  } catch (err: any) {
    return { success: false, message: err.message || "Failed to enable Add-On", needsReboot: false };
  }
}

export async function rebootShellyDevice(
  deviceIp: string,
  authUser?: string | null,
  authPass?: string | null
): Promise<{ success: boolean; message: string }> {
  try {
    await shellyRpc(deviceIp, "Shelly.Reboot", {}, authUser, authPass);
    return { success: true, message: "Device is rebooting. Sensors should appear in ~10 seconds." };
  } catch (err: any) {
    return { success: false, message: err.message || "Failed to reboot" };
  }
}

export async function checkShellyFirmware(
  deviceIp: string,
  authUser?: string | null,
  authPass?: string | null
): Promise<{ currentVersion: string | null; stableUpdate: string | null; betaUpdate: string | null; hasUpdate: boolean }> {
  try {
    const status = await shellyRpc(deviceIp, "Shelly.GetStatus", {}, authUser, authPass);
    const sysStatus = status?.sys || {};
    const updates = sysStatus.available_updates || {};
    const config = await shellyRpc(deviceIp, "Sys.GetConfig", {}, authUser, authPass);
    const currentVersion = config?.device?.fw_id || null;
    return {
      currentVersion,
      stableUpdate: updates.stable?.version || null,
      betaUpdate: updates.beta?.version || null,
      hasUpdate: !!updates.stable?.version,
    };
  } catch (err: any) {
    return { currentVersion: null, stableUpdate: null, betaUpdate: null, hasUpdate: false };
  }
}

export async function updateShellyFirmware(
  deviceIp: string,
  stage?: string,
  authUser?: string | null,
  authPass?: string | null
): Promise<{ success: boolean; message: string }> {
  try {
    await shellyRpc(deviceIp, "Shelly.Update", { stage: stage || "stable" }, authUser, authPass);
    return { success: true, message: "Firmware update started. Device will reboot automatically when done (~1-2 minutes)." };
  } catch (err: any) {
    return { success: false, message: err.message || "Failed to start firmware update" };
  }
}

const lastFirmwareCheck = new Map<string, number>();
const FIRMWARE_CHECK_INTERVAL = 6 * 60 * 60 * 1000;

async function autoUpdateFirmwareIfNeeded(device: any): Promise<void> {
  const lastCheck = lastFirmwareCheck.get(device.id) || 0;
  if (Date.now() - lastCheck < FIRMWARE_CHECK_INTERVAL) return;
  lastFirmwareCheck.set(device.id, Date.now());

  const fwInfo = await checkShellyFirmware(device.deviceIp, device.authUser, device.authPass);
  if (fwInfo.hasUpdate && fwInfo.stableUpdate) {
    console.log(`[Shelly] Firmware update available for ${device.name || device.deviceIp}: ${fwInfo.stableUpdate}. Auto-updating...`);
    const updateResult = await updateShellyFirmware(device.deviceIp, "stable", device.authUser, device.authPass);
    console.log(`[Shelly] Firmware update result for ${device.name || device.deviceIp}: ${updateResult.message}`);
  }
}

export async function pollAndUpdateDevice(deviceId: string): Promise<ShellyPollResult> {
  const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, deviceId));
  if (!device) throw new Error("Shelly device not found");

  if (device.deviceType === "arduino_r4" || device.deviceType === "arduino_cloud") {
    const saved = device.lastStatus as any;
    return saved || { online: false, sensors: [], lastPollAt: new Date().toISOString() };
  }

  if (!device.deviceIp) {
    return { online: false, sensors: [], lastPollAt: new Date().toISOString() };
  }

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
    autoUpdateFirmwareIfNeeded(device).catch(err => {
      console.log(`[Shelly] Auto-update check failed for ${device.deviceIp}: ${err.message}`);
    });

    const lastInsert = lastReadingInsert.get(deviceId) || 0;
    const nowMs = Date.now();
    if (nowMs - lastInsert >= READING_THROTTLE_MS) {
      lastReadingInsert.set(deviceId, nowMs);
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
      if (device.deviceType === "arduino_r4" || device.deviceType === "arduino_cloud") {
        const saved = device.lastStatus as any;
        if (!saved) {
          results.set(device.id, { online: false, sensors: [], lastPollAt: new Date().toISOString() });
          return;
        }
        const lastPoll = saved.lastPollAt ? new Date(saved.lastPollAt).getTime() : 0;
        if (Date.now() - lastPoll > 120000 && saved.online !== false) {
          const staleStatus = { ...saved, online: false, lastPollAt: new Date().toISOString() };
          await db.update(shellyDevices)
            .set({ lastStatus: staleStatus })
            .where(eq(shellyDevices.id, device.id));
          console.log(`[shelly] Marked Arduino ${device.name} offline (stale >2min)`);
          results.set(device.id, staleStatus);
        } else {
          results.set(device.id, saved);
        }
        return;
      }
      try {
        if (!device.deviceIp) {
          results.set(device.id, { online: false, sensors: [], lastPollAt: new Date().toISOString() });
          return;
        }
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
          const lastInsert = lastReadingInsert.get(device.id) || 0;
          const nowMs = Date.now();
          if (nowMs - lastInsert >= READING_THROTTLE_MS) {
            lastReadingInsert.set(device.id, nowMs);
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
        }
        results.set(device.id, result);
      } catch {
        const offlineResult: ShellyPollResult = { online: false, sensors: [], lastPollAt: new Date().toISOString() };
        const existing = device.lastStatus as any;
        const merged = existing ? { ...existing, online: false, lastPollAt: offlineResult.lastPollAt } : offlineResult;
        await db.update(shellyDevices)
          .set({ lastStatus: merged })
          .where(eq(shellyDevices.id, device.id));
        results.set(device.id, merged);
      }
    })
  );

  return results;
}

export async function configureShellyWebhook(
  deviceIp: string,
  deviceDbId: string,
  serverBaseUrl: string,
  authUser?: string | null,
  authPass?: string | null
): Promise<{ success: boolean; message: string }> {
  const webhookUrl = `${serverBaseUrl}/api/shelly/webhook/${deviceDbId}`;

  try {
    const existing = await shellyRpc(deviceIp, "Webhook.List", {}, authUser, authPass);
    const hooks = existing?.hooks || [];
    for (const hook of hooks) {
      if (hook.urls?.[0]?.includes("/api/shelly/webhook/")) {
        await shellyRpc(deviceIp, "Webhook.Delete", { id: hook.id }, authUser, authPass);
      }
    }

    await shellyRpc(deviceIp, "Webhook.Create", {
      cid: 0,
      enable: true,
      event: "temperature.change",
      urls: [webhookUrl],
    }, authUser, authPass);

    await shellyRpc(deviceIp, "Webhook.Create", {
      cid: 0,
      enable: true,
      event: "switch.on",
      urls: [webhookUrl],
    }, authUser, authPass);

    await shellyRpc(deviceIp, "Webhook.Create", {
      cid: 0,
      enable: true,
      event: "switch.off",
      urls: [webhookUrl],
    }, authUser, authPass);

    return { success: true, message: "Webhooks configured successfully" };
  } catch (err: any) {
    return { success: false, message: err.message || "Failed to configure webhooks" };
  }
}

export async function processWebhookData(
  deviceDbId: string,
  webhookData: any
): Promise<ShellyPollResult | null> {
  const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, deviceDbId));
  if (!device) return null;

  const existing = (device.lastStatus as any) || {};
  const now = new Date().toISOString();

  if (webhookData.component?.startsWith("temperature:") || webhookData.component?.startsWith("humidity:")) {
    const sensors = existing.sensors || [];
    const compKey = webhookData.component;
    const sensorId = parseInt(compKey.split(":")[1]);

    if (compKey.startsWith("temperature:")) {
      const idx = sensors.findIndex((s: any) => s.id === sensorId && s.type === "temperature");
      const sensorEntry = {
        id: sensorId,
        type: "temperature",
        label: `Sensor ${sensorId}`,
        tC: webhookData.delta?.tC ?? webhookData.tC ?? null,
        tF: webhookData.delta?.tF ?? webhookData.tF ?? null,
        rh: null,
      };
      if (idx >= 0) sensors[idx] = sensorEntry;
      else sensors.push(sensorEntry);
    } else {
      const idx = sensors.findIndex((s: any) => s.id === sensorId && s.type === "humidity");
      const sensorEntry = {
        id: sensorId,
        type: "humidity",
        label: `Humidity ${sensorId}`,
        tC: null, tF: null,
        rh: webhookData.delta?.rh ?? webhookData.rh ?? null,
      };
      if (idx >= 0) sensors[idx] = sensorEntry;
      else sensors.push(sensorEntry);
    }

    const updated: ShellyPollResult = {
      ...existing,
      online: true,
      sensors,
      lastPollAt: now,
    };

    await db.update(shellyDevices)
      .set({ lastStatus: updated, webhookConfigured: "true" })
      .where(eq(shellyDevices.id, deviceDbId));

    const lastInsert = lastReadingInsert.get(deviceDbId) || 0;
    const nowMs = Date.now();
    if (nowMs - lastInsert >= READING_THROTTLE_MS) {
      lastReadingInsert.set(deviceDbId, nowMs);
      await db.insert(shellyReadings).values({
        deviceId: deviceDbId,
        customerId: device.customerId,
        apower: updated.apower ?? null,
        voltage: updated.voltage ?? null,
        current: updated.current ?? null,
        energyTotal: updated.energyTotal ?? null,
        deviceTempC: updated.deviceTempC ?? null,
        sensorData: sensors.length > 0 ? sensors : null,
        online: "true",
      });
    }

    return updated;
  }

  if (webhookData.component === "switch:0") {
    const updated: ShellyPollResult = {
      ...existing,
      online: true,
      lastPollAt: now,
    };

    await db.update(shellyDevices)
      .set({ lastStatus: updated })
      .where(eq(shellyDevices.id, deviceDbId));

    return updated;
  }

  return existing;
}

export async function deployShellyScript(
  deviceIp: string,
  deviceDbId: string,
  serverBaseUrl: string,
  authUser?: string | null,
  authPass?: string | null
): Promise<{ success: boolean; message: string }> {
  const statusUrl = `${serverBaseUrl}/api/shelly/push/${deviceDbId}`;
  const cmdUrl = `${serverBaseUrl}/api/shelly/commands/${deviceDbId}/pending`;

  const scriptCode = `
let PUSH_URL="${statusUrl}";
let CMD_URL="${cmdUrl}";
let fails=0;
let cmdCycle=0;
function postStatus(){
  Shelly.call("Shelly.GetStatus",{},function(res,err){
    if(err||!res){fails++;return;}
    let sw=res["switch:0"]||{};
    let d={online:true,apower:sw.apower||0,voltage:sw.voltage||0,current:sw.current||0,relayOn:sw.output||false,deviceTempC:sw.temperature?sw.temperature.tC:null,energyTotal:sw.aenergy?sw.aenergy.total:null,sensors:[]};
    let keys=Object.keys(res);
    for(let i=0;i<keys.length;i++){
      let k=keys[i];
      if(k.indexOf("temperature:")===0){let sid=Number(k.split(":")[1]);d.sensors.push({id:sid,type:"temperature",tC:res[k].tC,tF:res[k].tF});}
      if(k.indexOf("humidity:")===0){let sid=Number(k.split(":")[1]);d.sensors.push({id:sid,type:"humidity",rh:res[k].rh});}
    }
    Shelly.call("HTTP.POST",{url:PUSH_URL,body:JSON.stringify(d),content_type:"application/json",timeout:20},function(pr,pe){
      if(pe){fails++;return;}
      fails=0;
      cmdCycle++;
      if(cmdCycle%6===0){
        Shelly.call("HTTP.GET",{url:CMD_URL,timeout:10},function(cr){
          if(cr&&cr.body&&cr.body.length>2){
            try{
              let cmds=JSON.parse(cr.body);
              for(let c=0;c<cmds.length;c++){
                if(cmds[c].command==="switch.set"){Shelly.call("Switch.Set",{id:0,on:cmds[c].on});}
              }
            }catch(e){}
          }
        });
      }
    });
  });
}
Timer.set(30000,true,postStatus);
Timer.set(3000,false,postStatus);
`;

  try {
    let existingScripts: any[] = [];
    try {
      const list = await shellyRpc(deviceIp, "Script.List", {}, authUser, authPass);
      existingScripts = list?.scripts || [];
    } catch {}

    for (const s of existingScripts) {
      if (s.name === "hvacpro_push") {
        try {
          await shellyRpc(deviceIp, "Script.Stop", { id: s.id }, authUser, authPass);
        } catch {}
        await shellyRpc(deviceIp, "Script.Delete", { id: s.id }, authUser, authPass);
      }
    }

    const created = await shellyRpc(deviceIp, "Script.Create", { name: "hvacpro_push" }, authUser, authPass);
    const scriptId = created?.id;
    if (!scriptId && scriptId !== 0) return { success: false, message: "Failed to create script" };

    await shellyRpc(deviceIp, "Script.PutCode", { id: scriptId, code: scriptCode }, authUser, authPass);
    await shellyRpc(deviceIp, "Script.SetConfig", { id: scriptId, config: { enable: true } }, authUser, authPass);
    await shellyRpc(deviceIp, "Script.Start", { id: scriptId }, authUser, authPass);

    return { success: true, message: "Remote monitoring script deployed" };
  } catch (err: any) {
    return { success: false, message: err.message || "Failed to deploy script" };
  }
}

export async function queueCommand(
  deviceId: string,
  command: string,
  params: Record<string, any> = {}
): Promise<void> {
  await db.insert(shellyCommands).values({
    deviceId,
    command,
    params,
    status: "pending",
  });
}

export async function getPendingCommands(deviceId: string): Promise<any[]> {
  const pending = await db.select().from(shellyCommands)
    .where(and(
      eq(shellyCommands.deviceId, deviceId),
      eq(shellyCommands.status, "pending")
    ))
    .orderBy(shellyCommands.createdAt);

  if (pending.length > 0) {
    const ids = pending.map(c => c.id);
    for (const id of ids) {
      await db.update(shellyCommands)
        .set({ status: "sent" })
        .where(eq(shellyCommands.id, id));
    }
  }

  return pending.map(c => ({
    id: c.id,
    command: c.command,
    ...((c.params as Record<string, any>) || {}),
  }));
}

export async function processStatusPush(
  deviceDbId: string,
  pushData: any
): Promise<ShellyPollResult | null> {
  const now = new Date().toISOString();
  const sensors = (pushData.sensors || []).map((s: any) => ({
    id: s.id,
    type: s.type || "temperature",
    label: `Sensor ${s.id}`,
    tC: s.tC ?? null,
    tF: s.tF ?? null,
    rh: s.rh ?? null,
  }));

  const result: ShellyPollResult = {
    online: true,
    apower: pushData.apower ?? undefined,
    voltage: pushData.voltage ?? undefined,
    current: pushData.current ?? undefined,
    energyTotal: pushData.energyTotal ?? undefined,
    deviceTempC: pushData.deviceTempC ?? undefined,
    sensors,
    lastPollAt: now,
  };

  await db.update(shellyDevices)
    .set({
      lastStatus: { ...result, relayOn: pushData.relayOn } as any,
      webhookConfigured: "true",
    })
    .where(eq(shellyDevices.id, deviceDbId));

  const lastInsert = lastReadingInsert.get(deviceDbId) || 0;
  const nowMs = Date.now();
  if (nowMs - lastInsert >= READING_THROTTLE_MS) {
    lastReadingInsert.set(deviceDbId, nowMs);
    const [device] = await db.select({
      customerId: shellyDevices.customerId,
      sensorRoles: shellyDevices.sensorRoles,
      equipmentConfig: shellyDevices.equipmentConfig,
    }).from(shellyDevices).where(eq(shellyDevices.id, deviceDbId));
    await db.insert(shellyReadings).values({
      deviceId: deviceDbId,
      customerId: device?.customerId ?? null,
      apower: result.apower ?? null,
      voltage: result.voltage ?? null,
      current: result.current ?? null,
      energyTotal: result.energyTotal ?? null,
      deviceTempC: result.deviceTempC ?? null,
      sensorData: sensors.length > 0 ? sensors : null,
      online: "true",
    });

    runPredictiveAnalysis(
      deviceDbId,
      { ...pushData, sensors },
      device?.sensorRoles ?? null,
      device?.equipmentConfig ?? null,
      device?.customerId ?? null
    ).catch((err) => console.error(`[predictive] analysis error for ${deviceDbId}:`, err.message));

    if (device?.customerId) {
      const sensorRoles = device.sensorRoles as Record<string, string> | null;
      const roleToSensor = new Map<string, any>();
      if (sensorRoles) {
        for (const [sensorKey, role] of Object.entries(sensorRoles)) {
          const sensor = sensors.find((s: any) => {
            const typeKey = `${s.type === "temperature" ? "temperature" : s.type}:${s.id}`;
            return typeKey === sensorKey;
          });
          if (sensor) roleToSensor.set(role, sensor);
        }
      }
      runCommissioningAnalysis(
        deviceDbId,
        {
          return_air_temp_f: roleToSensor.get("return")?.tF ?? null,
          supply_air_temp_f: roleToSensor.get("supply")?.tF ?? null,
          suction_line_temp_f: roleToSensor.get("suction")?.tF ?? null,
          liquid_line_temp_f: roleToSensor.get("liquid")?.tF ?? null,
          return_air_rh: roleToSensor.get("humidity")?.rh ?? null,
          total_static_inwc: roleToSensor.get("total_static")?.inWC ?? null,
          supply_static_inwc: roleToSensor.get("supply_static")?.inWC ?? null,
          return_static_inwc: roleToSensor.get("return_static")?.inWC ?? null,
          outdoor_temp_f: pushData.outdoor_temp_f ?? null,
          operating_state: pushData.operating_state ?? "unknown",
          apower: pushData.apower ?? null,
          current: pushData.current ?? null,
        },
        device.customerId
      ).catch((err) => console.error(`[commissioning] analysis error for ${deviceDbId}:`, err.message));
    }
  }

  return result;
}

export async function getServerDeviceStatus(deviceDbId: string): Promise<ShellyPollResult> {
  const [device] = await db.select().from(shellyDevices).where(eq(shellyDevices.id, deviceDbId));
  if (!device) return { online: false, sensors: [], lastPollAt: new Date().toISOString() };

  const saved = device.lastStatus as any;
  if (!saved) return { online: false, sensors: [], lastPollAt: new Date().toISOString() };

  const lastPoll = saved.lastPollAt ? new Date(saved.lastPollAt).getTime() : 0;
  const staleMs = Date.now() - lastPoll;
  const ARDUINO_STALE_MS = 120000;
  const CLOUD_STALE_MS = 180000;

  if (device.deviceType === "arduino_r4" || device.deviceType === "arduino_cloud") {
    if (staleMs > ARDUINO_STALE_MS) {
      return { ...saved, online: false, lastPollAt: new Date().toISOString() };
    }
  } else if (device.cloudEnabled === "true") {
    if (staleMs > CLOUD_STALE_MS) {
      return { ...saved, online: false, lastPollAt: new Date().toISOString() };
    }
  }

  return saved;
}

export async function cleanupOldReadings(): Promise<{ readingsDeleted: number; commandsDeleted: number; snapshotsDeleted: number; alertsDeleted: number }> {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const readingsResult = await db.delete(shellyReadings).where(lt(shellyReadings.createdAt, thirtyDaysAgo));

  const oneHourAgo = new Date();
  oneHourAgo.setHours(oneHourAgo.getHours() - 1);
  const cmdsResult = await db.delete(shellyCommands).where(
    and(
      lt(shellyCommands.createdAt, oneHourAgo),
      eq(shellyCommands.status, "sent")
    )
  );
  const staleCmds = await db.delete(shellyCommands).where(
    and(
      lt(shellyCommands.createdAt, thirtyDaysAgo),
      eq(shellyCommands.status, "pending")
    )
  );

  const snapshotsResult = await db.delete(predictiveSnapshots).where(lt(predictiveSnapshots.createdAt, thirtyDaysAgo));

  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
  const alertsResult = await db.delete(predictiveAlerts).where(
    and(
      eq(predictiveAlerts.resolved, "true"),
      lt(predictiveAlerts.createdAt, ninetyDaysAgo)
    )
  );

  return {
    readingsDeleted: readingsResult.rowCount ?? 0,
    commandsDeleted: (cmdsResult.rowCount ?? 0) + (staleCmds.rowCount ?? 0),
    snapshotsDeleted: snapshotsResult.rowCount ?? 0,
    alertsDeleted: alertsResult.rowCount ?? 0,
  };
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
