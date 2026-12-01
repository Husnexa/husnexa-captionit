import type { SpeechMixInput } from '../utils/clipTimeline';

export const SPEECH_SAMPLE_RATE = 16_000;

export function speechInputFilter(input: SpeechMixInput, index: number): string {
  const delay = Math.max(0, Math.round(input.start * SPEECH_SAMPLE_RATE));
  const filters = [
    `aresample=${SPEECH_SAMPLE_RATE}:async=1:first_pts=0`,
    'aformat=channel_layouts=mono',
    `volume=${input.volume}`,
  ];
  if (input.fades.length > 0) {
    const levels = input.fades.map(({ start, end, direction }) => {
      const elapsed = direction === 'in'
        ? `t-(${start - input.start})`
        : `(${end - input.start})-t`;
      return `clip((${elapsed})/${end - start},0,1)`;
    });
    const gain = input.fadeCurve === 'equal-power'
      ? levels.map((level) => `sin(${level}*PI/2)`).join('*')
      : levels.reduce((a, b) => `min(${a},${b})`);
    filters.push(`aeval=exprs='val(0)*(${gain})'`);
  }
  filters.push(`adelay=${delay}S:all=1`);
  return `[${index}:a]${filters.join(',')}[a${index}]`;
}

// At 48 kHz afftdn delays the signal by 1,200 samples. Pad to flush the
// original tail, then remove the delay and start the audio timestamps at zero.
const DENOISE_DELAY_SAMPLES = 1_200;
export const CLEAN_VOICE_FILTER = [
  'aresample=48000',
  `apad=pad_len=${DENOISE_DELAY_SAMPLES}`,
  'afftdn=nf=-25',
  `atrim=start_sample=${DENOISE_DELAY_SAMPLES}`,
  'asetpts=PTS-STARTPTS',
  'loudnorm=I=-16:TP=-1.5:LRA=11',
  'aresample=48000',
].join(',');
