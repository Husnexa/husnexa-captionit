import React, { useEffect, useMemo, useState } from 'react';
import { Check, Play, Scissors, X } from 'lucide-react';
import type { CaptionsProject } from '../types/studio';
import {
  DEFAULT_FILLERS,
  DEFAULT_TIGHTEN_OPTIONS,
  applyCuts,
  cutDuration,
  findCuts,
  type TightenCut,
} from '../utils/tightenClip';

const FILLERS_KEY = 'ucs.tighten.fillers.v1';

function loadFillers(): string[] {
  try {
    const raw = localStorage.getItem(FILLERS_KEY);
    const list = raw ? JSON.parse(raw) : null;
    if (Array.isArray(list) && list.every((x) => typeof x === 'string')) return list;
  } catch {
    /* use the default list */
  }
  return DEFAULT_FILLERS;
}

const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

interface Props {
  project: CaptionsProject;
  onSeek: (t: number) => void;
  /** Replaces the project in one undo step. */
  onApplyProject: (next: CaptionsProject) => void;
}

/** Review list for "Tighten clip": silent gaps and filler words, each can be kept or cut. */
export const TightenClipPanel: React.FC<Props> = ({ project, onSeek, onApplyProject }) => {
  const [minGap, setMinGap] = useState(DEFAULT_TIGHTEN_OPTIONS.minGap);
  const [detectGaps, setDetectGaps] = useState(true);
  const [detectFillers, setDetectFillers] = useState(true);
  const [fillers, setFillers] = useState<string[]>(loadFillers);
  const [fillerText, setFillerText] = useState(() => loadFillers().join(', '));
  const [includeVoice, setIncludeVoice] = useState(false);
  /** Ids the person turned off. */
  const [rejected, setRejected] = useState<Set<string>>(new Set());

  useEffect(() => {
    try {
      localStorage.setItem(FILLERS_KEY, JSON.stringify(fillers));
    } catch {
      /* not saved */
    }
  }, [fillers]);

  const cuts = useMemo(
    () => findCuts(project.captions, { ...DEFAULT_TIGHTEN_OPTIONS, minGap, fillers, detectGaps, detectFillers }),
    [project.captions, minGap, fillers, detectGaps, detectFillers]
  );
  const accepted = cuts.filter((c) => !rejected.has(c.id));
  const saved = cutDuration(accepted);

  const toggle = (c: TightenCut) =>
    setRejected((prev) => {
      const next = new Set(prev);
      if (next.has(c.id)) next.delete(c.id);
      else next.add(c.id);
      return next;
    });

  const apply = () => {
    if (accepted.length === 0) return;
    let n = 0;
    const stamp = Date.now().toString(36);
    onApplyProject(applyCuts(project, accepted, { includeVoice, makeId: () => `tc-${stamp}-${++n}` }));
    setRejected(new Set());
  };

  return (
    <div className="shrink-0 border-b border-slate-800 bg-panel-2 px-3 py-2.5 space-y-2 text-xs text-slate-300">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={detectGaps} onChange={(e) => setDetectGaps(e.target.checked)} />
          Silent gaps longer than
          <input
            type="number"
            min={0.2}
            max={5}
            step={0.1}
            value={minGap}
            onChange={(e) => setMinGap(Math.min(5, Math.max(0.2, Number(e.target.value) || 0.6)))}
            className="w-14 rounded border border-slate-700 bg-panel px-1.5 py-0.5 text-ink"
          />
          s
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={detectFillers} onChange={(e) => setDetectFillers(e.target.checked)} />
          Filler words
        </label>
        <label className="flex items-center gap-1.5" title="Also cut the voice-over. Music is never cut.">
          <input type="checkbox" checked={includeVoice} onChange={(e) => setIncludeVoice(e.target.checked)} />
          Cut voice-over too
        </label>
      </div>

      {detectFillers && (
        <input
          dir="auto"
          value={fillerText}
          onChange={(e) => {
            setFillerText(e.target.value);
            setFillers(e.target.value.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean));
          }}
          placeholder="Filler words, separated by commas"
          className="w-full rounded border border-slate-700 bg-panel px-2 py-1 text-ink"
        />
      )}

      {cuts.length === 0 ? (
        <p className="text-slate-400">Nothing to tighten with these settings.</p>
      ) : (
        <ul className="max-h-44 overflow-y-auto space-y-1">
          {cuts.map((c) => {
            const on = !rejected.has(c.id);
            return (
              <li key={c.id} className={`flex items-center gap-2 rounded border px-2 py-1 ${on ? 'border-amber-500/35 bg-amber-500/10' : 'border-slate-700 opacity-60'}`}>
                <button type="button" onClick={() => onSeek(c.start)} title="Jump to this spot" className="rounded p-0.5 hover:text-ink">
                  <Play className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono tabular-nums">{fmt(c.start)}</span>
                <span className="flex-1 truncate" dir="auto">
                  {c.kind === 'gap' ? `Silence, ${(c.end - c.start).toFixed(1)} s` : `“${c.label}”`}
                </span>
                <button
                  type="button"
                  onClick={() => toggle(c)}
                  title={on ? 'Keep this part' : 'Cut this part'}
                  className="rounded p-0.5 hover:text-ink"
                >
                  {on ? <X className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-slate-400">
          {accepted.length} cut{accepted.length === 1 ? '' : 's'}, saves {saved.toFixed(1)} s
        </span>
        <button
          type="button"
          onClick={apply}
          disabled={accepted.length === 0}
          className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1 font-medium text-on-accent disabled:opacity-40"
        >
          <Scissors className="w-3.5 h-3.5" />
          Cut {accepted.length}
        </button>
      </div>
    </div>
  );
};
