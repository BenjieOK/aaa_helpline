/** Tests: the Content-Security-Policy and the same-origin check for writes. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { NextFunction, Request, Response } from 'express';
import { canonicalHost, consoleHtml, contentSecurityPolicy, isConsolePath, legacyRedirects, noIndexPrivate, parseAdminPath, requireJsonBody, sameOriginWrites, securityHeaders } from './security.js';
import { cleanWebsite } from './professionals.js';
import { shortenIp } from './audit.js';

test('the CSP allows only this site, Gemini Live and Supabase, and forbids framing', () => {
  const csp = contentSecurityPolicy({ scriptHashes: ["'sha256-abc'"], supabaseUrl: 'https://abcd.supabase.co', production: true });
  assert.match(csp, /script-src 'self' 'sha256-abc' https:\/\/cdn\.jsdelivr\.net 'wasm-unsafe-eval'/);
  assert.doesNotMatch(csp, /'unsafe-eval'|script-src[^;]*'unsafe-inline'/);
  assert.match(csp, /connect-src [^;]*https:\/\/abcd\.supabase\.co wss:\/\/abcd\.supabase\.co/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /upgrade-insecure-requests/);
  assert.doesNotMatch(contentSecurityPolicy({ scriptHashes: [], supabaseUrl: 'https://evil.example', production: false }), /evil/);
});

function run(method: string, path: string, headers: Record<string, string>) {
  let status = 0;
  let passed = false;
  const request = { method, path, get: (name: string) => headers[name.toLowerCase()] } as unknown as Request;
  const response = { status: (code: number) => { status = code; return { json: () => undefined }; } } as unknown as Response;
  sameOriginWrites({ exempt: ['/api/reminders/run'] })(request, response, (() => { passed = true; }) as NextFunction);
  return passed ? 'ok' : status;
}

test('cross-site writes to the API are refused', () => {
  assert.equal(run('POST', '/api/waitlist', { host: 'app.example', origin: 'https://app.example', 'sec-fetch-site': 'same-origin' }), 'ok');
  assert.equal(run('POST', '/api/admin/logout', { host: 'app.example', origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }), 403);
  assert.equal(run('DELETE', '/api/admin/waitlist', { host: 'app.example', origin: 'https://evil.example' }), 403);
  assert.equal(run('GET', '/api/waitlist', { host: 'app.example', origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }), 'ok', 'reads are fine');
  assert.equal(run('POST', '/api/reminders/run', { host: 'app.example', 'sec-fetch-site': 'cross-site' }), 'ok', 'the scheduler uses its own secret');
  assert.equal(run('POST', '/api/waitlist', { host: 'app.example' }), 'ok', 'non-browser clients have no Origin');
  assert.equal(run('POST', '/api/waitlist', { host: 'localhost:8787', origin: 'http://localhost:5175', 'sec-fetch-site': 'same-origin' }), 'ok', 'the Vite dev proxy rewrites Host; the browser says same-origin');
  assert.equal(run('POST', '/api/waitlist', { host: 'localhost:8787', 'x-forwarded-host': 'localhost:5175', origin: 'http://localhost:5175' }), 'ok', 'older browsers: the forwarded host counts');
  assert.equal(run('POST', '/api/waitlist', { host: 'app.example', origin: 'https://sub.app.example', 'sec-fetch-site': 'same-site' }), 403, 'a sibling subdomain is not this site');
  assert.equal(run('POST', '/api/waitlist', { host: 'app.example', origin: 'https://evil.example' }), 403, 'no Sec-Fetch-Site: Origin must match');
});

test('console writes must be JSON, but a bare POST such as sign out is allowed', () => {
  const check = (method: string, type: string | false, length = '12') => {
    let status = 0;
    let passed = false;
    const request = { method, headers: { 'content-length': length }, is: () => type } as unknown as Request;
    const response = { status(code: number) { status = code; return this; }, json() { return this; } } as unknown as Response;
    requireJsonBody(request, response, (() => { passed = true; }) as NextFunction);
    return passed ? 'ok' : status;
  };
  assert.equal(check('POST', 'application/json'), 'ok');
  assert.equal(check('POST', false), 415, 'a form post (the classic CSRF shape) is refused');
  assert.equal(check('PATCH', false), 415);
  assert.equal(check('POST', false, '0'), 'ok', 'no body at all, as fetch sends for a bare POST');
  assert.equal(check('GET', false), 'ok');
});

test('profile links must be https; audit IPs are shortened', () => {
  assert.equal(cleanWebsite('example.com/me'), 'https://example.com/me');
  assert.equal(cleanWebsite('javascript:alert(1)'), null);
  assert.equal(cleanWebsite('http://example.com'), null);
  assert.equal(cleanWebsite('https://user:pw@example.com'), null);
  assert.equal(cleanWebsite(''), undefined);
  assert.equal(shortenIp('41.66.12.7'), '41.66.12.x');
  assert.equal(shortenIp('::ffff:10.0.0.9'), '10.0.0.x');
  assert.equal(shortenIp('2001:db8:1:2::5'), '2001:db8:1:x');
  assert.equal(shortenIp('not-an-ip'), undefined);
});

test('the Care Console can live at a secret path; /admin then shows nothing', () => {
  const warnings: string[] = [];
  const warn = (m: string) => { warnings.push(m); };
  assert.equal(parseAdminPath(undefined, warn), '/admin');
  assert.equal(parseAdminPath('/console-k3v9t2xq7m', warn), '/console-k3v9t2xq7m');
  assert.equal(parseAdminPath('console-k3v9t2xq7m/', warn), '/console-k3v9t2xq7m', 'leading slash added, trailing removed');
  assert.equal(warnings.length, 0);
  for (const bad of ['/api', '/talk', '/a/b', '/x"><script>', '/ab']) assert.equal(parseAdminPath(bad, warn), '/admin', bad);
  parseAdminPath('/console1', warn);
  assert.match(warnings.at(-1)!, /short/);

  assert.ok(isConsolePath('/console-k3v9t2xq7m', '/console-k3v9t2xq7m'));
  assert.ok(isConsolePath('/console-k3v9t2xq7m/waitlist', '/console-k3v9t2xq7m'));
  assert.ok(!isConsolePath('/admin', '/console-k3v9t2xq7m'));
  assert.ok(!isConsolePath('/console-k3v9t2xq7mx', '/console-k3v9t2xq7m'), 'a longer path is not the console');

  const html = consoleHtml('<html><head><title>x</title></head><body></body></html>', '/console-k3v9t2xq7m');
  assert.match(html, /<meta name="aaa-console" content="\/console-k3v9t2xq7m" \/>/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow" \/>\s*<\/head>/);
});

/** Runs a middleware and reports a redirect, headers set, or "next". */
function middleware(fn: (req: Request, res: Response, next: NextFunction) => void, req: { method?: string; path: string; host?: string; originalUrl?: string }) {
  const headers: Record<string, string> = {};
  let redirect: [number, string] | null = null;
  let passed = false;
  const request = { method: req.method ?? 'GET', path: req.path, originalUrl: req.originalUrl ?? req.path, get: (name: string) => (name.toLowerCase() === 'host' ? req.host : undefined) } as unknown as Request;
  const response = { redirect: (status: number, url: string) => { redirect = [status, url]; }, setHeader: (name: string, value: string) => { headers[name] = value; } } as unknown as Response;
  fn(request, response, (() => { passed = true; }) as NextFunction);
  return { redirect: redirect as [number, string] | null, headers, passed };
}

test('pages of the earlier anyadvice.org site redirect to their new homes', () => {
  assert.deepEqual(middleware(legacyRedirects, { path: '/privacy/' }).redirect, [301, '/safeguarding#privacy']);
  assert.deepEqual(middleware(legacyRedirects, { path: '/terms' }).redirect, [301, '/safeguarding']);
  assert.deepEqual(middleware(legacyRedirects, { path: '/careers/' }).redirect, [301, '/contact?subject=Careers']);
  assert.ok(middleware(legacyRedirects, { path: '/contact/' }).passed, '/contact is a page of its own');
  assert.ok(middleware(legacyRedirects, { path: '/privacy', method: 'POST' }).passed, 'only page loads are redirected');
});

test('www goes to the bare domain; other hosts are left alone', () => {
  const mw = canonicalHost('https://anyadvice.org');
  assert.deepEqual(middleware(mw, { path: '/talk', originalUrl: '/talk?x=1', host: 'www.anyadvice.org' }).redirect, [301, 'https://anyadvice.org/talk?x=1']);
  assert.deepEqual(middleware(mw, { method: 'POST', path: '/api/waitlist', host: 'www.anyadvice.org' }).redirect, [308, 'https://anyadvice.org/api/waitlist']);
  assert.ok(middleware(mw, { path: '/', host: 'anyadvice.org' }).passed);
  assert.ok(middleware(mw, { path: '/api/health', host: 'aaa-helpline.onrender.com' }).passed, 'health checks on the Render address still work');
  assert.ok(middleware(canonicalHost(undefined), { path: '/', host: 'www.anyadvice.org' }).passed);
});

test('private pages are kept out of search results; HSTS covers subdomains only when asked', () => {
  assert.equal(middleware(noIndexPrivate, { path: '/admin/waitlist' }).headers['X-Robots-Tag'], 'noindex, nofollow');
  assert.equal(middleware(noIndexPrivate, { path: '/api/health' }).headers['X-Robots-Tag'], 'noindex, nofollow');
  assert.equal(middleware(noIndexPrivate, { path: '/waitlist' }).headers['X-Robots-Tag'], undefined);
  const hsts = (sub: boolean) => middleware(securityHeaders({ csp: 'x', production: true, hstsSubdomains: sub }), { path: '/' }).headers['Strict-Transport-Security'];
  assert.equal(hsts(false), 'max-age=31536000');
  assert.equal(hsts(true), 'max-age=31536000; includeSubDomains');
});
