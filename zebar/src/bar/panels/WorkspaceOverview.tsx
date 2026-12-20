import { useCallback, useEffect, useRef, useState } from 'react';
import type { GlazeWmOutput } from 'zebar';
import type { Window } from 'glazewm';
import { Card } from '../../shared/Card';
import { Pressable } from '../../shared/Pressable';
import { appIcon, windowsIn } from '../../shared/apps';
import { useLang } from '../../shared/i18n';

/**
 * Every workspace (all monitors) with its windows, in a fixed-height list that scrolls.
 * Clicking a window focuses it (restoring it first if minimized), clicking a workspace
 * number switches to it; both close the dashboard.
 */
export function WorkspaceOverview({ glazewm, onFocus }: { glazewm: GlazeWmOutput; onFocus: () => void }) {
  const { t } = useLang();
  const workspaces = [...glazewm.allWorkspaces].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const { ref, hasMore } = useHasMoreBelow();

  function done() {
    onFocus();
  }

  function focusWorkspace(name: string) {
    void glazewm.runCommand(`focus --workspace ${name}`);
    done();
  }

  async function focusWindow(win: Window) {
    // GlazeWM focuses a minimized window without showing it, so restore it first.
    if (win.state.type === 'minimized') await glazewm.runCommand('toggle-minimized', win.id).catch(() => {});
    void glazewm.runCommand(`focus --container-id ${win.id}`);
    done();
  }

  return (
    <Card title={t('workspaces.title')} className="overview-card">
      <div ref={ref} className={`overview ${hasMore ? 'overview-more' : ''}`}>
        {workspaces.map(workspace => {
          const windows = windowsIn(workspace);
          const active = workspace.hasFocus || workspace.isDisplayed;
          return (
            <section key={workspace.id} className="overview-workspace">
              <Pressable
                className={`overview-badge ${active ? 'overview-badge-active' : ''}`}
                onClick={() => focusWorkspace(workspace.name)}
                aria-label={t('workspaces.goTo', { name: workspace.name })}
              >
                {workspace.displayName ?? workspace.name}
              </Pressable>
              <div className="overview-windows">
                {windows.length === 0 && <span className="overview-empty">{t('workspaces.empty')}</span>}
                {windows.map(win => {
                  const Icon = appIcon(win.processName);
                  const minimized = win.state.type === 'minimized';
                  return (
                    <Pressable
                      key={win.id}
                      className={`overview-window ${win.hasFocus ? 'overview-window-focused' : ''} ${minimized ? 'overview-window-minimized' : ''}`}
                      onClick={() => void focusWindow(win)}
                      title={minimized ? t('workspaces.minimized', { title: win.title }) : win.title}
                    >
                      <Icon size={14} className="overview-window-icon" aria-hidden />
                      <span className="overview-window-title">{win.title || win.processName}</span>
                    </Pressable>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </Card>
  );
}

/** True while a scrollable element has content hidden below its bottom edge. */
function useHasMoreBelow() {
  const [hasMore, setHasMore] = useState(false);
  const element = useRef<HTMLDivElement | null>(null);

  const update = useCallback(() => {
    const el = element.current;
    if (el) setHasMore(el.scrollTop + el.clientHeight < el.scrollHeight - 2);
  }, []);

  const ref = useCallback(
    (el: HTMLDivElement | null) => {
      element.current = el;
      if (!el) return;
      update();
      el.addEventListener('scroll', update, { passive: true });
      const observer = new ResizeObserver(update);
      observer.observe(el);
      for (const child of Array.from(el.children)) observer.observe(child);
      return () => {
        el.removeEventListener('scroll', update);
        observer.disconnect();
      };
    },
    [update],
  );

  useEffect(update);
  return { ref, hasMore };
}
