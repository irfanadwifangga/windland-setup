import { Bell, BellOff, ExternalLink, X } from 'lucide-react';
import { Card } from '../../shared/Card';
import { openNotificationCenter, openNotificationTarget } from '../../shared/scripts';
import { timeAgo, type NotificationsState, type WinNotification } from '../../shared/notifications';

const REASONS: Record<string, string> = {
  'no-database': 'Database notifikasi Windows tidak ditemukan.',
  'unsupported-schema': 'Format database notifikasi berubah (kemungkinan karena update Windows).',
};

interface NotificationsCardProps {
  state: NotificationsState;
  limit?: number;
  onHide: (id: string) => void;
  onHideAll: () => void;
  /** Called after opening something, so the dashboard can close. */
  onOpened: () => void;
}

/**
 * Latest notifications. Clicking one opens its link (web notifications) or its app.
 * "Sembunyikan" only hides it here; Windows' notification center keeps it.
 */
export function NotificationsCard({ state, limit = 3, onHide, onHideAll, onOpened }: NotificationsCardProps) {
  const hasItems = state.status === 'ready' && state.items.length > 0;

  function open(item: WinNotification) {
    if (openNotificationTarget(item)) onOpened();
  }

  return (
    <Card
      title="Notifikasi"
      className="notifications-card"
      action={
        hasItems && (
          <button className="card-action" onClick={onHideAll} title="Sembunyikan semua dari dashboard (tidak menghapus di Windows)">
            Bersihkan
          </button>
        )
      }
    >
      {state.status === 'loading' && <p className="events-note">Memuat…</p>}
      {state.status === 'unavailable' && (
        <p className="events-note events-error">
          <BellOff size={14} /> {REASONS[state.reason] ?? `Notifikasi tidak bisa dibaca: ${state.reason}`}
        </p>
      )}
      {state.status === 'ready' && state.items.length === 0 && (
        <p className="events-note">
          <Bell size={14} /> Tidak ada notifikasi.
        </p>
      )}
      {hasItems && (
        <ul className="notifications">
          {state.items.slice(0, limit).map(item => (
            <li key={item.id} className="notification">
              <button className="notification-open" onClick={() => open(item)} title={item.launch ? 'Buka tautan' : `Buka ${item.app}`}>
                <span className="notification-head">
                  <span className="notification-app">
                    {item.app}
                    {item.launch && <ExternalLink size={10} />}
                  </span>
                  <span className="notification-time">{timeAgo(item.time)}</span>
                </span>
                {/* One line: title in bold, body after it, so the card stays compact. */}
                <span className="notification-line">
                  {item.title && <strong>{item.title}</strong>}
                  {item.title && item.body && ' · '}
                  {item.body}
                </span>
              </button>
              <button className="notification-hide" onClick={() => onHide(item.id)} aria-label="Sembunyikan" title="Sembunyikan dari dashboard">
                <X size={12} />
              </button>
            </li>
          ))}
          {state.items.length > limit && <li className="events-more">+{state.items.length - limit} lainnya</li>}
        </ul>
      )}
      <button
        className="agenda-link"
        onClick={() => {
          // Close the dashboard first: Windows dismisses its notification flyout when focus
          // moves, and closing our panel right after opening it did exactly that.
          onOpened();
          window.setTimeout(() => void openNotificationCenter().catch(() => {}), 300);
        }}
      >
        Buka pusat notifikasi →
      </button>
    </Card>
  );
}
