import { Cloud, CloudDrizzle, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Moon, Sun, type LucideIcon } from 'lucide-react';
import type { WeatherOutput, WeatherStatus } from 'zebar';

const ICONS: Record<WeatherStatus, LucideIcon> = {
  clear_day: Sun,
  clear_night: Moon,
  cloudy_day: CloudSun,
  cloudy_night: CloudMoon,
  light_rain_day: CloudDrizzle,
  light_rain_night: CloudDrizzle,
  heavy_rain_day: CloudRain,
  heavy_rain_night: CloudRain,
  snow_day: CloudSnow,
  snow_night: CloudSnow,
  thunder_day: CloudLightning,
  thunder_night: CloudLightning,
};

const LABELS: Record<WeatherStatus, string> = {
  clear_day: 'Cerah',
  clear_night: 'Cerah',
  cloudy_day: 'Berawan',
  cloudy_night: 'Berawan',
  light_rain_day: 'Gerimis',
  light_rain_night: 'Gerimis',
  heavy_rain_day: 'Hujan',
  heavy_rain_night: 'Hujan',
  snow_day: 'Salju',
  snow_night: 'Salju',
  thunder_day: 'Badai petir',
  thunder_night: 'Badai petir',
};

/**
 * Temperature, condition and approximate city. The city comes from Zebar's ip provider
 * (public IP geolocation), the same way the weather provider picks its location.
 */
export function WeatherChip({ weather, city }: { weather: WeatherOutput | null | undefined; city?: string }) {
  if (!weather) return null;
  const Icon = ICONS[weather.status] ?? Cloud;
  return (
    <div className="weather-chip" title={`${LABELS[weather.status] ?? ''}, angin ${Math.round(weather.windSpeed)} km/j`}>
      <Icon size={18} />
      <span className="weather-temp">{Math.round(weather.celsiusTemp)}°</span>
      <span className="weather-text">
        <span className="weather-label">{LABELS[weather.status]}</span>
        {city && <span className="weather-city">{city}</span>}
      </span>
    </div>
  );
}
