/** Version numbers for desktop builds (used by scripts/bump-version.ts; pure, tested). */

/** Parses "1.2.3" (a leading "v" or a "-beta" tail is ignored); null when it is not a version. */
export function parseVersion(v: string | null | undefined): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec((v ?? '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Negative when a < b, 0 when equal, positive when a > b. Unreadable versions count as 0.0.0. */
export function compareVersions(a: string | null | undefined, b: string | null | undefined): number {
  const pa = parseVersion(a) ?? [0, 0, 0];
  const pb = parseVersion(b) ?? [0, 0, 0];
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

export function bumpPatch(v: string): string {
  const p = parseVersion(v) ?? [0, 0, 0];
  return `${p[0]}.${p[1]}.${p[2] + 1}`;
}

/**
 * The version a new installer should get. It keeps `current` unless that version was already built
 * here, or a copy of the app with that version or newer is installed on this PC (built from another
 * folder or branch); then it is one patch above the newest of them, so an install is always an upgrade.
 */
export function nextBuildVersion(current: string, opts: { builtHere: boolean; installed?: string | null }): string {
  const installedIsSameOrNewer = !!opts.installed && compareVersions(opts.installed, current) >= 0;
  if (!opts.builtHere && !installedIsSameOrNewer) return current;
  const base = installedIsSameOrNewer ? (compareVersions(opts.installed, current) > 0 ? opts.installed! : current) : current;
  return bumpPatch(base);
}
