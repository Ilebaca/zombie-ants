/**
 * WHAT EACH AREA IS MADE OF, for the tunnel between two of them (`area-scene.ts`).
 *
 * Every colour is taken from that area's own painting, so the rock a player digs out of
 * and the rock they break into are the ones they have been looking at.
 */
export interface AreaLook {
  /** Tunnel walls: the lit lip, the face, and the face in shadow. */
  rock: readonly [lip: string, face: string, shade: string];
  /** The lit hole in a mound the player has reached, which is the way out of this area. */
  hole: string;
  /** What is stuck in the walls. */
  studs: readonly string[];
  /** The light coming down the tunnel from this area. */
  light: string;
}

/** In the road's own order (`REGIONS`, platform/road.ts). */
export const AREA_LOOKS: readonly AreaLook[] = [
  { rock: ["#c07a45", "#8a4f2c", "#5a3320"], hole: "#ffdd35", studs: ["#8f95ab", "#6fae2c"], light: "#e9ffb8" },
  { rock: ["#ffb466", "#dd7a3a", "#99401f"], hole: "#d42e04", studs: ["#b34a2b", "#f7c689"], light: "#fff0c9" },
  { rock: ["#7a6a70", "#4a4148", "#2c262c"], hole: "#fe8019", studs: ["#ff7a1f", "#ffb02e"], light: "#ffb45a" },
  { rock: ["#b5703c", "#7d4722", "#4d2b17"], hole: "#2ddbb9", studs: ["#2fa53c", "#38d6b4"], light: "#c9ffe0" },
  { rock: ["#b87a50", "#805034", "#4e2f22"], hole: "#5cd1d5", studs: ["#3fb7b0", "#a8683f"], light: "#c4fbf5" },
  { rock: ["#ffd06a", "#e09a2c", "#9c6317"], hole: "#728919", studs: ["#8c8593", "#b7b51d"], light: "#fff6c2" },
  { rock: ["#5f7bc4", "#2f437f", "#1a264f"], hole: "#fded6e", studs: ["#a86bff", "#59c8ff"], light: "#9fe8ff" },
  { rock: ["#ffffff", "#c3d3e6", "#7f93b0"], hole: "#3971bc", studs: ["#6cc0f5", "#4c5568"], light: "#ffffff" },
  { rock: ["#b9743f", "#7a4a2a", "#4a2c1b"], hole: "#fead19", studs: ["#ffb01f", "#ffd45e"], light: "#ffe3a0" },
  { rock: ["#a5508a", "#5e2c57", "#371a38"], hole: "#f9b325", studs: ["#ff62b8", "#ff9ad4"], light: "#ffb3e2" },
];
