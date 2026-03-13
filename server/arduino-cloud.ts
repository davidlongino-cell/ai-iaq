import fetch from "node-fetch";

const API_BASE = "https://api2.arduino.cc/iot/v2";
const TOKEN_URL = "https://api2.arduino.cc/iot/v1/clients/token";

let cachedToken: { token: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 30000) {
    return cachedToken.token;
  }

  const clientId = process.env.ARDUINO_CLOUD_CLIENT_ID?.trim();
  const clientSecret = process.env.ARDUINO_CLOUD_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret) {
    throw new Error("Arduino Cloud credentials not configured");
  }

  const resp = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
      audience: "https://api2.arduino.cc/iot",
    }).toString(),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Arduino Cloud token error ${resp.status}: ${text}`);
  }

  const data = (await resp.json()) as any;
  cachedToken = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in || 300) * 1000,
  };

  console.log("[arduino-cloud] Token acquired, expires in", data.expires_in, "s");
  return cachedToken.token;
}

export function safeParseFloat(val: any): number | null {
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  const n = parseFloat(val);
  return Number.isFinite(n) ? n : null;
}

async function apiCall(path: string, method = "GET", body?: any, retried = false): Promise<any> {
  const token = await getAccessToken();
  const opts: any = {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  };
  if (body) opts.body = JSON.stringify(body);

  const resp = await fetch(`${API_BASE}${path}`, opts);
  if (resp.status === 401 && !retried) {
    cachedToken = null;
    return apiCall(path, method, body, true);
  }
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Arduino Cloud API ${resp.status}: ${text}`);
  }
  return resp.json();
}

export async function listDevices(): Promise<any[]> {
  return apiCall("/devices");
}

export async function getDevice(deviceId: string): Promise<any> {
  return apiCall(`/devices/${deviceId}`);
}

export async function listThings(): Promise<any[]> {
  return apiCall("/things");
}

export async function getThing(thingId: string): Promise<any> {
  return apiCall(`/things/${thingId}`);
}

export async function getThingProperties(thingId: string): Promise<any[]> {
  return apiCall(`/things/${thingId}/properties`);
}

export async function getPropertyValue(thingId: string, propertyId: string): Promise<any> {
  return apiCall(`/things/${thingId}/properties/${propertyId}`);
}

export async function getPropertyTimeseries(
  thingId: string,
  propertyId: string,
  from: string,
  to: string
): Promise<any> {
  return apiCall(`/things/${thingId}/properties/${propertyId}/timeseries?from=${from}&to=${to}`);
}

export async function getLastValues(thingId: string): Promise<any[]> {
  const props = await getThingProperties(thingId);
  return props.map((p: any) => ({
    name: p.name,
    variable_name: p.variable_name,
    type: p.type,
    last_value: p.last_value,
    value_updated_at: p.value_updated_at,
    id: p.id,
  }));
}

export interface ArduinoCloudReadings {
  thingId: string;
  thingName: string;
  deviceId: string;
  properties: Array<{
    name: string;
    variable_name: string;
    type: string;
    last_value: any;
    value_updated_at: string;
  }>;
}

export async function fetchThingReadings(thingId: string): Promise<ArduinoCloudReadings> {
  const thing = await getThing(thingId);
  const props = await getLastValues(thingId);

  return {
    thingId: thing.id,
    thingName: thing.name || "Unknown Thing",
    deviceId: thing.device_id || "",
    properties: props,
  };
}

export async function discoverThingsWithSensors(): Promise<any[]> {
  const things = await listThings();
  const results: any[] = [];

  for (const thing of things) {
    try {
      const props = await getThingProperties(thing.id);
      const sensorProps = props.filter((p: any) =>
        ["FLOAT", "INT", "TEMPERATURE", "RELATIVE_HUMIDITY", "ANALOG"].includes(p.type?.toUpperCase?.() || "")
        || /temp|humid|current|amp|watt|pressure|ct/i.test(p.variable_name || "")
      );

      results.push({
        thingId: thing.id,
        thingName: thing.name,
        deviceId: thing.device_id,
        deviceName: thing.device_name,
        propertyCount: props.length,
        sensorProperties: sensorProps.map((p: any) => ({
          id: p.id,
          name: p.name,
          variable_name: p.variable_name,
          type: p.type,
          last_value: p.last_value,
        })),
      });
    } catch {
      results.push({
        thingId: thing.id,
        thingName: thing.name,
        deviceId: thing.device_id,
        deviceName: thing.device_name,
        propertyCount: 0,
        sensorProperties: [],
        error: "Could not fetch properties",
      });
    }
  }

  return results;
}

export function isConfigured(): boolean {
  return !!(process.env.ARDUINO_CLOUD_CLIENT_ID && process.env.ARDUINO_CLOUD_CLIENT_SECRET);
}
