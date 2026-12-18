import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Bluetooth, BluetoothOff, BellOff, ExternalLink, Moon, Sun, Wifi, WifiOff } from 'lucide-react';
import { Card } from './Card';
import { Pressable } from '../shared/Pressable';
import { openSettings, runScript } from './helpers';

interface RadioState {
  present: boolean;
  on: boolean;
}

interface QuickStatus {
  ok: boolean;
  error?: string;
  wifi?: RadioState;
  bluetooth?: RadioState;
  dark?: boolean;
}

type ToggleKey = 'wifi' | 'bluetooth' | 'dark';

/** Re-read state while open, so changes made elsewhere (Action Center, Settings) show up. */
const STATUS_REFRESH_MS = 10000;

/**
 * Wi-Fi, Bluetooth and dark mode toggles backed by scripts/quick.ps1, plus a
 * Do Not Disturb shortcut (Windows has no public API to switch it).
 * Toggles update instantly and roll back if Windows refuses the change.
 */
export function QuickSettings({ ssid, onNavigate }: { ssid: string | null; onNavigate: () => void }) {
  const [status, setStatus] = useState<QuickStatus | null>(null);
  const [pending, setPending] = useState<ToggleKey | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await runScript<QuickStatus>('quick', ['status']);
      if (next.ok) setStatus(next);
      else setError(next.error ?? 'Could not read quick settings');
    } catch {
      setStatus(current => current ?? { ok: false });
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), STATUS_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    if (!error) return;
    const id = window.setTimeout(() => setError(null), 4000);
    return () => window.clearTimeout(id);
  }, [error]);

  async function toggle(key: ToggleKey, turnOn: boolean) {
    if (!status?.ok || pending) return;
    const previous = status;
    setPending(key);
    setError(null);
    setStatus(applyOptimistic(status, key, turnOn));
    try {
      const next = await runScript<QuickStatus>('quick', [key, turnOn ? 'on' : 'off']);
      if (next.ok) setStatus(next);
      else {
        setStatus(previous);
        setError(next.error ?? 'Windows refused the change');
      }
    } catch {
      setStatus(previous);
      setError('Helper script failed');
    } finally {
      setPending(null);
    }
  }

  const unavailable = status !== null && !status.ok;
  const loading = status === null;
  const wifi = status?.wifi;
  const bluetooth = status?.bluetooth;

  return (
    <Card title="Quick settings">
      <div className="tiles">
        {(loading || unavailable || wifi?.present) && (
          <Tile
            icon={wifi?.on ? <Wifi size={18} /> : <WifiOff size={18} />}
            label="Wi-Fi"
            sub={tileSub(loading, unavailable, wifi?.on, wifi?.on ? ssid : null)}
            on={!!wifi?.on}
            busy={pending === 'wifi'}
            disabled={loading || unavailable}
            onClick={() => toggle('wifi', !wifi?.on)}
          />
        )}
        {(loading || unavailable || bluetooth?.present) && (
          <Tile
            icon={bluetooth?.on ? <Bluetooth size={18} /> : <BluetoothOff size={18} />}
            label="Bluetooth"
            sub={tileSub(loading, unavailable, bluetooth?.on)}
            on={!!bluetooth?.on}
            busy={pending === 'bluetooth'}
            disabled={loading || unavailable}
            onClick={() => toggle('bluetooth', !bluetooth?.on)}
          />
        )}
        <Tile
          icon={status?.dark ? <Moon size={18} /> : <Sun size={18} />}
          label="Dark mode"
          sub={tileSub(loading, unavailable, status?.dark)}
          on={!!status?.dark}
          busy={pending === 'dark'}
          disabled={loading || unavailable}
          onClick={() => toggle('dark', !status?.dark)}
        />
        <Tile
          icon={<BellOff size={18} />}
          label="Do not disturb"
          sub={
            <>
              Settings <ExternalLink size={11} />
            </>
          }
          on={false}
          onClick={() => {
            void openSettings('notifications').catch(() => {});
            onNavigate();
          }}
        />
      </div>
      {error && <div className="tiles-error">{error}</div>}
    </Card>
  );
}

function applyOptimistic(status: QuickStatus, key: ToggleKey, on: boolean): QuickStatus {
  if (key === 'dark') return { ...status, dark: on };
  const radio = status[key];
  return radio ? { ...status, [key]: { ...radio, on } } : status;
}

function tileSub(loading: boolean, unavailable: boolean, on: boolean | undefined, detail?: string | null) {
  if (loading) return '…';
  if (unavailable) return 'Unavailable';
  if (on && detail) return detail;
  return on ? 'On' : 'Off';
}

interface TileProps {
  icon: ReactNode;
  label: string;
  sub: ReactNode;
  on: boolean;
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

function Tile({ icon, label, sub, on, busy = false, disabled = false, onClick }: TileProps) {
  return (
    <Pressable
      className={`tile ${on ? 'tile-on' : ''} ${busy ? 'tile-busy' : ''}`}
      disabled={disabled}
      aria-pressed={on}
      onClick={onClick}
    >
      <span className="tile-icon">{icon}</span>
      <span className="tile-text">
        <span className="tile-label">{label}</span>
        <span className="tile-sub">{sub}</span>
      </span>
    </Pressable>
  );
}
