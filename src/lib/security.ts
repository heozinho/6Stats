import type { Context } from 'hono';
import { setCookie } from 'hono/cookie';

/** Browser origins allowed to call the API with credentials. */
export const ALLOWED_ORIGINS = [
  'https://6stats.pages.dev',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
] as const;

export const SESSION_COOKIE = '6stats_session';
/** Session lifetime. The JWT `exp` and the cookie Max-Age use the same value. */
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

/** Spotify PKCE code_verifier: 43–128 chars from the unreserved set. */
export const CODE_VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;

export function isAllowedOrigin(origin: string | undefined | null): boolean {
  if (!origin) return false;
  return (ALLOWED_ORIGINS as readonly string[]).includes(origin);
}

/**
 * Accept only redirect URIs on the Pages app or the local Vite dev server.
 * The client still sends the URI (Spotify requires an exact match), but an
 * arbitrary URI is rejected instead of being forwarded to Spotify.
 */
export function isAllowedRedirectUri(uri: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }

  if (url.username || url.password) return false;
  if (url.hash || url.search) return false;
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  return isAllowedOrigin(url.origin);
}

export function isSecureRequest(requestUrl: string): boolean {
  return new URL(requestUrl).protocol === 'https:';
}

/**
 * pages.dev and workers.dev are different sites, so a session cookie is only
 * sent on credentialed fetches when it is SameSite=None, Secure, and
 * Partitioned (CHIPS). Local http dev uses SameSite=Lax, which browsers treat
 * as same-site across localhost ports.
 */
export function setSessionCookie(c: Context, token: string, maxAge = SESSION_MAX_AGE): void {
  if (isSecureRequest(c.req.url)) {
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      secure: true,
      sameSite: 'None',
      path: '/',
      maxAge,
      partitioned: true,
    });
    return;
  }

  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: false,
    sameSite: 'Lax',
    path: '/',
    maxAge,
  });
}

export function clearSessionCookie(c: Context): void {
  setSessionCookie(c, '', 0);
}
