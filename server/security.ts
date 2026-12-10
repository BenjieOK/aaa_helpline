/**
 * HTTP security for every response, and a same-origin check for every request
 * that changes something.
 *
 * - Content-Security-Policy: scripts only from this site (plus the one inline
 *   theme script, by its hash, and MediaPipe's loader for face expressions);
 *   connections only to this site, Gemini Live, Supabase and the face model.
 *   No framing, no plugins, no <base> tricks.
 * - HSTS, nosniff, a strict referrer policy, camera and microphone for this
 *   site only, and cross-origin isolation of windows.
 * - Cross-site POST/PUT/PATCH/DELETE to /api are refused (CSRF defence on top
 *   of the SameSite=Strict admin cookie).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { NextFunction, Request, Response } from 'express';

/** sha256 hashes of the inline <script> blocks in the built index.html, for the CSP. */
export function inlineScriptHashes(indexHtmlPath: string): string[] {
  let html = '';
  try {
    html = readFileSync(indexHtmlPath, 'utf8');
  } catch {
    return [];
  }
  return [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => `'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`);
}

/** Where the browser may connect: this site, Gemini Live, Supabase (when set up) and MediaPipe's files. */
function connectSources(supabaseUrl: string | undefined): string[] {
  const sources = [
    "'self'",
    'https://generativelanguage.googleapis.com',
    'wss://generativelanguage.googleapis.com',
    'https://cdn.jsdelivr.net',
    'https://storage.googleapis.com',
  ];
  const url = supabaseUrl?.trim().replace(/\/$/, '');
  if (url && /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(url)) sources.push(url, url.replace(/^https:/, 'wss:'));
  return sources;
}

export function contentSecurityPolicy(options: { scriptHashes: string[]; supabaseUrl?: string; production: boolean }): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    // 'wasm-unsafe-eval' lets MediaPipe compile its WebAssembly; it does not allow eval() of JavaScript.
    'script-src': ["'self'", ...options.scriptHashes, 'https://cdn.jsdelivr.net', "'wasm-unsafe-eval'"],
    // Inline style attributes are used for small dynamic values (chart bars, the countdown).
    'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
    'img-src': ["'self'", 'data:', 'blob:'],
    'media-src': ["'self'", 'blob:', 'mediastream:'],
    'connect-src': connectSources(options.supabaseUrl),
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
    'frame-src': ["'none'"],
  };
  const policy = Object.entries(directives).map(([name, values]) => `${name} ${values.join(' ')}`);
  if (options.production) policy.push('upgrade-insecure-requests');
  return policy.join('; ');
}

/** Sets the security headers on every response. */
export function securityHeaders(options: { csp: string; production: boolean }) {
  return (_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Content-Security-Policy', options.csp);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    response.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), display-capture=(), interest-cohort=()');
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    response.setHeader('X-DNS-Prefetch-Control', 'off');
    if (options.production) response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  };
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Refuses API requests that change something when they come from another
 * website. Browsers send Sec-Fetch-Site and Origin; tools like curl send
 * neither, so a missing header is allowed (they can't carry the admin cookie
 * from a victim's browser anyway). `exempt` paths use their own secret.
 *
 * Sec-Fetch-Site is set by the browser itself (a page can't change it), so it
 * decides when present. Origin is only compared with the host for browsers
 * that don't send it, and then also with the host a proxy forwarded: the Vite
 * dev proxy, for example, rewrites Host to the API's own port.
 */
export function sameOriginWrites(options: { exempt: string[]; allowedOrigins?: string[] }) {
  return (request: Request, response: Response, next: NextFunction) => {
    if (!UNSAFE.has(request.method) || !request.path.startsWith('/api/') || options.exempt.includes(request.path)) return next();
    const origin = request.get('origin')?.replace(/\/$/, '');
    const allowed = origin !== undefined && (options.allowedOrigins ?? []).includes(origin);
    const site = request.get('sec-fetch-site');
    let ok: boolean;
    if (site === 'same-origin' || site === 'none') ok = true;
    else if (site === 'cross-site' || site === 'same-site') ok = allowed;
    else if (!origin) ok = true;
    else {
      let originHost = '';
      try { originHost = new URL(origin).host; } catch { /* a malformed Origin is refused */ }
      const hosts = [request.get('host'), ...(request.get('x-forwarded-host') ?? '').split(',').map((h) => h.trim())].filter(Boolean);
      ok = allowed || (originHost !== '' && hosts.includes(originHost));
    }
    if (!ok) {
      response.status(403).json({ error: 'This request was blocked because it came from another website.' });
      return;
    }
    next();
  };
}

/** Admin writes must be JSON, which also means a cross-site form can't send them. */
export function requireJsonBody(request: Request, response: Response, next: NextFunction): void {
  // A bare POST with no body (such as sign out) is fine; any body must be JSON, which a plain HTML form can't send.
  const empty = request.headers['transfer-encoding'] === undefined && Number(request.headers['content-length'] ?? 0) === 0;
  if ((request.method === 'POST' || request.method === 'PUT' || request.method === 'PATCH') && !empty && !request.is('application/json')) {
    response.status(415).json({ error: 'Please send JSON.' });
    return;
  }
  next();
}
