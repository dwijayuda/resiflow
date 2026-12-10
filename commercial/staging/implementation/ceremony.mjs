import { createHash, randomBytes, timingSafeEqual, X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { googleProvider } from '../../src/provider.ts';
import { exactOrigin, need, text } from '../operations/core.mjs';

const entry = '/_r7c/owner';
const start = `${entry}/start`;
const done = `${entry}/done`;
const capture = `${entry}/owner-capture.html`;
const script = `${entry}/owner-capture.js`;
const callback = '/auth/callback';
const cookieName = '__Host-rf-owner-ceremony';
const ttl = 5 * 60 * 1000;
const googleIssuer = 'https://accounts.google.com';
const googleAuthorization = 'https://accounts.google.com/o/oauth2/v2/auth';
const verifiedSubjects = new WeakMap();
const captureFiles = new Map([
  [capture, ['owner-capture.html', 'text/html; charset=utf-8']],
  [script, ['owner-capture.js', 'text/javascript; charset=utf-8']],
]);
const servedPaths = new Set([entry, start, done, callback, ...captureFiles.keys()]);
const ticketForm = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Private ResiFlow owner ceremony</title><h1>Private owner ceremony</h1><form action="/_r7c/owner/start" method="post"><label>One-time owner ticket <input name="ticket" type="password" required autocomplete="off" maxlength="43"></label><button>Continue</button></form></html>';

function token() {
  return randomBytes(32).toString('base64url');
}

function matches(received, expected) {
  return typeof received === 'string' && /^[A-Za-z0-9_-]{43}$/.test(received) &&
    timingSafeEqual(Buffer.from(received), Buffer.from(expected));
}

function response(status, body, extra = {}, form = false) {
  return new Response(body, { status, headers: {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': `default-src 'none'; script-src 'self'; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action ${form ? "'self'" : "'none'"}`,
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    ...extra,
  } });
}

function hasBrowserCookie(request, expected) {
  const values = (request.headers.get('cookie') ?? '').split(';').map(v => v.trim())
    .filter(v => v.startsWith(`${cookieName}=`));
  return values.length === 1 && matches(values[0].slice(cookieName.length + 1), expected);
}

export function isCurrentVerifiedSubject(identity, now) {
  const verifiedAt = verifiedSubjects.get(identity);
  return Number.isSafeInteger(verifiedAt) && now >= verifiedAt && now - verifiedAt < ttl;
}

// The provider is trusted process configuration. The public entrypoint below
// constructs it using the accepted, fixed Google endpoints and signed verifier.
export function createPrivateCeremony({ origin, mode, provider, clock = Date.now }) {
  exactOrigin(origin);
  need(mode === 'discovery' || mode === 'registration', 'owner_ceremony_mode');
  if (mode === 'discovery') {
    need(provider?.authorization === googleAuthorization && text(provider.clientId, 1, 255) &&
      typeof provider.exchange === 'function', 'owner_provider_invalid');
  }
  const launchTicket = token();
  const browserToken = token();
  const state = token();
  const nonce = token();
  const verifier = token();
  const started = clock();
  need(Number.isSafeInteger(started), 'owner_ceremony_clock');
  const expires = started + ttl;
  let opened = false;
  let callbackUsed = false;
  let closed = false;
  let verified;

  function live(now = clock()) {
    return !closed && Number.isSafeInteger(now) && now >= started && now < expires;
  }

  async function handle(request) {
    const url = new URL(request.url);
    if (url.origin !== origin || !live() || request.url.length > 8192) return response(404, 'Unavailable.');
    if (request.method === 'GET' && url.pathname === entry && !url.search && !opened) {
      return response(200, ticketForm, { 'content-type': 'text/html; charset=utf-8' }, true);
    }
    if (request.method === 'POST' && url.pathname === start && !url.search && !opened) {
      if (request.headers.get('origin') !== origin ||
          request.headers.get('content-type') !== 'application/x-www-form-urlencoded') return response(403, 'Denied.');
      const raw = await request.text();
      const values = new URLSearchParams(raw);
      if (!live() || opened || raw.length > 128 || values.size !== 1 ||
          !matches(values.get('ticket'), launchTicket)) return response(403, 'Denied.');
      opened = true;
      let location = capture;
      if (mode === 'discovery') {
        const authorization = new URL(googleAuthorization);
        authorization.search = new URLSearchParams({
          client_id: provider.clientId, redirect_uri: origin + callback, response_type: 'code',
          scope: 'openid email', state, nonce, code_challenge_method: 'S256',
          code_challenge: createHash('sha256').update(verifier).digest('base64url'),
          access_type: 'online', prompt: 'select_account',
        }).toString();
        location = authorization.href;
      }
      const maxAge = Math.floor((expires - clock()) / 1000);
      return response(303, null, {
        location,
        'set-cookie': `${cookieName}=${browserToken}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`,
      });
    }
    if (!opened || request.method !== 'GET' || !hasBrowserCookie(request, browserToken)) {
      return response(404, 'Unavailable.');
    }
    if (mode === 'registration' && !url.search && captureFiles.has(url.pathname)) {
      const [file, type] = captureFiles.get(url.pathname);
      return response(200, await readFile(new URL(`../operations/${file}`, import.meta.url)), { 'content-type': type });
    }
    if (mode === 'discovery' && url.pathname === done && !url.search) {
      return response(200, 'Return to the private owner operator and close this page.');
    }
    if (mode !== 'discovery' || url.pathname !== callback) return response(404, 'Unavailable.');
    if (!callbackUsed && url.searchParams.getAll('state').length === 1 && matches(url.searchParams.get('state'), state)) {
      callbackUsed = true;
      const codes = url.searchParams.getAll('code');
      if (!url.searchParams.has('error') && codes.length === 1 && text(codes[0], 1, 4096)) {
        try {
          const identity = await provider.exchange(codes[0], verifier, origin + callback, nonce, Math.floor(clock() / 1000));
          if (live() && identity?.issuer === googleIssuer && text(identity.subject, 1, 255)) {
            verified = Object.freeze({ issuer: googleIssuer, subject: identity.subject, origin });
            verifiedSubjects.set(verified, clock());
          }
        } catch {
          // Never reflect or log a provider response, code, token or subject.
        }
      }
    }
    return response(303, null, { location: done });
  }

  return {
    launchTicket,
    handle,
    takeVerifiedSubject() {
      const result = live() ? verified : undefined;
      verified = undefined;
      return result;
    },
    close() {
      closed = true;
      verified = undefined;
    },
  };
}

// This is a temporary owner-workstation HTTPS service, never a Worker route.
// The owner separately reviews certificate trust and exact-host resolution.
export async function listenPrivateOwnerCeremony({ origin, mode, cert, key, clientId, clientSecret }) {
  const host = exactOrigin(origin).hostname;
  const identity = new X509Certificate(cert);
  const now = Date.now();
  need(identity.checkHost(host, { subject: 'never', wildcards: false }) === host &&
    Date.parse(identity.validFrom) <= now && now < Date.parse(identity.validTo), 'owner_certificate_host');
  const provider = mode === 'discovery' ? googleProvider({
    APP_ORIGIN: origin, GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret,
  }) : undefined;
  const ceremony = createPrivateCeremony({ origin, mode, provider });
  const server = createServer({ cert, key, minVersion: 'TLSv1.2' }, async (req, res) => {
    try {
      const goodHost = req.headers.host === host || req.headers.host === `${host}:443`;
      if (!goodHost || !req.url || req.url.length > 8192 || !servedPaths.has(req.url.split('?')[0])) {
        res.writeHead(404, { 'cache-control': 'no-store' }).end();
        return;
      }
      const method = req.method;
      if (method !== 'GET' && method !== 'POST') {
        res.writeHead(405, { 'cache-control': 'no-store', allow: 'GET, POST' }).end();
        return;
      }
      const chunks = [];
      let size = 0;
      if (method === 'POST') {
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 128) {
            res.writeHead(413, { 'cache-control': 'no-store' }).end();
            return;
          }
          chunks.push(chunk);
        }
      }
      const request = new Request(origin + req.url, {
        method, headers: req.headers, body: method === 'POST' ? Buffer.concat(chunks) : undefined,
      });
      const result = await ceremony.handle(request);
      res.writeHead(result.status, Object.fromEntries(result.headers));
      res.end(Buffer.from(await result.arrayBuffer()));
    } catch {
      if (!res.headersSent) res.writeHead(400, { 'cache-control': 'no-store' });
      res.end();
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 5000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(443, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  const timer = setTimeout(close, ttl);
  function close() {
    clearTimeout(timer);
    ceremony.close();
    server.close();
    server.closeAllConnections();
  }
  return { url: origin + entry, launchTicket: ceremony.launchTicket, takeVerifiedSubject: ceremony.takeVerifiedSubject, close };
}
