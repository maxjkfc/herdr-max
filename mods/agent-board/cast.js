// The cast and the furniture in art/ and art8/, as scripts/agent-board-sprites.py measured them when it cut the pictures.

/** Each character: the name its four pictures start with, and per pose how much of the square above it is empty
 *  (0 to 1), so the bubble can sit right above its head or its raised hand. */
export const CAST = [
  { id: "c01", top: { working: 0.051, blocked: 0.0, done: 0.061, idle: 0.287 } },
  { id: "c02", top: { working: 0.059, blocked: 0.0, done: 0.061, idle: 0.215 } },
  { id: "c03", top: { working: 0.059, blocked: 0.0, done: 0.045, idle: 0.297 } },
  { id: "c04", top: { working: 0.088, blocked: 0.0, done: 0.061, idle: 0.234 } },
  { id: "c05", top: { working: 0.057, blocked: 0.0, done: 0.037, idle: 0.275 } },
  { id: "c06", top: { working: 0.031, blocked: 0.0, done: 0.006, idle: 0.203 } },
  { id: "c07", top: { working: 0.021, blocked: 0.0, done: 0.008, idle: 0.195 } },
  { id: "c08", top: { working: 0.064, blocked: 0.0, done: 0.094, idle: 0.268 } },
  { id: "c09", top: { working: 0.088, blocked: 0.0, done: 0.127, idle: 0.328 } },
  { id: "c10", top: { working: 0.072, blocked: 0.0, done: 0.09, idle: 0.305 } },
  { id: "c11", top: { working: 0.033, blocked: 0.0, done: 0.01, idle: 0.254 } },
  { id: "c12", top: { working: 0.02, blocked: 0.002, done: 0.0, idle: 0.209 } },
];

/** Each piece of furniture: its width as a share of its height. */
export const PROPS = { "shelf": 0.731, "plant": 0.764, "stove": 0.564, "cabinet": 1.083, "lounge": 1.391, "window-day": 0.912, "window-night": 0.916, "board": 0.952, "picture": 0.664 };

/** The same cast as 8-bit sprites (art8/), in the same order: the character in a seat stays who it is when the
 *  skin changes. */
export const CAST8 = [
  { id: "c01", top: { working: 0.039, blocked: 0.0, done: 0.059, idle: 0.279 } },
  { id: "c02", top: { working: 0.045, blocked: 0.0, done: 0.043, idle: 0.201 } },
  { id: "c03", top: { working: 0.027, blocked: 0.0, done: 0.012, idle: 0.26 } },
  { id: "c04", top: { working: 0.064, blocked: 0.0, done: 0.061, idle: 0.236 } },
  { id: "c05", top: { working: 0.018, blocked: 0.0, done: 0.004, idle: 0.264 } },
  { id: "c06", top: { working: 0.0, blocked: 0.004, done: 0.006, idle: 0.211 } },
  { id: "c07", top: { working: 0.008, blocked: 0.006, done: 0.0, idle: 0.188 } },
  { id: "c08", top: { working: 0.033, blocked: 0.0, done: 0.086, idle: 0.268 } },
  { id: "c09", top: { working: 0.086, blocked: 0.0, done: 0.129, idle: 0.344 } },
  { id: "c10", top: { working: 0.045, blocked: 0.0, done: 0.055, idle: 0.285 } },
  { id: "c11", top: { working: 0.006, blocked: 0.0, done: 0.002, idle: 0.26 } },
  { id: "c12", top: { working: 0.012, blocked: 0.012, done: 0.0, idle: 0.221 } },
];

/** The 8-bit office's furniture. */
export const PROPS8 = { "plant": 0.781, "lounge": 1.394, "picture": 0.662, "cooler": 0.38, "copier": 1.029, "vending": 0.694, "counter": 1.32, "window-day": 1.365, "window-night": 1.365, "board": 1.298, "shelf": 0.711 };
