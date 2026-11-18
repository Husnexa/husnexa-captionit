/**
 * Filters (colour looks + adjustments), moving overlays (snow, rain, hearts…) and frames (REC, film):
 * the pure part. Everything is a function of the settings and the time t, so the live preview, the
 * frame-by-frame Save Video and the style previews draw exactly the same picture. Drawing is in
 * `drawVideoEffects` (VideoStageCompositor.tsx).
 */

export type FilterId =
  | 'none'
  | 'vivid'
  | 'drama'
  | 'golden'
  | 'teal-orange'
  | 'moody'
  | 'noir'
  | 'vintage'
  | 'fade'
  | 'matte'
  | 'cold'
  | 'pastel'
  | 'cyberpunk';

export type ParticleKind = 'none' | 'snow' | 'rain' | 'hearts' | 'sparkles' | 'bokeh' | 'dust';
export type FrameOverlay = 'none' | 'rec' | 'film';

/** A colour laid over the picture with a blend mode (how a filter tints). */
export interface ColorLayer {
  rgb: [number, number, number];
  mode: 'soft-light' | 'multiply' | 'screen' | 'overlay';
  alpha: number;
}

/** Everything a filter does to the picture. Neutral = brightness/contrast/saturate 1, the rest 0. */
export interface FilterRecipe {
  brightness: number;
  contrast: number;
  saturate: number;
  sepia: number;
  grayscale: number;
  hueRotate: number;
  /** 0-1: lifts the blacks (washed-out film look). */
  fade: number;
  layers: ColorLayer[];
}

export const NEUTRAL_RECIPE: FilterRecipe = {
  brightness: 1,
  contrast: 1,
  saturate: 1,
  sepia: 0,
  grayscale: 0,
  hueRotate: 0,
  fade: 0,
  layers: [],
};

export const FILTERS: { id: FilterId; label: string; hint: string; recipe: Partial<FilterRecipe> }[] = [
  { id: 'none', label: 'None', hint: 'The video as it is', recipe: {} },
  { id: 'vivid', label: 'Vivid', hint: 'Richer colour and punch', recipe: { contrast: 1.12, saturate: 1.4 } },
  { id: 'drama', label: 'Drama', hint: 'Deep contrast', recipe: { contrast: 1.32, saturate: 1.08, brightness: 0.94 } },
  {
    id: 'golden',
    label: 'Golden hour',
    hint: 'Warm evening sun',
    recipe: { sepia: 0.22, saturate: 1.2, layers: [{ rgb: [255, 166, 60], mode: 'soft-light', alpha: 0.38 }] },
  },
  {
    id: 'teal-orange',
    label: 'Teal & orange',
    hint: 'Movie colours: teal shadows, warm skin',
    recipe: {
      contrast: 1.08,
      saturate: 1.15,
      layers: [
        { rgb: [150, 215, 225], mode: 'multiply', alpha: 0.28 },
        { rgb: [255, 140, 60], mode: 'soft-light', alpha: 0.22 },
      ],
    },
  },
  {
    id: 'moody',
    label: 'Moody',
    hint: 'Dark, muted and cool',
    recipe: { brightness: 0.9, contrast: 1.15, saturate: 0.72, layers: [{ rgb: [175, 188, 212], mode: 'multiply', alpha: 0.32 }] },
  },
  { id: 'noir', label: 'Noir', hint: 'Hard black and white', recipe: { grayscale: 1, contrast: 1.35, brightness: 0.96 } },
  {
    id: 'vintage',
    label: 'Vintage',
    hint: 'Old photo, soft and warm',
    recipe: { sepia: 0.45, contrast: 0.9, saturate: 0.85, fade: 0.08, layers: [{ rgb: [255, 200, 140], mode: 'soft-light', alpha: 0.22 }] },
  },
  { id: 'fade', label: 'Faded', hint: 'Washed-out film', recipe: { contrast: 0.85, saturate: 0.8, brightness: 1.05, fade: 0.14 } },
  { id: 'matte', label: 'Matte', hint: 'Soft blacks, calm colour', recipe: { contrast: 0.92, saturate: 0.9, fade: 0.16 } },
  {
    id: 'cold',
    label: 'Cold',
    hint: 'Blue winter light',
    recipe: { hueRotate: -8, saturate: 0.9, layers: [{ rgb: [80, 150, 255], mode: 'soft-light', alpha: 0.32 }] },
  },
  {
    id: 'pastel',
    label: 'Pastel',
    hint: 'Light and dreamy pink',
    recipe: { saturate: 0.72, brightness: 1.08, contrast: 0.9, fade: 0.1, layers: [{ rgb: [255, 190, 220], mode: 'soft-light', alpha: 0.24 }] },
  },
  {
    id: 'cyberpunk',
    label: 'Cyberpunk',
    hint: 'Neon magenta and cyan',
    recipe: {
      saturate: 1.4,
      contrast: 1.1,
      layers: [
        { rgb: [205, 60, 255], mode: 'soft-light', alpha: 0.34 },
        { rgb: [140, 225, 255], mode: 'multiply', alpha: 0.16 },
      ],
    },
  },
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 0));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export interface FilterSettings {
  filter?: string;
  /** 0-1, how strongly the filter is applied. */
  filterAmount?: number;
  /** -1 to 1 each, 0 = unchanged. */
  brightness?: number;
  contrast?: number;
  saturation?: number;
  warmth?: number;
  /** 0-1. */
  fade?: number;
}

/**
 * The filter at its strength, with the person's adjustments on top. An unknown filter id counts as
 * none, so an old or hand-edited project never breaks drawing.
 */
export function filterRecipe(s: FilterSettings): FilterRecipe {
  const def = FILTERS.find((f) => f.id === s.filter) ?? FILTERS[0];
  const k = clamp(s.filterAmount ?? 1, 0, 1);
  const r: FilterRecipe = { ...NEUTRAL_RECIPE, ...def.recipe };
  const out: FilterRecipe = {
    brightness: mix(1, r.brightness, k),
    contrast: mix(1, r.contrast, k),
    saturate: mix(1, r.saturate, k),
    sepia: r.sepia * k,
    grayscale: r.grayscale * k,
    hueRotate: r.hueRotate * k,
    fade: r.fade * k,
    layers: r.layers.map((l) => ({ ...l, alpha: l.alpha * k })),
  };
  // Adjustments: -1..1 maps to about 0.6x..1.4x (saturation 0..2x)
  out.brightness *= 1 + 0.4 * clamp(s.brightness ?? 0, -1, 1);
  out.contrast *= 1 + 0.4 * clamp(s.contrast ?? 0, -1, 1);
  out.saturate *= 1 + clamp(s.saturation ?? 0, -1, 1);
  out.fade = clamp(out.fade + 0.25 * clamp(s.fade ?? 0, 0, 1), 0, 0.4);
  const warmth = clamp(s.warmth ?? 0, -1, 1);
  if (Math.abs(warmth) > 0.01) {
    out.layers = [...out.layers, { rgb: warmth > 0 ? [255, 150, 50] : [60, 140, 255], mode: 'soft-light', alpha: Math.abs(warmth) * 0.4 }];
  }
  out.layers = out.layers.filter((l) => l.alpha > 0.005);
  return out;
}

/** True when the recipe leaves the picture as it is (nothing to draw). */
export function isNeutralRecipe(r: FilterRecipe): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.005;
  return (
    near(r.brightness, 1) &&
    near(r.contrast, 1) &&
    near(r.saturate, 1) &&
    r.sepia < 0.005 &&
    r.grayscale < 0.005 &&
    Math.abs(r.hueRotate) < 0.5 &&
    r.fade < 0.005 &&
    r.layers.length === 0
  );
}

/** The canvas `filter` string for the recipe's brightness, contrast, colour and hue ('none' when neutral). */
export function cssFilterString(r: FilterRecipe): string {
  const parts: string[] = [];
  const f = (n: number) => Number(n.toFixed(3));
  if (Math.abs(r.brightness - 1) >= 0.005) parts.push(`brightness(${f(r.brightness)})`);
  if (Math.abs(r.contrast - 1) >= 0.005) parts.push(`contrast(${f(r.contrast)})`);
  if (Math.abs(r.saturate - 1) >= 0.005) parts.push(`saturate(${f(r.saturate)})`);
  if (r.sepia >= 0.005) parts.push(`sepia(${f(r.sepia)})`);
  if (r.grayscale >= 0.005) parts.push(`grayscale(${f(r.grayscale)})`);
  if (Math.abs(r.hueRotate) >= 0.5) parts.push(`hue-rotate(${f(r.hueRotate)}deg)`);
  return parts.length ? parts.join(' ') : 'none';
}

/* ------------------------------------------------------------------ */
/* Moving overlays                                                      */
/* ------------------------------------------------------------------ */

export const PARTICLES: { id: ParticleKind; label: string; hint: string; max: number }[] = [
  { id: 'none', label: 'None', hint: 'No moving overlay', max: 0 },
  { id: 'snow', label: 'Snow', hint: 'Soft flakes drifting down', max: 140 },
  { id: 'rain', label: 'Rain', hint: 'Light rain streaks', max: 170 },
  { id: 'hearts', label: 'Hearts', hint: 'Hearts floating up', max: 26 },
  { id: 'sparkles', label: 'Sparkles', hint: 'Twinkling stars', max: 42 },
  { id: 'bokeh', label: 'Bokeh', hint: 'Big soft lights drifting', max: 18 },
  { id: 'dust', label: 'Film dust', hint: 'Specks and scratches of old film', max: 30 },
];

/** How many particles to draw for this kind at this amount (0-1). */
export function particleCount(kind: string, amount: number): number {
  const def = PARTICLES.find((p) => p.id === kind);
  return def ? Math.round(def.max * clamp(amount, 0, 1)) : 0;
}

/** A fixed pseudo-random number 0-1 for (i, salt): the same every time, so every frame is reproducible. */
export function hash01(i: number, salt: number): number {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const wrap = (v: number) => v - Math.floor(v);

/** One particle at time t, in fractions of the frame (x, y), size relative to the frame's short side. */
export interface Particle {
  x: number;
  y: number;
  size: number;
  alpha: number;
  /** Radians (hearts and sparkles turn a little). */
  rotation: number;
  /** Which of a few colours to use. */
  hue: number;
}

/** Where particle i of a kind is at time t. Falling ones wrap around, so the overlay never runs out. */
export function particleAt(kind: ParticleKind, i: number, t: number): Particle {
  const a = hash01(i, 1);
  const b = hash01(i, 2);
  const c = hash01(i, 3);
  const d = hash01(i, 4);
  switch (kind) {
    case 'snow': {
      const speed = 0.04 + 0.06 * b;
      return {
        x: wrap(a + 0.03 * Math.sin(t * (0.6 + c) + d * 6.28)),
        y: wrap(c + t * speed) * 1.1 - 0.05,
        size: 0.004 + 0.01 * b,
        alpha: 0.5 + 0.45 * b,
        rotation: 0,
        hue: 0,
      };
    }
    case 'rain': {
      const speed = 1.1 + 0.8 * b;
      return { x: wrap(a + t * speed * 0.12), y: wrap(c + t * speed) * 1.2 - 0.1, size: 0.035 + 0.04 * b, alpha: 0.18 + 0.25 * d, rotation: 0.12, hue: 0 };
    }
    case 'hearts': {
      const speed = 0.05 + 0.05 * b;
      return {
        x: wrap(a + 0.04 * Math.sin(t * (0.8 + c) + d * 6.28)),
        y: 1.08 - wrap(c + t * speed) * 1.16,
        size: 0.018 + 0.03 * b,
        alpha: 0.55 + 0.4 * d,
        rotation: 0.35 * Math.sin(t * 1.3 + a * 6.28),
        hue: Math.floor(d * 3),
      };
    }
    case 'sparkles': {
      // Twinkle in place: fade in and out on their own rhythm
      const pulse = Math.max(0, Math.sin(t * (1.5 + 2.5 * b) + c * 6.28));
      return { x: a, y: c, size: 0.008 + 0.018 * d, alpha: pulse ** 2, rotation: t * 0.8 + a * 6.28, hue: 0 };
    }
    case 'bokeh': {
      return {
        x: wrap(a + t * (0.006 + 0.012 * b) * (d > 0.5 ? 1 : -1)),
        y: wrap(c + 0.04 * Math.sin(t * 0.3 + d * 6.28)),
        size: 0.05 + 0.1 * b,
        alpha: 0.12 + 0.18 * (0.5 + 0.5 * Math.sin(t * 0.7 + a * 6.28)),
        rotation: 0,
        hue: Math.floor(d * 3),
      };
    }
    case 'dust': {
      // A speck shows for one film frame (1/24 s) at a new random spot
      const frame = Math.floor(t * 24);
      const show = hash01(i * 131 + frame, 5) < 0.35;
      return {
        x: hash01(i * 7 + frame, 6),
        y: hash01(i * 11 + frame, 7),
        size: 0.002 + 0.006 * hash01(i + frame, 8),
        alpha: show ? 0.35 + 0.5 * hash01(i * 3 + frame, 9) : 0,
        rotation: hash01(i + frame * 3, 10) * 6.28,
        // A few of them are long scratches instead of dots
        hue: hash01(i * 17 + frame, 11) < 0.12 ? 1 : 0,
      };
    }
    default:
      return { x: 0, y: 0, size: 0, alpha: 0, rotation: 0, hue: 0 };
  }
}

/* ------------------------------------------------------------------ */
/* Frames                                                               */
/* ------------------------------------------------------------------ */

export const FRAMES: { id: FrameOverlay; label: string; hint: string }[] = [
  { id: 'none', label: 'None', hint: 'No frame' },
  { id: 'rec', label: 'Camcorder', hint: 'REC dot, timecode and corner marks' },
  { id: 'film', label: 'Film strip', hint: 'Sprocket holes down both sides' },
];

/** Camcorder timecode for time t: "HH:MM:SS:FF" at 30 frames per second. */
export function recTimecode(t: number): string {
  const total = Math.max(0, Math.floor(t * 30 + 1e-6));
  const ff = total % 30;
  const s = Math.floor(total / 30);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(ff)}`;
}

/** The REC dot blinks once a second (on for the first half). */
export const recDotOn = (t: number) => wrap(Math.max(0, t)) < 0.5;
