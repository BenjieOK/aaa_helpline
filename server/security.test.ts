/** Tests: the Content-Security-Policy and the same-origin check for writes. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { NextFunction, Request, Response } from 'express';
import { contentSecurityPolicy, requireJsonBody, sameOriginWrites } from './security.js';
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
