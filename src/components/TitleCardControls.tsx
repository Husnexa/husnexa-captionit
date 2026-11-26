import React from 'react';
import { AlignCenter, AlignLeft, AlignRight, Move, Square, Type } from 'lucide-react';
import { CaptionsProject, OverlayConfig, resolveOverlay } from '../types/studio';
import { TITLE_INTRO_S, TITLE_MAX_S, TITLE_MIN_S, titleEnd } from '../utils/titleCard';

interface TitleCardControlsProps {
  project: CaptionsProject;
  onUpdateProject: (next: CaptionsProject) => void;
  onSeek: (timeSec: number) => void;
  /** Optional wrapper class name so it blends into both StyleAndEmojiPanel and OverlayPanel. */
  className?: string;
}

const TEXT_COLORS = ['#FFFFFF', '#FACC15', '#FB923C', '#F87171', '#F472B6', '#A78BFA', '#38BDF8', '#34D399'];
const BAR_COLORS = ['#000000', '#111827', '#1E293B', '#FFFFFF', '#FACC15', '#FB923C', '#EF4444', '#38BDF8'];

const Swatches: React.FC<{ colors: string[]; value: string; onChange: (hex: string) => void; ariaLabel?: string }> = ({
  colors,
  value,
  onChange,
  ariaLabel = 'Custom color picker',
}) => (
  <div className="flex flex-wrap items-center gap-1.5">
    {colors.map((hex) => (
      <button
        key={hex}
        type="button"
        onClick={() => onChange(hex)}
        title={hex}
        style={{ background: hex }}
        className={`w-6 h-6 rounded-full border-2 transition-transform ${
          value.toLowerCase() === hex.toLowerCase()
            ? 'border-amber-400 scale-110 shadow-sm'
            : 'border-slate-700 hover:border-slate-400'
        }`}
      />
    ))}
    <label className="relative inline-flex items-center justify-center w-7 h-7 rounded-full border border-slate-700 bg-app cursor-pointer hover:border-slate-400 overflow-hidden">
      <input
        type="color"
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'}
        onChange={(e) => onChange(e.target.value)}
        title={ariaLabel}
        aria-label={ariaLabel}
        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
      />
      <span className="text-[10px] text-slate-300 font-bold">#</span>
    </label>
  </div>
);

/**
 * Shared Opening Title Card controls: text, colors, position (X/Y), rectangle bar, and duration.
 */
export const TitleCardControls: React.FC<TitleCardControlsProps> = ({
  project,
  onUpdateProject,
  onSeek,
  className = 'p-4 bg-app border border-slate-800 rounded-xl space-y-3.5',
}) => {
  const ov = resolveOverlay(project.style);
  const patch = (p: Partial<OverlayConfig>) =>
    onUpdateProject({
      ...project,
      style: {
        ...project.style,
        overlay: { ...ov, ...p },
      },
    });

  const posY = ov.titlePositionY ?? 0.42;
  const posX = ov.titlePositionX ?? 0.5;
  const barOn = ov.titleBar ?? false;
  const barColor = ov.titleBarColor || '#000000';
  const barOpacity = ov.titleBarOpacity ?? 0.72;
  const barRadius = ov.titleBarRadius ?? 8;
  const barPadding = ov.titleBarPadding ?? 28;

  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Type className="w-4 h-4 text-amber-400" />
            Opening Title Card
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Intro title text, position, and background rectangle bar
          </p>
        </div>
        <input
          type="checkbox"
          checked={ov.titleCard}
          onChange={(e) => {
            const checked = e.target.checked;
            patch({
              titleCard: checked,
              ...(checked && ov.titleBar === undefined ? { titleBar: true } : {}),
            });
          }}
          aria-label="Show Opening Title Card"
          className="h-4 w-4 shrink-0 rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0 cursor-pointer"
        />
      </div>

      {ov.titleCard && (
        <div className="pt-2.5 space-y-3 border-t border-slate-800/80">
          <div className="space-y-2">
            <input
              type="text"
              value={ov.titleText}
              onChange={(e) => patch({ titleText: e.target.value })}
              placeholder="Title text (Urdu or English)"
              className="w-full px-3 py-2 text-xs bg-panel border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
            />
            <input
              type="text"
              value={ov.titleSubtext}
              onChange={(e) => patch({ titleSubtext: e.target.value })}
              placeholder="Subtitle / author name (optional)"
              className="w-full px-3 py-2 text-xs bg-panel border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="space-y-2">
            <div>
              <p className="text-[11px] text-slate-400 mb-1.5">Title colour</p>
              <Swatches
                colors={TEXT_COLORS}
                value={ov.titleColor || ov.captionColor}
                onChange={(hex) => patch({ titleColor: hex })}
                ariaLabel="Custom title text color"
              />
            </div>
            <div>
              <p className="text-[11px] text-slate-400 mb-1.5">Underline &amp; subtitle colour</p>
              <Swatches
                colors={TEXT_COLORS}
                value={ov.titleAccentColor || ov.accentColor}
                onChange={(hex) => patch({ titleAccentColor: hex })}
                ariaLabel="Custom title accent color"
              />
            </div>
          </div>

          {/* Bar & Position (folded into <details> so card is compact by default) */}
          <details className="p-3 bg-panel border border-slate-800 rounded-lg">
            <summary className="text-xs font-medium text-slate-200 cursor-pointer select-none flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <Move className="w-3.5 h-3.5 text-amber-400" />
                <span>Bar &amp; Position</span>
              </span>
              <span className="text-[10px] text-slate-400 font-normal">
                {barOn ? 'Bar On' : 'Bar Off'} · {Math.round(posX * 100)}%, {Math.round(posY * 100)}%
              </span>
            </summary>

            <div className="pt-3 mt-2.5 border-t border-slate-800/80 space-y-3">
              {/* Rectangle Bar Underneath */}
              <div className="p-2.5 bg-app border border-slate-800 rounded-lg space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                    <Square className="w-3.5 h-3.5 text-amber-400" />
                    Rectangle Bar Behind Text
                  </span>
                  <input
                    type="checkbox"
                    checked={barOn}
                    onChange={(e) => patch({ titleBar: e.target.checked })}
                    aria-label="Rectangle Bar Behind Text"
                    className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0 cursor-pointer"
                  />
                </div>

                {barOn && (
                  <div className="pt-2 space-y-2.5 border-t border-slate-800/80">
                    <div>
                      <p className="text-[11px] text-slate-400 mb-1.5">Bar colour</p>
                      <Swatches
                        colors={BAR_COLORS}
                        value={barColor}
                        onChange={(hex) => patch({ titleBarColor: hex })}
                        ariaLabel="Custom rectangle bar color"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="flex justify-between text-[11px] mb-1">
                          <span className="text-slate-400">Bar opacity</span>
                          <span className="font-mono text-slate-300">{Math.round(barOpacity * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0.2}
                          max={1}
                          step={0.05}
                          value={barOpacity}
                          onChange={(e) => patch({ titleBarOpacity: parseFloat(e.target.value) })}
                          aria-label="Title bar opacity"
                          className="w-full accent-amber-500 cursor-pointer"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] mb-1">
                          <span className="text-slate-400">Corner radius</span>
                          <span className="font-mono text-slate-300">{barRadius}px</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={36}
                          step={2}
                          value={barRadius}
                          onChange={(e) => patch({ titleBarRadius: parseInt(e.target.value, 10) })}
                          aria-label="Title bar corner radius"
                          className="w-full accent-amber-500 cursor-pointer"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="text-slate-400">Bar padding</span>
                        <span className="font-mono text-slate-300">{barPadding}px</span>
                      </div>
                      <input
                        type="range"
                        min={12}
                        max={80}
                        step={2}
                        value={barPadding}
                        onChange={(e) => patch({ titleBarPadding: parseInt(e.target.value, 10) })}
                        aria-label="Title bar horizontal padding"
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Position Controls */}
              <div className="p-2.5 bg-app border border-slate-800 rounded-lg space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                    <Move className="w-3.5 h-3.5 text-amber-400" />
                    Title Position
                  </span>
                  {(ov.titlePositionY !== undefined || ov.titlePositionX !== undefined) && (
                    <button
                      type="button"
                      onClick={() => patch({ titlePositionY: undefined, titlePositionX: undefined })}
                      className="text-[11px] text-amber-400 hover:underline"
                    >
                      Reset
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { label: 'Top (18%)', pos: 0.18 },
                    { label: 'Center (50%)', pos: 0.5 },
                    { label: 'Bottom (78%)', pos: 0.78 },
                  ].map((p) => {
                    const active = ov.titlePositionY !== undefined && Math.abs(ov.titlePositionY - p.pos) < 0.04;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => patch({ titlePositionY: p.pos })}
                        className={`py-1 text-[11px] rounded-md border font-medium transition-colors ${
                          active
                            ? 'bg-amber-500 text-on-accent border-amber-400 font-semibold'
                            : 'bg-panel border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Vertical height (Y)</span>
                    <span className="font-mono text-slate-300">{Math.round(posY * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={0.9}
                    step={0.01}
                    value={posY}
                    onChange={(e) => patch({ titlePositionY: parseFloat(e.target.value) })}
                    aria-label="Title vertical position"
                    className="w-full accent-amber-500 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Horizontal position (X)</span>
                    <span className="font-mono text-slate-300">{Math.round(posX * 100)}%</span>
                  </div>
                  <div className="flex items-center gap-1.5 mb-1.5">
                    {[
                      { label: 'Left', pos: 0.25, icon: <AlignLeft className="w-3 h-3" /> },
                      { label: 'Center', pos: 0.5, icon: <AlignCenter className="w-3 h-3" /> },
                      { label: 'Right', pos: 0.75, icon: <AlignRight className="w-3 h-3" /> },
                    ].map((h) => {
                      const active = Math.abs(posX - h.pos) < 0.04;
                      return (
                        <button
                          key={h.label}
                          type="button"
                          onClick={() => patch({ titlePositionX: h.pos })}
                          className={`flex-1 py-1 text-[11px] rounded border transition-colors flex items-center justify-center gap-1 ${
                            active
                              ? 'bg-amber-500 text-on-accent border-amber-400 font-semibold'
                              : 'bg-panel border-slate-800 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          {h.icon} {h.label}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={0.9}
                    step={0.01}
                    value={posX}
                    onChange={(e) => patch({ titlePositionX: parseFloat(e.target.value) })}
                    aria-label="Title horizontal position"
                    className="w-full accent-amber-500 cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </details>

          {/* Duration */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>How long it stays</span>
              <span className="font-mono text-slate-400">{titleEnd(ov, project.video.duration).toFixed(1)}s</span>
            </div>
            <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="How long the title stays">
              {(
                [
                  { id: 'seconds', label: 'Seconds' },
                  { id: 'half', label: 'Half video' },
                  { id: 'whole', label: 'Whole video' },
                ] as const
              ).map((opt) => {
                const on = (ov.titleLength ?? 'seconds') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => patch({ titleLength: opt.id })}
                    className={`py-1 text-[11px] rounded-md border transition-colors ${
                      on
                        ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                        : 'border-slate-700 bg-panel text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {(ov.titleLength ?? 'seconds') === 'seconds' && (
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={TITLE_MIN_S}
                  max={TITLE_MAX_S}
                  step={0.5}
                  value={ov.titleSeconds}
                  onChange={(e) => patch({ titleSeconds: parseFloat(e.target.value) })}
                  aria-label="Title seconds"
                  className="flex-1 accent-amber-500 cursor-pointer"
                />
                <input
                  type="number"
                  min={TITLE_MIN_S}
                  max={TITLE_MAX_S}
                  step={0.5}
                  value={ov.titleSeconds}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) patch({ titleSeconds: Math.min(TITLE_MAX_S, Math.max(TITLE_MIN_S, v)) });
                  }}
                  aria-label="Title seconds (type a number)"
                  className="w-14 px-1.5 py-0.5 text-xs font-mono text-right bg-panel border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>
            )}
            {ov.titlePositionY === undefined && titleEnd(ov, project.video.duration) > TITLE_INTRO_S + 1.6 && (
              <p className="text-[11px] text-slate-500">
                It opens as a big card, then moves to the top of the video and stays there.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => onSeek(0)}
            className="w-full py-1.5 text-xs font-medium text-amber-300 hover:text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg transition-colors flex items-center justify-center gap-1.5"
          >
            Jump to 0.0s to preview title card
          </button>
        </div>
      )}
    </div>
  );
};
