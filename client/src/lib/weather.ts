export interface WeatherData {
  atmosphericPressure: number;
  elevation: number;
  weatherTemp: number;
  weatherHumidity: number;
  dewPoint: number;
  latitude: number;
  longitude: number;
}

let cachedWeather: { data: WeatherData; timestamp: number } | null = null;
const CACHE_TTL = 5 * 60 * 1000;

export async function getLocationWeather(): Promise<WeatherData> {
  if (cachedWeather && Date.now() - cachedWeather.timestamp < CACHE_TTL) {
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

  const { latitude, longitude } = pos.coords;

  const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,dew_point_2m,surface_pressure&temperature_unit=fahrenheit&timezone=auto`;

  const res = await fetch(url);
  if (!res.ok) throw new Error("Weather API request failed");
  const data = await res.json();

  const current = data.current;
  const elevation = data.elevation ?? 0;

  const surfacePressureMb = current.surface_pressure;
  const atmosphericPressurePsia = surfacePressureMb * 0.0145038;

  const result: WeatherData = {
    atmosphericPressure: Math.round(atmosphericPressurePsia * 1000) / 1000,
    elevation: Math.round(elevation * 3.28084),
    weatherTemp: Math.round(current.temperature_2m * 10) / 10,
    weatherHumidity: Math.round(current.relative_humidity_2m * 10) / 10,
    dewPoint: Math.round(current.dew_point_2m * 10) / 10,
    latitude,
    longitude,
  };

  cachedWeather = { data: result, timestamp: Date.now() };
  return result;
}
