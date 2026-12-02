const STATE_KEY = '6stats_oauth_state';
const VERIFIER_KEY = '6stats_code_verifier';

const SCOPES = 'user-read-recently-played user-top-read playlist-modify-public playlist-modify-private';

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return base64UrlEncode(new Uint8Array(digest));
}

/** Compare two strings without leaking which character mismatched. */
async function tokensMatch(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  const aBytes = new Uint8Array(left);
  const bBytes = new Uint8Array(right);
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) diff |= aBytes[i] ^ bBytes[i];
  return diff === 0;
}

export function redirectUri(): string {
  return `${window.location.origin}/`;
}

export async function beginSpotifyLogin(clientId: string): Promise<void> {
  const verifier = randomBase64Url(64);
  const challenge = await sha256Base64Url(verifier);
  const state = randomBase64Url(32);
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  sessionStorage.setItem(STATE_KEY, state);

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri(),
    scope: SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  window.location.assign(`https://accounts.spotify.com/authorize?${params.toString()}`);
}

export type OAuthCallback =
  | { status: 'none' }
  | { status: 'error'; message: string }
  | { status: 'success'; code: string; verifier: string; redirectUri: string };

let callbackOnce: Promise<OAuthCallback> | null = null;

async function readOAuthCallback(): Promise<OAuthCallback> {
  const params = new URLSearchParams(window.location.search);
  const spotifyError = params.get('error');
  const code = params.get('code');
  const returnedState = params.get('state');
  if (!spotifyError && !code) return { status: 'none' };

  const expectedState = sessionStorage.getItem(STATE_KEY);
  const verifier = sessionStorage.getItem(VERIFIER_KEY);
  sessionStorage.removeItem(STATE_KEY);
  sessionStorage.removeItem(VERIFIER_KEY);
  window.history.replaceState({}, document.title, window.location.pathname);

  if (spotifyError) {
    return { status: 'error', message: `Spotify authorization failed: ${spotifyError}` };
  }
  if (!code || !returnedState || !expectedState || !verifier || !(await tokensMatch(returnedState, expectedState))) {
    return { status: 'error', message: 'Login could not be verified. Please try connecting again.' };
  }
  return { status: 'success', code, verifier, redirectUri: redirectUri() };
}

/** Safe to call twice (React Strict Mode): the code and verifier are consumed once. */
export function readOAuthCallbackOnce(): Promise<OAuthCallback> {
  if (!callbackOnce) callbackOnce = readOAuthCallback();
  return callbackOnce;
}
