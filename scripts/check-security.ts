import assert from 'node:assert/strict';
import worker from '../src/index';
import { exchangeCodeForToken } from '../src/services/spotify';
import { isAllowedOrigin, isAllowedRedirectUri, CODE_VERIFIER_PATTERN } from '../src/lib/security';

const env = {
  JWT_SECRET: 'test-secret',
  DATABASE_URL: 'postgres://unused',
  SPOTIFY_CLIENT_ID: 'client',
  SPOTIFY_CLIENT_SECRET: 'secret',
  UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'token',
  APP_URL: 'https://6stats.pages.dev',
  ARCHIVE_BUCKET: {},
};

async function call(url: string, init?: RequestInit): Promise<Response> {
  return worker.fetch(new Request(url, init), env);
}

function assertAllowedRedirects() {
  assert.equal(isAllowedRedirectUri('https://6stats.pages.dev/'), true);
  assert.equal(isAllowedRedirectUri('https://6stats.pages.dev/auth/callback'), true);
  assert.equal(isAllowedRedirectUri('http://localhost:5173/'), true);
  assert.equal(isAllowedRedirectUri('http://127.0.0.1:5173/'), true);
  assert.equal(isAllowedRedirectUri('https://evil.example/'), false);
  assert.equal(isAllowedRedirectUri('https://6stats.pages.dev.evil.example/'), false);
  assert.equal(isAllowedRedirectUri('https://evil.example/https://6stats.pages.dev/'), false);
  assert.equal(isAllowedRedirectUri('https://user:pass@6stats.pages.dev/'), false);
  assert.equal(isAllowedRedirectUri('http://6stats.pages.dev/'), false);
  assert.equal(isAllowedRedirectUri('https://6stats.pages.dev/?next=https://evil.example'), false);
  assert.equal(isAllowedRedirectUri('javascript:alert(1)'), false);
  assert.equal(isAllowedOrigin('https://6stats.pages.dev'), true);
  assert.equal(isAllowedOrigin('http://localhost:5173'), true);
  assert.equal(isAllowedOrigin('https://preview.6stats.pages.dev'), false);
  assert.equal(isAllowedOrigin('null'), false);
}

async function assertCors() {
  const allowed = await call('https://6stats.heozinho.workers.dev/stats/today', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://6stats.pages.dev',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://6stats.pages.dev');
  assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');
  const methods = allowed.headers.get('access-control-allow-methods') ?? '';
  assert.equal(methods.includes('GET'), true);
  assert.equal(methods.includes('POST'), true);
  assert.equal(methods.includes('DELETE'), true);
  assert.equal(methods.includes('PUT'), false);
  assert.equal(methods.includes('PATCH'), false);
  const headers = (allowed.headers.get('access-control-allow-headers') ?? '').toLowerCase();
  assert.equal(headers.includes('content-type'), true);
  assert.equal(headers.includes('authorization'), true);
  assert.equal(headers.includes('x-api-key'), false);

  const local = await call('http://127.0.0.1:8788/auth/me', {
    headers: { Origin: 'http://localhost:5173' },
  });
  assert.equal(local.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.equal(local.status, 401);

  const evil = await call('https://6stats.heozinho.workers.dev/stats/today', {
    headers: { Origin: 'https://evil.example' },
  });
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
  assert.equal(evil.status, 401);
}

async function assertSessionCookie() {
  const httpsLogout = await call('https://6stats.heozinho.workers.dev/auth/logout', {
    method: 'POST',
    headers: { Origin: 'https://6stats.pages.dev' },
  });
  assert.equal(httpsLogout.status, 200);
  const secureCookie = httpsLogout.headers.get('set-cookie') ?? '';
  assert.match(secureCookie, /6stats_session=/);
  assert.match(secureCookie, /HttpOnly/i);
  assert.match(secureCookie, /Secure/);
  assert.match(secureCookie, /SameSite=None/);
  assert.match(secureCookie, /Partitioned/);
  assert.match(secureCookie, /Max-Age=0/);

  const httpLogout = await call('http://localhost:8788/auth/logout', {
    method: 'POST',
    headers: { Origin: 'http://localhost:5173' },
  });
  const devCookie = httpLogout.headers.get('set-cookie') ?? '';
  assert.match(devCookie, /SameSite=Lax/);
  assert.equal(/Secure/.test(devCookie), false);
  assert.equal(/Partitioned/.test(devCookie), false);

  const csrf = await call('https://6stats.heozinho.workers.dev/auth/logout', {
    method: 'POST',
    headers: { Origin: 'https://evil.example' },
  });
  assert.equal(csrf.status, 403);
  assert.equal(csrf.headers.get('set-cookie'), null);

  const deleteMe = await call('https://6stats.heozinho.workers.dev/auth/me', { method: 'DELETE' });
  assert.equal(deleteMe.status, 401);

  const splice = await call('https://6stats.heozinho.workers.dev/playlists/splice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trackIds: ['abc'] }),
  });
  assert.equal(splice.status, 401);

  const stats = await call('https://6stats.heozinho.workers.dev/stats/dashboard', {
    method: 'POST',
    headers: {
      Origin: 'https://evil.example',
      Cookie: '6stats_session=not-a-jwt',
    },
  });
  assert.equal(stats.status, 403);
}

async function assertRedirectAndPkce() {
  const originalFetch = globalThis.fetch;
  let spotifyCalled = false;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('https://accounts.spotify.com') || url.startsWith('https://api.spotify.com')) {
      spotifyCalled = true;
      throw new Error(`Spotify was called for a rejected request: ${url}`);
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  try {
    const rejected = await call('https://6stats.heozinho.workers.dev/auth/spotify/connect', {
      method: 'POST',
      headers: {
        Origin: 'https://6stats.pages.dev',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        code: 'auth-code',
        redirect_uri: 'https://evil.example/callback',
        code_verifier: 'a'.repeat(64),
      }),
    });
    assert.equal(rejected.status, 400);
    assert.equal(spotifyCalled, false);

    const badVerifier = await call('https://6stats.heozinho.workers.dev/auth/spotify/connect', {
      method: 'POST',
      headers: {
        Origin: 'https://6stats.pages.dev',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        code: 'auth-code',
        redirect_uri: 'https://6stats.pages.dev/',
        code_verifier: 'too-short',
      }),
    });
    assert.equal(badVerifier.status, 400);
    assert.equal(spotifyCalled, false);
    assert.equal(CODE_VERIFIER_PATTERN.test('a'.repeat(64)), true);

    let tokenBody = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://accounts.spotify.com/api/token') {
        tokenBody = String(init?.body ?? '');
        return new Response(JSON.stringify({
          access_token: 'at',
          token_type: 'Bearer',
          expires_in: 3600,
          refresh_token: 'rt',
          scope: 'user-read-recently-played',
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const verifier = 'b'.repeat(64);
    await exchangeCodeForToken('auth-code', 'https://6stats.pages.dev/', verifier, 'client', 'secret');
    const params = new URLSearchParams(tokenBody);
    assert.equal(params.get('grant_type'), 'authorization_code');
    assert.equal(params.get('code'), 'auth-code');
    assert.equal(params.get('redirect_uri'), 'https://6stats.pages.dev/');
    assert.equal(params.get('code_verifier'), verifier);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function main() {
  assertAllowedRedirects();
  await assertCors();
  await assertSessionCookie();
  await assertRedirectAndPkce();
  console.log('security checks passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
