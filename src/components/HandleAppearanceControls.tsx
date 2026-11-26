import React from 'react';
import { CaptionLook, StyleConfig } from '../types/studio';
import {
  BANNER_CREDIT_GAP,
  creditFollowsBanner,
  isBrushLook,
} from '../utils/brushBanner';
import {
  WATERMARK_MOTIONS,
  WATERMARK_STYLES,
} from '../utils/watermark';

const CREDIT_FONTS: { id: string; name: string }[] = [
  { id: 'Plus Jakarta Sans', name: 'Plus Jakarta (Clean)' },
  { id: 'DM Sans', name: 'DM Sans' },
  { id: 'JetBrains Mono', name: 'JetBrains Mono' },
  { id: 'Noto Nastaliq Urdu', name: 'Noto Nastaliq' },
  { id: 'Jameel Noori Nastaleeq', name: 'Jameel Noori' },
  { id: 'Gulzar', name: 'Gulzar' },
  { id: 'Amiri', name: 'Amiri (Arabic)' },
];

const CREDIT_COLORS = [
  '#FFFFFF',
  '#FACC15',
  '#0F0F12',
  '#CBD5E1',
  '#FB923C',
  '#38BDF8',
  '#F472B6',
  '#34D399',
];

const HANDLE_SPOTS = [
  { label: 'Top Left', x: 0.15, y: 0.08 },
  { label: 'Top Right', x: 0.85, y: 0.08 },
  { label: 'Bottom Ctr', x: 0.5, y: 0.92 },
  { label: 'Bottom Right', x: 0.85, y: 0.92 },
];

interface HandleAppearanceControlsProps {
  style: StyleConfig;
  look: CaptionLook | undefined;
  onUpdateStyle: (patch: Partial<StyleConfig>) => void;
  compact?: boolean;
}

/**
 * Shared controls for creator handle font, size, color, banner anchoring, and placement.
 */
export const HandleAppearanceControls: React.FC<HandleAppearanceControlsProps> = ({
  style,
  look,
  onUpdateStyle,
  compact = false,
}) => {
  const isBrush = isBrushLook(look);
  const anchored = creditFollowsBanner(style, look);
  const scale = style.creditScale ?? 1;
  const gap = style.creditGap ?? BANNER_CREDIT_GAP;

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label
            htmlFor={compact ? 'handle-font-select-style' : 'handle-font-select-tpl'}
            className="block text-[11px] font-medium text-slate-400 mb-1"
          >
            Handle Font
          </label>
          <select
            id={compact ? 'handle-font-select-style' : 'handle-font-select-tpl'}
            value={style.creditFont ?? ''}
            onChange={(e) => onUpdateStyle({ creditFont: e.target.value || undefined })}
            className="w-full px-2.5 py-1.5 text-xs bg-panel border border-slate-700 rounded-lg text-ink focus:outline-none focus:border-amber-500"
          >
            <option value="">Default (Plus Jakarta)</option>
            {CREDIT_FONTS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
            {style.customFontName && (
              <option value={style.customFontName}>{style.customFontName} (Custom)</option>
            )}
          </select>
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span className="font-medium text-slate-400">Handle Size</span>
            <span className="font-mono text-amber-300">{Math.round(scale * 100)}%</span>
          </div>
          <input
            type="range"
            aria-label="Handle Size"
            min={0.6}
            max={2.2}
            step={0.05}
            value={scale}
            onChange={(e) => onUpdateStyle({ creditScale: parseFloat(e.target.value) })}
            className="w-full accent-amber-500 mt-1"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-slate-400">Handle Color</span>
          {style.creditColor && (
            <button
              type="button"
              onClick={() => onUpdateStyle({ creditColor: undefined })}
              className="text-[10px] text-amber-400 hover:underline"
            >
              Auto
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {CREDIT_COLORS.map((hex) => {
            const active = style.creditColor?.toUpperCase() === hex.toUpperCase();
            return (
              <button
                key={hex}
                type="button"
                aria-label={`Handle color ${hex}`}
                onClick={() => onUpdateStyle({ creditColor: hex })}
                style={{ backgroundColor: hex }}
                className={`w-5 h-5 rounded-full border transition-transform ${
                  active
                    ? 'border-amber-400 ring-2 ring-amber-400/50 scale-110'
                    : 'border-slate-600 hover:scale-105'
                }`}
              />
            );
          })}
          <label
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded border border-slate-700 bg-panel text-slate-300 cursor-pointer hover:border-slate-500"
            title="Pick any custom handle color"
          >
            <span>Custom</span>
            <input
              type="color"
              aria-label="Custom Handle Color"
              value={style.creditColor && /^#[0-9a-f]{6}$/i.test(style.creditColor) ? style.creditColor : '#FFFFFF'}
              onChange={(e) => onUpdateStyle({ creditColor: e.target.value })}
              className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
            />
          </label>
        </div>
      </div>

      {isBrush && (
        <div className="p-2.5 rounded-lg bg-panel border border-slate-800 space-y-2">
          <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
            <div>
              <span className="block font-medium">Anchor under banner</span>
              <span className="block text-[10px] text-slate-400">
                Keep your handle tucked directly beneath the paper/brush banner
              </span>
            </div>
            <input
              type="checkbox"
              checked={style.creditUnderBanner !== false}
              onChange={(e) => onUpdateStyle({ creditUnderBanner: e.target.checked })}
              className="h-4 w-4 rounded accent-amber-500"
            />
          </label>

          {style.creditUnderBanner !== false && (
            <div>
              <div className="flex justify-between text-[11px] mb-0.5">
                <span className="text-slate-400">Gap Below Banner</span>
                <span className="font-mono text-slate-300">{Math.round(gap)}px</span>
              </div>
              <input
                type="range"
                aria-label="Gap Below Banner"
                min={4}
                max={48}
                step={2}
                value={gap}
                onChange={(e) => onUpdateStyle({ creditGap: parseInt(e.target.value, 10) })}
                className="w-full accent-amber-500"
              />
            </div>
          )}
        </div>
      )}

      {!anchored && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-300 font-medium">Watermark Location</span>
            {(style.creditX !== undefined || style.creditY !== undefined) && (
              <button
                type="button"
                onClick={() => onUpdateStyle({ creditX: undefined, creditY: undefined })}
                className="text-[10px] text-amber-400 hover:underline"
              >
                Reset to default
              </button>
            )}
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {HANDLE_SPOTS.map((loc) => {
              const active =
                style.creditX !== undefined &&
                Math.abs(style.creditX - loc.x) < 0.08 &&
                style.creditY !== undefined &&
                Math.abs(style.creditY - loc.y) < 0.08;
              return (
                <button
                  key={loc.label}
                  type="button"
                  onClick={() => onUpdateStyle({ creditX: loc.x, creditY: loc.y, creditUnderBanner: false })}
                  className={`py-1.5 text-xs rounded-lg border font-medium transition-colors ${
                    active
                      ? 'bg-amber-500 text-on-accent border-amber-400 font-semibold'
                      : 'bg-panel border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {loc.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Stylish Watermark Text Style */}
      <div className="space-y-1.5">
        <span className="block text-[11px] font-medium text-slate-400">Watermark Text Style</span>
        <div className="grid grid-cols-3 gap-1.5">
          {WATERMARK_STYLES.map((ws) => {
            const active = (style.creditStyle ?? 'clean') === ws.id;
            return (
              <button
                key={ws.id}
                type="button"
                title={ws.hint}
                onClick={() => onUpdateStyle({ creditStyle: ws.id, creditUnderBanner: false })}
                className={`py-1.5 px-2 text-[11px] rounded-lg border font-medium transition-colors truncate ${
                  active
                    ? 'bg-amber-500 text-on-accent border-amber-400 font-semibold'
                    : 'bg-panel border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                {ws.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Watermark Opacity */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-slate-400">Watermark Opacity</span>
          <span className="font-mono text-amber-300">
            {Math.round((style.creditOpacity ?? 0.92) * 100)}%
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1.5 mb-1">
          {[0.25, 0.5, 0.75, 1.0].map((op) => {
            const active = Math.abs((style.creditOpacity ?? 0.92) - op) < 0.04;
            return (
              <button
                key={op}
                type="button"
                onClick={() => onUpdateStyle({ creditOpacity: op, creditUnderBanner: false })}
                className={`py-1 text-[10px] rounded border font-medium transition-colors ${
                  active
                    ? 'bg-amber-500 text-on-accent border-amber-400 font-semibold'
                    : 'bg-panel border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                {Math.round(op * 100)}%
              </button>
            );
          })}
        </div>
        <input
          type="range"
          aria-label="Watermark Opacity"
          min={0.1}
          max={1}
          step={0.05}
          value={style.creditOpacity ?? 0.92}
          onChange={(e) => onUpdateStyle({ creditOpacity: parseFloat(e.target.value), creditUnderBanner: false })}
          className="w-full accent-amber-500"
        />
      </div>

      {/* Watermark Movement Presets */}
      <div className="space-y-1.5">
        <span className="block text-[11px] font-medium text-slate-400">Watermark Movement</span>
        <div className="grid grid-cols-3 gap-1.5">
          {WATERMARK_MOTIONS.map((wm) => {
            const active = (style.creditMotion ?? 'static') === wm.id;
            return (
              <button
                key={wm.id}
                type="button"
                title={wm.hint}
                onClick={() =>
                  onUpdateStyle({
                    creditMotion: wm.id,
                    ...(wm.id !== 'static' ? { creditUnderBanner: false } : {}),
                  })
                }
                className={`py-1.5 px-2 text-[11px] rounded-lg border font-medium transition-colors truncate ${
                  active
                    ? 'bg-amber-500 text-on-accent border-amber-400 font-semibold'
                    : 'bg-panel border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                {wm.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
