import type { Transition } from 'motion/react';

/**
 * Motion presets. Change MODE to switch the whole UI's feel, then `bun run build`.
 * - calm:   smooth, no visible overshoot, tiny hover growth
 * - lively: osu!-like, small bounce on landing, stronger hover/tap
 */
const MODE: 'calm' | 'lively' = 'calm';

const presets = {
  calm: {
    bouncy: { type: 'spring', stiffness: 320, damping: 34, mass: 0.9 },
    snappy: { type: 'spring', stiffness: 300, damping: 36 },
    hoverScale: 1.02,
    tapScale: 0.97,
    ringScale: 1.15,
    ringOpacity: 0.4,
    enterOffset: 16,
  },
  lively: {
    bouncy: { type: 'spring', stiffness: 460, damping: 28, mass: 0.8 },
    snappy: { type: 'spring', stiffness: 420, damping: 32 },
    hoverScale: 1.04,
    tapScale: 0.95,
    ringScale: 1.3,
    ringOpacity: 0.6,
    enterOffset: 24,
  },
} satisfies Record<string, {
  bouncy: Transition;
  snappy: Transition;
  hoverScale: number;
  tapScale: number;
  ringScale: number;
  ringOpacity: number;
  enterOffset: number;
}>;

const active = presets[MODE];

/** Spring for small elements (buttons, workspace pill, meters). */
export const bouncy: Transition = active.bouncy;
/** Spring for large elements (panels). */
export const snappy: Transition = active.snappy;
export const hoverScale = active.hoverScale;
export const tapScale = active.tapScale;
/** Click ring: how far it grows and how visible it starts. */
export const ringScale = active.ringScale;
export const ringOpacity = active.ringOpacity;
/** How far cards slide in from the right when the sidebar opens (px). */
export const enterOffset = active.enterOffset;

/**
 * Dashboard page change: the pages slide as one strip while the panel resizes, no fade.
 * Critically damped (no overshoot) and a bit slower than `snappy`, so it reads as one calm glide.
 */
export const pageGlide: Transition = { type: 'spring', stiffness: 220, damping: 30 };

/**
 * Panels and toasts coming out of the bar, and going back in. Critically damped: any overshoot
 * would tear them off the bar for a moment. Going back speeds up, as if the bar pulls them in.
 */
export const drawerOut: Transition = { type: 'spring', stiffness: 260, damping: 33 };
export const drawerIn = { duration: 0.22, ease: [0.5, 0, 0.9, 0.6] } satisfies Transition;
/** While the next panel waits for its turn. */
export const drawerInQuick = { ...drawerIn, duration: 0.15 };

/** Small things that turn into something else: quick, with a little life in the landing. */
export const pop: Transition = { type: 'spring', stiffness: 520, damping: 26, mass: 0.7 };
/** Words that roll away for others: no overshoot, or they would leave their line. */
export const roll: Transition = { type: 'spring', stiffness: 420, damping: 38 };

/** Between two things in a chip (bar.css). */
const CHIP_GAP = 10;
const AWAY = { width: 0, marginRight: -CHIP_GAP, opacity: 0 };
/** Something in a chip comes and goes: what stands beside it makes room. It needs the class chip-part. */
export const chipPart = { initial: AWAY, animate: { width: 'auto', marginRight: 0, opacity: 1 }, exit: AWAY, transition: roll };

/** Scale for elements that should react a bit more than plain buttons. */
export const emphasisScale = 1 + (hoverScale - 1) * 1.5;
