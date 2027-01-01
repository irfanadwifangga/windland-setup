import { useState } from 'react';
import { Bell, BellOff, ExternalLink, X } from 'lucide-react';
import { Card } from '../../shared/Card';
import { openNotificationTarget } from '../../shared/scripts';
import { notificationText, timeAgo, type NotificationsState, type WinNotification } from '../../shared/notifications';
import { useLang, type Key } from '../../shared/i18n';

const REASONS: Record<string, Key> = {
  'no-database': 'notifications.noDatabase',
  'unsupported-schema': 'notifications.unsupported',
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
  // Windows' own notification center can't be opened here (WinRust hides the taskbar that
  // hosts it, so even Win+N does nothing), so the card itself expands to the full list.
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? Infinity : limit;
  const { t, locale } = useLang();

  function open(item: WinNotification) {
    if (openNotificationTarget(item)) onOpened();
  }

  return (
    <Card
      title={t('notifications.title')}
      className="notifications-card"
      action={
        hasItems && (
          <button className="card-action" onClick={onHideAll} title={t('notifications.clearHint')}>
            {t('notifications.clear')}
          </button>
        )
      }
    >
      {state.status === 'loading' && <p className="events-note">{t('notifications.loading')}</p>}
      {state.status === 'unavailable' && (
        <p className="events-note events-error">
          <BellOff size={14} /> {REASONS[state.reason] ? t(REASONS[state.reason]) : t('notifications.unreadable', { reason: state.reason })}
        </p>
      )}
      {state.status === 'ready' && state.items.length === 0 && (
        <p className="events-note">
          <Bell size={14} /> {t('notifications.none')}
        </p>
      )}
      {hasItems && (
        <ul className={`notifications ${expanded ? 'notifications-expanded' : ''}`}>
          {state.items.slice(0, shown).map(item => (
            <li key={item.id} className="notification">
              <button className="notification-open" onClick={() => open(item)} title={item.launch ? t('notifications.openLink') : t('notifications.openApp', { app: item.app })}>
                <span className="notification-head">
                  <span className="notification-app">
                    {item.app}
                    {item.launch && <ExternalLink size={10} />}
                  </span>
                  <span className="notification-time">{timeAgo(item.time, t, locale)}</span>
                </span>
                {/* One line: title in bold, body after it, so the card stays compact. */}
                <NotificationLine item={item} />
              </button>
              <button className="notification-hide" onClick={() => onHide(item.id)} aria-label={t('notifications.hide')} title={t('notifications.hideHint')}>
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {hasItems && state.items.length > limit && (
        <button className="agenda-link" onClick={() => setExpanded(e => !e)}>
          {expanded ? t('notifications.showLess') : t('notifications.showAll', { count: state.items.length })}
        </button>
      )}
    </Card>
  );
}

function NotificationLine({ item }: { item: WinNotification }) {
  const { t } = useLang();
  const { title, body } = notificationText(item, t);
  return (
    <span className="notification-line">
      {title && <strong>{title}</strong>}
      {title && body && ' · '}
      {body}
    </span>
  );
}
