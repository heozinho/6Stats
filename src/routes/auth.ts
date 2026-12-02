import { Hono } from 'hono';
import { Bindings, Variables } from '../types';
import { exchangeCodeForToken, getUserProfile, getValidSpotifyToken } from '../services/spotify';
import { getDb } from '../db';
import { users, spotifyTokens, apiKeys } from '../db/schema';
import { and, eq } from 'drizzle-orm';
import { sign } from 'hono/jwt';
import { deleteUserData } from '../services/account';
import { requireSession } from '../middleware/session';
import {
  CODE_VERIFIER_PATTERN,
  isAllowedOrigin,
  isAllowedRedirectUri,
  SESSION_MAX_AGE,
  clearSessionCookie,
  setSessionCookie,
} from '../lib/security';

export const auth = new Hono<{ Bindings: Bindings; Variables: Variables }>();

function publicUser(user: { id: string; displayName: string | null; imageUrl: string | null }) {
  return {
    id: user.id,
    displayName: user.displayName,
    imageUrl: user.imageUrl,
  };
}

function browserOriginAllowed(origin: string | undefined): boolean {
  return !origin || isAllowedOrigin(origin);
}

auth.post('/spotify/connect', async (c) => {
  if (!browserOriginAllowed(c.req.header('Origin'))) {
    return c.json({ error: 'Origin not allowed' }, 403);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const { code, redirect_uri: redirectUri, code_verifier: codeVerifier } = (body ?? {}) as {
    code?: unknown;
    redirect_uri?: unknown;
    code_verifier?: unknown;
  };

  if (typeof code !== 'string' || code.length < 1 || code.length > 512) {
    return c.json({ error: 'Code is required' }, 400);
  }
  if (typeof redirectUri !== 'string' || !isAllowedRedirectUri(redirectUri)) {
    return c.json({ error: 'redirect_uri is not allowed' }, 400);
  }
  if (typeof codeVerifier !== 'string' || !CODE_VERIFIER_PATTERN.test(codeVerifier)) {
    return c.json({ error: 'code_verifier is invalid' }, 400);
  }

  const env = c.env;

  try {
    const tokenData = await exchangeCodeForToken(
      code,
      redirectUri,
      codeVerifier,
      env.SPOTIFY_CLIENT_ID,
      env.SPOTIFY_CLIENT_SECRET,
    );

    const profile = await getUserProfile(tokenData.access_token);
    const db = getDb(env.DATABASE_URL);

    let user = await db.select().from(users).where(eq(users.spotifyUserId, profile.id)).limit(1).then((res) => res[0]);

    const imageUrl = profile.images.length > 0 ? profile.images[0].url : null;

    if (!user) {
      const inserted = await db.insert(users).values({
        id: crypto.randomUUID(),
        spotifyUserId: profile.id,
        displayName: profile.display_name,
        imageUrl,
      }).returning();
      user = inserted[0];
    } else {
      await db.update(users).set({
        displayName: profile.display_name,
        imageUrl,
      }).where(eq(users.id, user.id));
      user = { ...user, displayName: profile.display_name, imageUrl };
    }

    const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000);
    await db.insert(spotifyTokens).values({
      userId: user.id,
      accessTokenEncrypted: tokenData.access_token,
      refreshTokenEncrypted: tokenData.refresh_token,
      expiresAt,
    }).onConflictDoUpdate({
      target: spotifyTokens.userId,
      set: {
        accessTokenEncrypted: tokenData.access_token,
        refreshTokenEncrypted: tokenData.refresh_token,
        expiresAt,
      },
    });

    const now = Math.floor(Date.now() / 1000);
    const token = await sign({
      sub: user.id,
      iat: now,
      exp: now + SESSION_MAX_AGE,
    }, env.JWT_SECRET, 'HS256');

    setSessionCookie(c, token);
    return c.json({ user: publicUser(user) });
  } catch (err) {
    console.error('spotify connect failed', err instanceof Error ? err.message : 'unknown error');
    return c.json({ error: 'Failed to connect with Spotify' }, 500);
  }
});

auth.post('/logout', (c) => {
  if (!browserOriginAllowed(c.req.header('Origin'))) {
    return c.json({ error: 'Origin not allowed' }, 403);
  }
  clearSessionCookie(c);
  return c.json({ ok: true });
});

auth.use('/me', requireSession);

auth.get('/me', async (c) => {
  const db = getDb(c.env.DATABASE_URL);
  const user = await db.select().from(users).where(eq(users.id, c.get('userId'))).limit(1).then((res) => res[0]);
  if (!user) {
    clearSessionCookie(c);
    return c.json({ error: 'Unauthorized' }, 401);
  }
  return c.json({ user: publicUser(user) });
});

auth.delete('/me', async (c) => {
  try {
    await deleteUserData(c.get('userId'), c.env);
  } catch (err) {
    console.error('delete user data failed', err instanceof Error ? err.message : 'unknown error');
    return c.json({ error: 'Could not delete your data' }, 500);
  }
  clearSessionCookie(c);
  return c.json({ deleted: true });
});

auth.use('/api-keys*', requireSession);

auth.get('/api-keys', async (c) => {
  const userId = c.get('userId');
  const db = getDb(c.env.DATABASE_URL);
  const keys = await db.select().from(apiKeys).where(eq(apiKeys.userId, userId));
  return c.json(keys);
});

auth.post('/api-keys', async (c) => {
  const userId = c.get('userId');
  const db = getDb(c.env.DATABASE_URL);

  const key = 'mz_' + crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').substring(0, 16);

  const inserted = await db.insert(apiKeys).values({
    id: crypto.randomUUID(),
    userId,
    key,
  }).returning();

  return c.json(inserted[0]);
});

auth.delete('/api-keys/:id', async (c) => {
  const userId = c.get('userId');
  const db = getDb(c.env.DATABASE_URL);
  const id = c.req.param('id');

  await db.delete(apiKeys).where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId)));
  return c.json({ success: true });
});

// Endpoint for Muzeebra to get Spotify token
auth.get('/muzeebra/token', async (c) => {
  const apiKey = c.req.header('x-api-key') || c.req.query('api_key');
  if (!apiKey) {
    return c.json({ error: 'Missing API key' }, 401);
  }

  const db = getDb(c.env.DATABASE_URL);
  const rows = await db.select().from(apiKeys).where(eq(apiKeys.key, apiKey)).limit(1);
  const apiKeyRecord = rows[0];

  if (!apiKeyRecord) {
    return c.json({ error: 'Invalid API key' }, 401);
  }

  try {
    const accessToken = await getValidSpotifyToken(apiKeyRecord.userId, db, c.env);
    return c.json({ access_token: accessToken });
  } catch (err: any) {
    return c.json({ error: err.message }, 500);
  }
});
