import {
  ASPECT_DIMENSIONS,
  AspectRatioPreset,
  CaptionsProject,
  StyleConfig,
} from '../types/studio';
import { applyCustomPreset, FULL_APPLY_SCOPE, TemplateApplyScope } from './stylePacks';

export const CUSTOM_PRESETS_STORAGE_KEY = 'ucs_custom_presets';
export const FAVORITE_PACKS_STORAGE_KEY = 'ucs.favoritePacks';
export const APPLY_SCOPE_STORAGE_KEY = 'ucs.template.applyScope';

/**
 * Stored custom template entry. Older versions saved raw `StyleConfig` directly under each name;
 * newer saves wrap `{ style, aspect?, cornerRadius?, favorite?, updatedAt? }`. Both read cleanly.
 */
export interface CustomTemplateEntry {
  style: StyleConfig;
  aspect?: AspectRatioPreset;
  cornerRadius?: number;
  favorite?: boolean;
  updatedAt?: string;
}

export type CustomTemplateMap = Record<string, CustomTemplateEntry>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Normalises legacy (`StyleConfig`) and modern (`CustomTemplateEntry`) records into a uniform map. */
export function parseCustomTemplates(raw: unknown): CustomTemplateMap {
  if (!isRecord(raw)) return {};
  const out: CustomTemplateMap = {};
  for (const [name, val] of Object.entries(raw)) {
    const cleanName = name.trim();
    if (!cleanName || !isRecord(val)) continue;
    if (isRecord(val.style)) {
      const aspect = ['original', '9:16', '1:1', '4:5', '16:9'].includes(String(val.aspect))
        ? (val.aspect as AspectRatioPreset)
        : undefined;
      const cornerRadius =
        typeof val.cornerRadius === 'number' && Number.isFinite(val.cornerRadius)
          ? Math.max(0, Math.min(100, val.cornerRadius))
          : undefined;
      out[cleanName] = {
        style: val.style as unknown as StyleConfig,
        ...(aspect ? { aspect } : {}),
        ...(cornerRadius !== undefined ? { cornerRadius } : {}),
        ...(val.favorite === true ? { favorite: true } : {}),
        ...(typeof val.updatedAt === 'string' ? { updatedAt: val.updatedAt } : {}),
      };
    } else if (typeof val.fontFamily === 'string' || isRecord(val.overlay) || typeof val.preset === 'string') {
      out[cleanName] = {
        style: val as unknown as StyleConfig,
      };
    }
  }
  return out;
}

/** Captures the current project's style (and optionally aspect + rounded corners) as a custom template entry. */
export function captureCustomTemplate(
  project: CaptionsProject,
  options?: { includeFraming?: boolean; favorite?: boolean }
): CustomTemplateEntry {
  return {
    style: project.style,
    ...(options?.includeFraming
      ? {
          aspect: project.video.aspect,
          ...(typeof project.video.cornerRadius === 'number' ? { cornerRadius: project.video.cornerRadius } : {}),
        }
      : {}),
    ...(options?.favorite ? { favorite: true } : {}),
    updatedAt: new Date().toISOString(),
  };
}

/** Applies a custom template entry to the project, including saved framing when layout scope is active. */
export function applyCustomTemplateEntry(
  project: CaptionsProject,
  name: string,
  entry: CustomTemplateEntry,
  scope: TemplateApplyScope = FULL_APPLY_SCOPE
): CaptionsProject {
  const styled = applyCustomPreset(
    project,
    { ...entry.style, preset: `custom:${name}` },
    scope
  );
  if (!scope.layout || !entry.aspect) return styled;
  const dims =
    entry.aspect === 'original'
      ? {
          width: styled.video.nativeWidth || 1280,
          height: styled.video.nativeHeight || 720,
        }
      : ASPECT_DIMENSIONS[entry.aspect];
  return {
    ...styled,
    video: {
      ...styled.video,
      aspect: entry.aspect,
      width: dims.width,
      height: dims.height,
      ...(entry.cornerRadius !== undefined ? { cornerRadius: entry.cornerRadius } : {}),
    },
  };
}

/** Renames a custom template entry without losing its order or metadata. */
export function renameCustomTemplate(
  map: CustomTemplateMap,
  oldName: string,
  nextName: string
): CustomTemplateMap {
  const trimmed = nextName.trim();
  if (!trimmed || trimmed === oldName || !map[oldName]) return map;
  const out: CustomTemplateMap = {};
  for (const [k, v] of Object.entries(map)) {
    if (k === oldName) {
      out[trimmed] = { ...v, updatedAt: new Date().toISOString() };
    } else if (k !== trimmed) {
      out[k] = v;
    }
  }
  return out;
}

/** Produces a unique copy name such as "My Style (2)". */
export function nextDuplicateName(map: CustomTemplateMap, sourceName: string): string {
  const base = sourceName.replace(/\s*\(\d+\)$/, '').trim() || 'Template';
  let idx = 2;
  while (map[`${base} (${idx})`]) idx += 1;
  return `${base} (${idx})`;
}

/** Merges imported templates into an existing map, suffixing collisions cleanly. */
export function mergeImportedTemplates(
  existing: CustomTemplateMap,
  imported: unknown
): { merged: CustomTemplateMap; addedCount: number } {
  const parsed = parseCustomTemplates(
    isRecord(imported) && isRecord(imported.templates) ? imported.templates : imported
  );
  const next = { ...existing };
  let addedCount = 0;
  for (const [name, entry] of Object.entries(parsed)) {
    const targetName = next[name] ? nextDuplicateName(next, name) : name;
    next[targetName] = entry;
    addedCount += 1;
  }
  return { merged: next, addedCount };
}
