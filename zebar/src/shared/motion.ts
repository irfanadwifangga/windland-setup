import type { Transition } from "motion/react";

/**
 * Motion presets. Change MODE to switch the whole UI's feel, then `bun run build`.
 * - calm:   smooth, no visible overshoot, tiny hover growth
 * - lively: osu!-like, small bounce on landing, stronger hover/tap
 */
const MODE: "calm" | "lively" = "lively";

const presets = {
  calm: {
    bouncy: { type: "spring", stiffness: 320, damping: 34, mass: 0.9 },
    snappy: { type: "spring", stiffness: 300, damping: 36 },
    hoverScale: 1.02,
    tapScale: 0.97,
    ringScale: 1.15,
    ringOpacity: 0.4,
    enterOffset: 16,
  },
  lively: {
    bouncy: { type: "spring", stiffness: 460, damping: 28, mass: 0.8 },
    snappy: { type: "spring", stiffness: 420, damping: 32 },
    hoverScale: 1.04,
    tapScale: 0.95,
    ringScale: 1.3,
    ringOpacity: 0.6,
    enterOffset: 24,
  },
} satisfies Record<
  string,
  {
    bouncy: Transition;
    snappy: Transition;
    hoverScale: number;
    tapScale: number;
    ringScale: number;
    ringOpacity: number;
    enterOffset: number;
  }
>;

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

/** Scale for elements that should react a bit more than plain buttons. */
export const emphasisScale = 1 + (hoverScale - 1) * 1.5;
