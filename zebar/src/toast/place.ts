/** How the bar says where its open panel is: a Span, or null. */
export const PANEL_EVENT = 'windland:panel';
/** How the toasts say where they hang: a Span, or null. */
export const TOASTS_EVENT = 'windland:toasts';

/** What hangs from the bar, in px from the left of the screen. */
export interface Span {
  left: number;
  right: number;
}

/** The bar's margin, its round corner and the curve: nothing can hang there (PanelLayer.tsx). */
const EDGE = 8 + 14 + 16;
/** Between the toasts and a panel: a curve each and a little. */
const APART = 16 + 16 + 4;

/**
 * Where the toasts hang, as the middle of their drawer: under the clock, or as close to it as an
 * open panel leaves room for. `isCovered`: there is none, they are behind the panel.
 */
export function drawerPlace(width: number, panel: Span | null, screen: number): { center: number; isCovered: boolean } {
  const middle = screen / 2;
  if (!panel) return { center: middle, isCovered: false };
  const fits = (center: number) => center - width / 2 >= EDGE && center + width / 2 <= screen - EDGE;
  const beside = [Math.min(middle, panel.left - APART - width / 2), Math.max(middle, panel.right + APART + width / 2)];
  const [nearest] = beside.filter(fits).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
  return nearest === undefined ? { center: middle, isCovered: true } : { center: nearest, isCovered: false };
}
