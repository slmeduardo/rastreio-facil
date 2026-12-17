// "Luz de Posto" (DESIGN.md): graphite chrome, one amber signal color, cool light neutrals. Light
// only in the MVP, so plain hex values on every platform. Nothing outside src/theme may write a
// color literal (src/theme/no-raw-colors.test.ts).

export const palette = {
  /** Grafite de Cobertura: app bar, totem, tab bar, map buttons, main text. */
  graphite: "#1F2326",
  /** Grafite Claro: dividers and controls inside graphite areas. */
  graphiteLight: "#353A3D",
  /** Âmbar de Totem: totem numbers, the truck, the fascia stripe, the one primary button. */
  amber: "#F2A516",
  /** The amber track behind a running step. */
  amberTrack: "#F8E2B0",
  /** Pátio: the work ground behind cards and panels. */
  ground: "#F3F3F0",
  /** Cards, fields and panels. */
  surface: "#FFFFFF",
  /** Asfalto Claro: card borders and dividers. */
  line: "#E0E2DD",
  /** Unreached steps and quiet tracks. */
  track: "#DCDEDA",
  /** Field and secondary button borders (3:1 on the ground). */
  border: "#8E9491",
  /** Cinza de Placa: secondary text, codes, the calm "sem sinal" state. */
  muted: "#5E6461",
  /** Névoa: secondary text on graphite. */
  fog: "#A9AEAB",
  /** Labels under the totem numbers. */
  fogLight: "#C4C8C5",
  /** Entregue: only the delivered badge and its icon. */
  success: "#2E7D4F",
  /** Erro: form errors and the confirmation of a destructive action. */
  danger: "#B3261E",
  white: "#FFFFFF",
  /** Shadow color for what floats over the map. */
  shadow: "#000000",
} as const;

export type PaletteColor = (typeof palette)[keyof typeof palette];
