import React from 'react';
import { CaptionLook, StyleConfig } from '../types/studio';
import {
  BANNER_CREDIT_GAP,
  creditFollowsBanner,
  isBrushLook,
} from '../utils/brushBanner';
import {
  DEFAULT_MOVING_WATERMARK_SPEED,
  WATERMARK_MOVING_MOTIONS,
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
              className="text-[11px] text-amber-400 hover:underline"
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
                className={`w-5 h-5 rounded-full border transition-colors ${
                  active
                    ? 'border-amber-400 ring-2 ring-amber-400/50 scale-110'
                    : 'border-slate-600 hover:border-slate-400'
                }`}
              />
            );
          })}
          <label
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] rounded border border-slate-700 bg-panel text-slate-300 cursor-pointer hover:border-slate-500"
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
              <span className="block text-[11px] text-slate-400">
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
                className="text-[11px] text-amber-400 hover:underline"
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

      {/* Primary Handle Style & Opacity (stays still) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
        <div>
          <label
            htmlFor={compact ? 'handle-style-select-style' : 'handle-style-select-tpl'}
            className="block text-[11px] font-medium text-slate-400 mb-1"
          >
            Watermark Text Style
          </label>
          <select
            id={compact ? 'handle-style-select-style' : 'handle-style-select-tpl'}
            value={style.creditStyle ?? 'clean'}
            onChange={(e) =>
              onUpdateStyle({ creditStyle: e.target.value as StyleConfig['creditStyle'] })
            }
            className="w-full px-2.5 py-1.5 text-xs bg-panel border border-slate-700 rounded-lg text-ink focus:outline-none focus:border-amber-500"
          >
            {WATERMARK_STYLES.map((ws) => (
              <option key={ws.id} value={ws.id} title={ws.hint}>
                {ws.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-slate-400">Watermark Opacity</span>
            <span className="font-mono text-amber-300">
              {Math.round((style.creditOpacity ?? 0.92) * 100)}%
            </span>
          </div>
          <input
            type="range"
            aria-label="Watermark Opacity"
            min={0.1}
            max={1}
            step={0.05}
            value={style.creditOpacity ?? 0.92}
            onChange={(e) => onUpdateStyle({ creditOpacity: parseFloat(e.target.value) })}
            className="w-full accent-amber-500"
          />
        </div>
      </div>

      {/* 2nd Independent Moving Watermark */}
      <div className="p-2.5 rounded-lg bg-panel border border-slate-800 space-y-2.5">
        <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
          <div>
            <span className="block font-medium">2nd Moving Watermark</span>
            <span className="block text-[11px] text-slate-400">
              Add a second moving copy of your handle while the original stays still
            </span>
          </div>
          <input
            type="checkbox"
            aria-label="Enable 2nd Moving Watermark"
            checked={Boolean(style.credit2Enabled)}
            onChange={(e) =>
              onUpdateStyle({
                credit2Enabled: e.target.checked,
                ...(e.target.checked && !style.credit2Motion ? { credit2Motion: 'orbit' } : {}),
              })
            }
            className="h-4 w-4 rounded accent-amber-500"
          />
        </label>

        {style.credit2Enabled && (
          <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
            {!style.credit?.trim() && !style.credit2?.trim() && (
              <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/30 rounded-md px-2 py-1">
                Enter a handle above or custom text below to display the moving watermark.
              </p>
            )}
            <div>
              <label
                htmlFor={compact ? 'handle-2-text-style' : 'handle-2-text-tpl'}
                className="block text-[11px] font-medium text-slate-400 mb-1"
              >
                Moving Watermark Text <span className="text-slate-500">(optional)</span>
              </label>
              <input
                id={compact ? 'handle-2-text-style' : 'handle-2-text-tpl'}
                type="text"
                value={style.credit2 ?? ''}
                onChange={(e) => onUpdateStyle({ credit2: e.target.value || undefined })}
                placeholder={style.credit ? `Same as handle (${style.credit})` : 'Uses your handle text'}
                className="w-full px-2.5 py-1.5 text-xs bg-app border border-slate-700 rounded-lg text-ink focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor={compact ? 'handle-2-motion-style' : 'handle-2-motion-tpl'}
                  className="block text-[11px] font-medium text-slate-400 mb-1"
                >
                  Movement Pattern
                </label>
                <select
                  id={compact ? 'handle-2-motion-style' : 'handle-2-motion-tpl'}
                  value={style.credit2Motion ?? 'orbit'}
                  onChange={(e) =>
                    onUpdateStyle({
                      credit2Motion: e.target.value as NonNullable<StyleConfig['credit2Motion']>,
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-app border border-slate-700 rounded-lg text-ink focus:outline-none focus:border-amber-500"
                >
                  {WATERMARK_MOVING_MOTIONS.map((wm) => (
                    <option key={wm.id} value={wm.id} title={wm.hint}>
                      {wm.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="font-medium text-slate-400">Movement Speed</span>
                  <span className="font-mono text-amber-300">
                    {(style.credit2Speed ?? DEFAULT_MOVING_WATERMARK_SPEED).toFixed(2).replace(/\.00$/, '.0')}x
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Moving Watermark Speed"
                  min={0.25}
                  max={3}
                  step={0.05}
                  value={style.credit2Speed ?? DEFAULT_MOVING_WATERMARK_SPEED}
                  onChange={(e) => onUpdateStyle({ credit2Speed: parseFloat(e.target.value) })}
                  className="w-full accent-amber-500 mt-1"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor={compact ? 'handle-2-style-style' : 'handle-2-style-tpl'}
                  className="block text-[11px] font-medium text-slate-400 mb-1"
                >
                  Moving Text Style
                </label>
                <select
                  id={compact ? 'handle-2-style-style' : 'handle-2-style-tpl'}
                  value={style.credit2Style ?? style.creditStyle ?? 'clean'}
                  onChange={(e) =>
                    onUpdateStyle({ credit2Style: e.target.value as StyleConfig['credit2Style'] })
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-app border border-slate-700 rounded-lg text-ink focus:outline-none focus:border-amber-500"
                >
                  {WATERMARK_STYLES.map((ws) => (
                    <option key={ws.id} value={ws.id} title={ws.hint}>
                      {ws.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="font-medium text-slate-400">Moving Size</span>
                  <span className="font-mono text-amber-300">
                    {Math.round((style.credit2Scale ?? 0.9) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Moving Watermark Size"
                  min={0.5}
                  max={2}
                  step={0.05}
                  value={style.credit2Scale ?? 0.9}
                  onChange={(e) => onUpdateStyle({ credit2Scale: parseFloat(e.target.value) })}
                  className="w-full accent-amber-500 mt-1"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-400">Moving Watermark Opacity</span>
                <span className="font-mono text-amber-300">
                  {Math.round((style.credit2Opacity ?? 0.35) * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Moving Watermark Opacity"
                min={0.1}
                max={1}
                step={0.05}
                value={style.credit2Opacity ?? 0.35}
                onChange={(e) => onUpdateStyle({ credit2Opacity: parseFloat(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
