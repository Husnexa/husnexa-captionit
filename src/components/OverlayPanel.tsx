import React from 'react';
import { RotateCcw } from 'lucide-react';
import {
  CaptionAnimation,
  CaptionLook,
  CaptionsProject,
  DEFAULT_OVERLAY,
  OverlayConfig,
  OverlayTint,
  resolveOverlay,
} from '../types/studio';
import { cssFilterString, filterRecipe, FILTERS, FRAMES, PARTICLES } from '../utils/overlayFx';

interface OverlayPanelProps {
  project: CaptionsProject;
  onUpdateProject: (next: CaptionsProject) => void;
  onSeek: (timeSec: number) => void;
}

const LOOKS: { id: CaptionLook; label: string; hint: string }[] = [
  { id: 'classic', label: 'Classic', hint: 'Plain text with a soft shadow' },
  { id: 'box', label: 'Box', hint: 'Text on a dark plate, easy to read' },
  { id: 'outline', label: 'Outline', hint: 'Bold black edge around the letters' },
  { id: 'neon', label: 'Neon', hint: 'Glowing text in your accent color' },
];

const ANIMATIONS: { id: CaptionAnimation; label: string; hint: string }[] = [
  { id: 'none', label: 'None', hint: 'Captions just appear' },
  { id: 'fade', label: 'Fade', hint: 'Fades in' },
  { id: 'pop', label: 'Pop', hint: 'Grows in with a bounce' },
  { id: 'bounce', label: 'Bounce', hint: 'Drops in and bounces' },
  { id: 'slide-up', label: 'Slide up', hint: 'Rises into place' },
  { id: 'slide-in', label: 'Slide in', hint: 'Slides in from the right' },
  { id: 'word-pop', label: 'Word pop', hint: 'Each spoken word pops' },
  { id: 'typewriter', label: 'Typewriter', hint: 'Letters type out as spoken' },
];

const TINTS: { id: OverlayTint; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Cool' },
  { id: 'rose', label: 'Rose' },
  { id: 'sepia', label: 'Sepia' },
  { id: 'mono', label: 'Black & white' },
];

const COLOR_CHOICES = ['#FFFFFF', '#FACC15', '#FB923C', '#F87171', '#F472B6', '#A78BFA', '#38BDF8', '#34D399'];

const QUICK_LOOKS: { name: string; hint: string; patch: Partial<OverlayConfig> }[] = [
  { name: 'Plain', hint: 'No effects', patch: {} },
  {
    name: 'Cinematic',
    hint: 'Bars, dark edges, warm color',
    patch: { letterbox: 0.1, vignette: 0.45, grain: 0.25, tint: 'warm', tintAmount: 0.2 },
  },
  {
    name: 'Dreamy',
    hint: 'Soft glow and light leaks',
    patch: { glow: 0.55, lightLeaks: 0.5, tint: 'rose', tintAmount: 0.18, vignette: 0.2 },
  },
  {
    name: 'Old film',
    hint: 'Grain and sepia',
    patch: { grain: 0.6, tint: 'sepia', tintAmount: 0.5, vignette: 0.5 },
  },
  {
    name: 'Neon night',
    hint: 'Glowing captions, cool tone',
    patch: { captionLook: 'neon', accentColor: '#38BDF8', glow: 0.35, tint: 'cool', tintAmount: 0.22, vignette: 0.3 },
  },
  {
    name: 'Golden film',
    hint: 'Warm filter, dust and grain',
    patch: { filter: 'golden', filterAmount: 0.8, particles: 'dust', particleAmount: 0.4, grain: 0.3, vignette: 0.35 },
  },
  {
    name: 'Love story',
    hint: 'Pastel colour and floating hearts',
    patch: { filter: 'pastel', filterAmount: 0.8, particles: 'hearts', particleAmount: 0.45, glow: 0.3 },
  },
  {
    name: 'Winter',
    hint: 'Cold colour and falling snow',
    patch: { filter: 'cold', filterAmount: 0.85, particles: 'snow', particleAmount: 0.6, vignette: 0.25 },
  },
  {
    name: 'Vlog camera',
    hint: 'REC frame, vivid colour',
    patch: { frameOverlay: 'rec', filter: 'vivid', filterAmount: 0.6 },
  },
  {
    name: 'Night city',
    hint: 'Teal & orange with bokeh lights',
    patch: { filter: 'teal-orange', filterAmount: 0.9, particles: 'bokeh', particleAmount: 0.6, vignette: 0.3 },
  },
  {
    name: 'Karaoke',
    hint: 'Highlights each spoken word',
    patch: { wordHighlight: true, captionLook: 'outline', accentColor: '#FACC15', progressBar: true },
  },
];

const Section: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({ title, hint, children }) => (
  <section className="p-4 bg-app border border-slate-800 rounded-xl space-y-3">
    <div>
      <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
      {hint && <p className="text-xs text-slate-400 mt-0.5">{hint}</p>}
    </div>
    {children}
  </section>
);

const Slider: React.FC<{
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}> = ({ label, value, min = 0, max = 1, step = 0.01, format, onChange }) => (
  <label className="flex items-center gap-3 text-xs text-slate-300">
    <span className="w-28 shrink-0">{label}</span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="flex-1 accent-amber-500"
    />
    <span className="w-12 text-right tabular-nums text-slate-400">
      {format ? format(value) : `${Math.round(value * 100)}%`}
    </span>
  </label>
);

/** -1..1 shown as -100..+100. */
const signed = (v: number) => (Math.abs(v) < 0.005 ? '0' : `${v > 0 ? '+' : ''}${Math.round(v * 100)}`);

const Swatches: React.FC<{ value: string; onChange: (hex: string) => void }> = ({ value, onChange }) => (
  <div className="flex flex-wrap items-center gap-1.5">
    {COLOR_CHOICES.map((hex) => (
      <button
        key={hex}
        type="button"
        onClick={() => onChange(hex)}
        title={hex}
        style={{ background: hex }}
        className={`w-6 h-6 rounded-full border-2 ${
          value.toLowerCase() === hex.toLowerCase() ? 'border-ink' : 'border-slate-700 hover:border-slate-500'
        }`}
      />
    ))}
    <input
      type="color"
      value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'}
      onChange={(e) => onChange(e.target.value)}
      title="Pick any color"
      className="w-7 h-7 rounded bg-transparent border border-slate-700 cursor-pointer"
    />
  </div>
);

const Toggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string }> = ({
  checked,
  onChange,
  label,
}) => (
  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-200 cursor-pointer">
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="rounded border-slate-700 bg-slate-900 text-amber-500"
    />
    {label}
  </label>
);

export const OverlayPanel: React.FC<OverlayPanelProps> = ({ project, onUpdateProject, onSeek }) => {
  const ov = resolveOverlay(project.style);

  const patch = (next: Partial<OverlayConfig>) =>
    onUpdateProject({
      ...project,
      style: { ...project.style, overlay: { ...project.style.overlay, ...next } },
    });

  const applyQuickLook = (next: Partial<OverlayConfig>) =>
    onUpdateProject({
      ...project,
      style: {
        ...project.style,
        // a quick look replaces the effect settings but keeps the title card and progress bar the user typed
        overlay: {
          ...DEFAULT_OVERLAY,
          titleCard: ov.titleCard,
          titleText: ov.titleText,
          titleSubtext: ov.titleSubtext,
          titleSeconds: ov.titleSeconds,
          progressColor: ov.progressColor,
          progressPosition: ov.progressPosition,
          progressThickness: ov.progressThickness,
          captionColor: ov.captionColor,
          ...next,
        },
      },
    });

  const fieldCls =
    'w-full px-3 py-2 text-sm bg-panel border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500';

  return (
    <div className="p-4 space-y-4 overflow-y-auto h-full">
      {/* One-click looks */}
      <Section title="Quick looks" hint="Pick one to start, then fine-tune below.">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {QUICK_LOOKS.map((q) => (
            <button
              key={q.name}
              type="button"
              onClick={() => applyQuickLook(q.patch)}
              className="text-left px-3 py-2 rounded-lg border border-slate-700 bg-panel hover:border-amber-500/60 hover:bg-slate-800"
            >
              <span className="block text-sm font-medium text-slate-100">{q.name}</span>
              <span className="block text-[11px] text-slate-500 mt-0.5">{q.hint}</span>
            </button>
          ))}
        </div>
      </Section>

      {/* Colour filters */}
      <Section title="Filters" hint="A colour look for the whole video, then fine-tune it.">
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {FILTERS.map((f) => {
            const on = ov.filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => patch({ filter: f.id })}
                title={f.hint}
                aria-pressed={on}
                className={`overflow-hidden rounded-lg border text-left ${
                  on ? 'border-amber-500 ring-1 ring-amber-500' : 'border-slate-700 hover:border-slate-500'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="block h-9"
                  style={{
                    background: 'linear-gradient(135deg, #f4b183 0%, #e86f5b 30%, #3f8fb0 62%, #1d2b3a 100%)',
                    filter: cssFilterString(filterRecipe({ filter: f.id })),
                  }}
                />
                <span className={`block px-1.5 py-1 text-[11px] font-medium ${on ? 'text-amber-100 bg-amber-500/15' : 'text-slate-300 bg-panel'}`}>
                  {f.label}
                </span>
              </button>
            );
          })}
        </div>
        {ov.filter !== 'none' && (
          <Slider label="Filter strength" value={ov.filterAmount} onChange={(v) => patch({ filterAmount: v })} />
        )}
        <div className="pt-1 space-y-2">
          <Slider label="Brightness" value={ov.brightness} min={-1} max={1} format={signed} onChange={(v) => patch({ brightness: v })} />
          <Slider label="Contrast" value={ov.contrast} min={-1} max={1} format={signed} onChange={(v) => patch({ contrast: v })} />
          <Slider label="Saturation" value={ov.saturation} min={-1} max={1} format={signed} onChange={(v) => patch({ saturation: v })} />
          <Slider label="Warmth" value={ov.warmth} min={-1} max={1} format={signed} onChange={(v) => patch({ warmth: v })} />
          <Slider label="Fade" value={ov.fade} onChange={(v) => patch({ fade: v })} />
          {(ov.brightness || ov.contrast || ov.saturation || ov.warmth || ov.fade) ? (
            <button
              type="button"
              onClick={() => patch({ brightness: 0, contrast: 0, saturation: 0, warmth: 0, fade: 0 })}
              className="text-[11px] font-medium text-amber-300 hover:text-amber-200"
            >
              Reset adjustments
            </button>
          ) : null}
        </div>
      </Section>

      {/* Moving overlays and frames */}
      <Section title="Overlays" hint="Moving layers and frames on top of the video.">
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Moving overlay">
          {PARTICLES.map((p) => {
            const on = ov.particles === p.id;
            return (
              <button key={p.id} type="button" role="radio" aria-checked={on} title={p.hint} onClick={() => patch({ particles: p.id })}
                className={`px-2.5 py-1.5 rounded-lg border text-xs ${
                  on ? 'border-amber-500 bg-amber-500/15 text-amber-100' : 'border-slate-700 bg-panel text-slate-300 hover:bg-slate-800'
                }`}>
                {p.label}
              </button>
            );
          })}
        </div>
        {ov.particles !== 'none' && (
          <Slider label="How much" value={ov.particleAmount} onChange={(v) => patch({ particleAmount: v })} />
        )}
        <p className="pt-1 text-xs text-slate-400">Frame</p>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Frame">
          {FRAMES.map((f) => {
            const on = ov.frameOverlay === f.id;
            return (
              <button key={f.id} type="button" role="radio" aria-checked={on} title={f.hint} onClick={() => patch({ frameOverlay: f.id })}
                className={`px-2.5 py-1.5 rounded-lg border text-xs ${
                  on ? 'border-amber-500 bg-amber-500/15 text-amber-100' : 'border-slate-700 bg-panel text-slate-300 hover:bg-slate-800'
                }`}>
                {f.label}
              </button>
            );
          })}
        </div>
      </Section>

      {/* Caption looks */}
      <Section title="Caption style" hint="How the words look on the video.">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {LOOKS.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => patch({ captionLook: l.id })}
              title={l.hint}
              className={`px-3 py-2 rounded-lg border text-sm ${
                ov.captionLook === l.id
                  ? 'border-amber-500 bg-amber-500/15 text-amber-100'
                  : 'border-slate-700 bg-panel text-slate-300 hover:bg-slate-800'
              }`}
            >
              {l.label}
              <span className="block text-[10px] text-slate-500 mt-0.5 leading-tight">{l.hint}</span>
            </button>
          ))}
        </div>

        <div className="space-y-2">
          <p className="text-xs text-slate-400">Text color</p>
          <Swatches value={ov.captionColor} onChange={(hex) => patch({ captionColor: hex })} />
        </div>

        <div className="space-y-2">
          <Toggle
            checked={ov.wordHighlight}
            onChange={(v) => patch({ wordHighlight: v })}
            label="Highlight the word being spoken"
          />
          {ov.wordHighlight && (
            <div className="space-y-2 pl-6">
              <p className="text-xs text-slate-400">Highlight color</p>
              <Swatches value={ov.accentColor} onChange={(hex) => patch({ accentColor: hex })} />
            </div>
          )}
          {!ov.wordHighlight && ov.captionLook === 'neon' && (
            <div className="space-y-2 pl-6">
              <p className="text-xs text-slate-400">Glow color</p>
              <Swatches value={ov.accentColor} onChange={(hex) => patch({ accentColor: hex })} />
            </div>
          )}
        </div>
      </Section>

      {/* Caption animation */}
      <Section title="Caption animation" hint="How each caption comes in.">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {ANIMATIONS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => patch({ animation: a.id })}
              title={a.hint}
              className={`px-3 py-2 rounded-lg border text-sm ${
                ov.animation === a.id
                  ? 'border-amber-500 bg-amber-500/15 text-amber-100'
                  : 'border-slate-700 bg-panel text-slate-300 hover:bg-slate-800'
              }`}
            >
              {a.label}
              <span className="block text-[10px] text-slate-500 mt-0.5 leading-tight">{a.hint}</span>
            </button>
          ))}
        </div>
        {ov.animation !== 'none' && (
          <Slider
            label="Speed"
            value={ov.animationSpeed}
            min={0.5}
            max={2}
            step={0.05}
            format={(v) => `${v.toFixed(2).replace(/0$/, '')}×`}
            onChange={(v) => patch({ animationSpeed: v })}
          />
        )}
      </Section>

      {/* Visual effects */}
      <Section title="Picture effects" hint="Layers on top of your video.">
        <Slider label="Film grain" value={ov.grain} onChange={(v) => patch({ grain: v })} />
        <Slider label="Light leaks" value={ov.lightLeaks} onChange={(v) => patch({ lightLeaks: v })} />
        <Slider label="Soft glow" value={ov.glow} onChange={(v) => patch({ glow: v })} />
        <Slider label="Dark edges" value={ov.vignette} onChange={(v) => patch({ vignette: v })} />
        <Slider
          label="Cinema bars"
          value={ov.letterbox}
          max={0.2}
          step={0.005}
          format={(v) => (v < 0.01 ? 'Off' : `${Math.round(v * 100)}%`)}
          onChange={(v) => patch({ letterbox: v })}
        />

        <div className="pt-1 space-y-2">
          <p className="text-xs text-slate-400">Color tint</p>
          <div className="flex flex-wrap gap-1.5">
            {TINTS.map((tint) => (
              <button
                key={tint.id}
                type="button"
                onClick={() => patch({ tint: tint.id })}
                className={`px-3 py-1.5 text-xs rounded-full border ${
                  ov.tint === tint.id
                    ? 'border-amber-500 bg-amber-500/15 text-amber-100'
                    : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {tint.label}
              </button>
            ))}
          </div>
          {ov.tint !== 'none' && (
            <Slider label="Tint strength" value={ov.tintAmount} onChange={(v) => patch({ tintAmount: v })} />
          )}
        </div>
      </Section>

      {/* Progress bar */}
      <Section title="Progress bar" hint="A thin bar that fills up as the video plays.">
        <Toggle checked={ov.progressBar} onChange={(v) => patch({ progressBar: v })} label="Show a progress bar" />
        {ov.progressBar && (
          <div className="space-y-3 pl-6">
            <div className="flex gap-1.5">
              {(['bottom', 'top'] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => patch({ progressPosition: pos })}
                  className={`px-3 py-1.5 text-xs rounded-full border ${
                    ov.progressPosition === pos
                      ? 'border-amber-500 bg-amber-500/15 text-amber-100'
                      : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {pos === 'bottom' ? 'At the bottom' : 'At the top'}
                </button>
              ))}
            </div>
            <Swatches value={ov.progressColor} onChange={(hex) => patch({ progressColor: hex })} />
            <Slider
              label="Thickness"
              value={ov.progressThickness}
              min={2}
              max={14}
              step={1}
              format={(v) => `${v}px`}
              onChange={(v) => patch({ progressThickness: v })}
            />
          </div>
        )}
      </Section>

      {/* Title card */}
      <Section title="Title at the start" hint="Shows a title over the first seconds of the video.">
        <Toggle checked={ov.titleCard} onChange={(v) => patch({ titleCard: v })} label="Show a title card" />
        {ov.titleCard && (
          <div className="space-y-3 pl-6">
            <input
              type="text"
              value={ov.titleText}
              onChange={(e) => patch({ titleText: e.target.value })}
              placeholder="Title (Urdu or English)"
              className={fieldCls}
            />
            <input
              type="text"
              value={ov.titleSubtext}
              onChange={(e) => patch({ titleSubtext: e.target.value })}
              placeholder="Smaller line under it (optional)"
              className={fieldCls}
            />
            <Slider
              label="Shown for"
              value={ov.titleSeconds}
              min={1}
              max={6}
              step={0.5}
              format={(v) => `${v}s`}
              onChange={(v) => patch({ titleSeconds: v })}
            />
            <button
              type="button"
              onClick={() => onSeek(Math.min(1.2, ov.titleSeconds / 2))}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 bg-panel hover:bg-slate-800 text-slate-200"
            >
              Jump to the start to see it
            </button>
          </div>
        )}
      </Section>

      <button
        type="button"
        onClick={() => onUpdateProject({ ...project, style: { ...project.style, overlay: undefined } })}
        className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-panel hover:bg-slate-800 text-slate-300 inline-flex items-center gap-1.5"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        Reset all overlays
      </button>
    </div>
  );
};
