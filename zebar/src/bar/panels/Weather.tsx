import { Cloud, CloudDrizzle, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Moon, Sun, type LucideIcon } from 'lucide-react';
import type { WeatherOutput, WeatherStatus } from 'zebar';
import { useLang, type Key } from '../../shared/i18n';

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

const LABELS: Record<string, Key> = {
  clear_day: 'weather.clear',
  clear_night: 'weather.clear',
  cloudy_day: 'weather.cloudy',
  cloudy_night: 'weather.cloudy',
  light_rain_day: 'weather.lightRain',
  light_rain_night: 'weather.lightRain',
  heavy_rain_day: 'weather.heavyRain',
  heavy_rain_night: 'weather.heavyRain',
  snow_day: 'weather.snow',
  snow_night: 'weather.snow',
  thunder_day: 'weather.thunder',
  thunder_night: 'weather.thunder',
};

/**
 * Temperature, condition and approximate city. The city comes from Zebar's ip provider
 * (public IP geolocation), the same way the weather provider picks its location.
 */
export function WeatherChip({ weather, city }: { weather: WeatherOutput | null | undefined; city?: string }) {
  const { t } = useLang();
  if (!weather) return null;
  const Icon = ICONS[weather.status] ?? Cloud;
  const label = LABELS[weather.status] ? t(LABELS[weather.status]) : '';
  return (
    <div className="weather-chip" title={t('weather.wind', { label, speed: Math.round(weather.windSpeed) })}>
      <Icon size={18} />
      <span className="weather-temp">{Math.round(weather.celsiusTemp)}°</span>
      <span className="weather-text">
        <span className="weather-label">{label}</span>
        {city && <span className="weather-city">{city}</span>}
      </span>
    </div>
  );
}
