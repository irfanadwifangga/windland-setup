import type { GlazeWmOutput } from 'zebar';
import { Card } from './Card';
import { Pressable } from '../shared/Pressable';
import { appIcon, windowsIn } from '../shared/apps';

/**
 * Every workspace (all monitors) with its windows. Clicking a window focuses it,
 * clicking a workspace header switches to it; both close the sidebar.
 */
export function WorkspaceOverview({ glazewm, onFocus }: { glazewm: GlazeWmOutput; onFocus: () => void }) {
  const workspaces = [...glazewm.allWorkspaces].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  function run(command: string) {
    void glazewm.runCommand(command);
    onFocus();
  }

  return (
    <Card title="Workspaces">
      <div className="overview">
        {workspaces.map(workspace => {
          const windows = windowsIn(workspace);
          const active = workspace.hasFocus || workspace.isDisplayed;
          return (
            <section key={workspace.id} className="overview-workspace">
              <Pressable
                className={`overview-badge ${active ? 'overview-badge-active' : ''}`}
                onClick={() => run(`focus --workspace ${workspace.name}`)}
                aria-label={`Go to workspace ${workspace.name}`}
              >
                {workspace.displayName ?? workspace.name}
              </Pressable>
              <div className="overview-windows">
                {windows.length === 0 && <span className="overview-empty">Empty</span>}
                {windows.map(win => {
                  const Icon = appIcon(win.processName);
                  return (
                    <Pressable
                      key={win.id}
                      className={`overview-window ${win.hasFocus ? 'overview-window-focused' : ''}`}
                      hover={1.01}
                      onClick={() => run(`focus --container-id ${win.id}`)}
                      title={win.title}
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
