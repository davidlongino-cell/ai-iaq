import { resolveUrl } from "@/lib/queryClient";

export interface WeatherData {
  atmosphericPressure: number;
  elevation: number;
  weatherTemp: number;
  weatherHumidity: number;
  dewPoint: number;
  latitude: number;
  longitude: number;
}

let cachedWeather: { data: WeatherData; timestamp: number; key: string } | null = null;
const CACHE_TTL = 5 * 60 * 1000;

async function fetchWeatherForCoords(latitude: number, longitude: number): Promise<WeatherData> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,dew_point_2m,surface_pressure&temperature_unit=fahrenheit&timezone=auto`;

  const res = await fetch(url);
  if (!res.ok) throw new Error("Weather API request failed");
  const data = await res.json();

  const current = data.current;
  const elevation = data.elevation ?? 0;

  const surfacePressureMb = current.surface_pressure;
  const atmosphericPressurePsia = surfacePressureMb * 0.0145038;

  return {
    atmosphericPressure: Math.round(atmosphericPressurePsia * 1000) / 1000,
    elevation: Math.round(elevation * 3.28084),
    weatherTemp: Math.round(current.temperature_2m * 10) / 10,
    weatherHumidity: Math.round(current.relative_humidity_2m * 10) / 10,
    dewPoint: Math.round(current.dew_point_2m * 10) / 10,
    latitude,
    longitude,
  };
}

export async function getLocationWeather(): Promise<WeatherData> {
  const cacheKey = "gps";
  if (cachedWeather && cachedWeather.key === cacheKey && Date.now() - cachedWeather.timestamp < CACHE_TTL) {
    return cachedWeather.data;
  }

  const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation not supported"));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: false,
      timeout: 5000,
      maximumAge: 300000,
    });
  });

  const result = await fetchWeatherForCoords(pos.coords.latitude, pos.coords.longitude);
  cachedWeather = { data: result, timestamp: Date.now(), key: cacheKey };
  return result;
}

export async function getWeatherByAddress(address: string): Promise<WeatherData> {
  const cacheKey = `addr:${address}`;
  if (cachedWeather && cachedWeather.key === cacheKey && Date.now() - cachedWeather.timestamp < CACHE_TTL) {
    return cachedWeather.data;
  }

  const res = await fetch(resolveUrl(`/api/geocode-weather?address=${encodeURIComponent(address)}`));
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: "Geocoding failed" }));
    throw new Error(err.message || "Could not get weather for address");
  }
  const data = await res.json();

  const result = await fetchWeatherForCoords(data.latitude, data.longitude);
  cachedWeather = { data: result, timestamp: Date.now(), key: cacheKey };
  return result;
}
