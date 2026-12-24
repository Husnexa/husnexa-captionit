/**
 * Keeps other websites away from the app's local server. A page on the internet can send requests to
 * 127.0.0.1, and a hostile domain can be pointed at it (DNS rebinding), so every request must name
 * this computer in its Host header, and a change must come from the app's own page.
 */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function parseHost(value: string): URL | null {
  try {
    return new URL(value.includes('://') ? value : `http://${value}`);
  } catch {
    return null;
  }
}

export interface GuardedRequest {
  method: string;
  host?: string;
  origin?: string;
}

export interface GuardOptions {
  /** The address the server listens on (HOST). Listening on every address is an explicit choice to share it. */
  listenHost?: string;
  /** Public address of the app when it runs behind a proxy (APP_URL). */
  appUrl?: string;
}

/** Why a request is refused, or null when it is fine. */
export function refusalReason(req: GuardedRequest, opts: GuardOptions = {}): string | null {
  const host = req.host ? parseHost(req.host) : null;
  if (!host) return 'This request has no valid address.';
  const appUrl = opts.appUrl ? parseHost(opts.appUrl) : null;
  const listensEverywhere = opts.listenHost === '0.0.0.0' || opts.listenHost === '::';
  const known =
    listensEverywhere ||
    LOOPBACK_HOSTS.has(host.hostname) ||
    host.hostname === opts.listenHost ||
    host.host === appUrl?.host;
  if (!known) return 'This address is not allowed to use the app.';
  if (READ_ONLY_METHODS.has(req.method.toUpperCase()) || req.origin === undefined) return null;
  const origin = parseHost(req.origin);
  if (origin && (origin.host === host.host || (appUrl && origin.host === appUrl.host))) return null;
  return 'Another website is not allowed to change anything in the app.';
}
