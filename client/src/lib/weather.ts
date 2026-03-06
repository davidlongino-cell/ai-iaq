export interface WeatherData {
  atmosphericPressure: number;
  elevation: number;
  weatherTemp: number;
  weatherHumidity: number;
  dewPoint: number;
  latitude: number;
  longitude: number;
}

export async function getLocationWeather(): Promise<WeatherData> {
  const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation not supported"));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 60000,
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
