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

/**
 * Sets the security headers on every response. HSTS covers this host only by
 * default: on the main domain (anyadvice.org) `includeSubDomains` would force
 * HTTPS on every *.anyadvice.org address too, so it is opt-in (HSTS_INCLUDE_SUBDOMAINS=1).
 */
export function securityHeaders(options: { csp: string; production: boolean; hstsSubdomains?: boolean }) {
  return (_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Content-Security-Policy', options.csp);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    response.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), display-capture=(), interest-cohort=()');
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    response.setHeader('X-DNS-Prefetch-Control', 'off');
    if (options.production) response.setHeader('Strict-Transport-Security', `max-age=31536000${options.hstsSubdomains ? '; includeSubDomains' : ''}`);
    next();
  };
}

/**
 * Sends www.<host> to the bare domain from PUBLIC_URL (e.g. www.anyadvice.org →
 * anyadvice.org), keeping the path and query. 301 for reads, 308 for writes so
 * the method and body survive. Other hosts (localhost, the onrender.com
 * address used by health checks) are left alone.
 */
export function canonicalHost(publicUrl: string | undefined) {
  let canonical: URL | null = null;
  try { canonical = publicUrl ? new URL(publicUrl) : null; } catch { canonical = null; }
  return (request: Request, response: Response, next: NextFunction) => {
    const host = request.get('host')?.toLowerCase();
    if (canonical && host === `www.${canonical.host}`) {
      response.redirect(request.method === 'GET' || request.method === 'HEAD' ? 301 : 308, `${canonical.origin}${request.originalUrl}`);
      return;
    }
    next();
  };
}

/**
 * Pages of the earlier anyadvice.org site and where they are now, so old links,
 * bookmarks and search results still land somewhere useful. Trailing slashes
 * (the old site used /privacy/) are matched too.
 */
export const LEGACY_REDIRECTS: Record<string, string> = {
  '/privacy': '/safeguarding#privacy',
  '/terms': '/safeguarding',
  '/careers': '/contact?subject=Careers',
  '/index.html': '/',
};

export function legacyRedirects(request: Request, response: Response, next: NextFunction): void {
  if (request.method !== 'GET' && request.method !== 'HEAD') { next(); return; }
  const path = request.path.length > 1 ? request.path.replace(/\/+$/, '') : request.path;
  const target = LEGACY_REDIRECTS[path.toLowerCase()];
  if (target) { response.redirect(301, target); return; }
  next();
}

/** First path segments the app already uses, so the console can't be hidden behind one of them. */
const RESERVED = new Set(['api', 'talk', 'mood', 'waitlist', 'contact', 'rate', 'safeguarding', 'join-as-a-professional', 'apply', 'assets', 'privacy', 'terms', 'careers', 'waitlist']);

/**
 * The Care Console's address. ADMIN_PATH should be a long, unguessable single
 * segment such as /console-k3v9t2xq7m; then /admin is just an unknown page.
 * Unset or invalid (with a warning) means /admin. Letters, digits, - and _ only.
 */
export function parseAdminPath(raw: string | undefined, warn: (message: string) => void = console.warn): string {
  const value = raw?.trim().replace(/\/+$/, '');
  if (!value) return '/admin';
  const path = value.startsWith('/') ? value : `/${value}`;
  if (!/^\/[a-z0-9][a-z0-9_-]{2,63}$/i.test(path) || RESERVED.has(path.slice(1).toLowerCase())) {
    warn('ADMIN_PATH must be one path segment of letters, digits, - or _ (3 to 64 characters) that the app does not already use. Using /admin.');
    return '/admin';
  }
  if (path.length < 13) warn('ADMIN_PATH is short enough to guess; use 12 or more random characters.');
  return path;
}

/** Whether a request path is the console or one of its sections (/console-x, /console-x/waitlist). */
export const isConsolePath = (path: string, adminPath: string) => path === adminPath || path.startsWith(`${adminPath}/`);

/**
 * The console page: index.html plus a marker telling the app to open the Care
 * Console here, and noindex. Only console addresses get this, so the secret
 * path never appears in the public JavaScript or on any other page.
 */
export const consoleHtml = (indexHtml: string, adminPath: string) => indexHtml.replace(
  '</head>',
  `    <meta name="aaa-console" content="${adminPath}" />\n    <meta name="robots" content="noindex, nofollow" />\n  </head>`,
);

/** Keeps private pages out of search results: the Care Console, the rating page and the API. */
export function noIndexPrivate(request: Request, response: Response, next: NextFunction): void {
  if (/^\/(admin|rate|reminders|api)(\/|$)/.test(request.path)) response.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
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
