import { MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import { verify } from 'hono/jwt';
import { Bindings, Variables } from '../types';
import { isAllowedOrigin, SESSION_COOKIE } from '../lib/security';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Accepts the session cookie, or a Bearer token for non-browser clients.
 * Cookie-authenticated mutations must come from an allowed Origin so a
 * cross-site form post cannot ride the SameSite=None cookie.
 */
export const requireSession: MiddlewareHandler<{
  Bindings: Bindings;
  Variables: Variables;
}> = async (c, next) => {
  const header = c.req.header('Authorization');
  const headerToken = header?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const cookieToken = getCookie(c, SESSION_COOKIE);
  const token = headerToken || cookieToken;

  if (!token) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  if (!headerToken && cookieToken && MUTATING.has(c.req.method)) {
    if (!isAllowedOrigin(c.req.header('Origin'))) {
      return c.json({ error: 'Origin not allowed' }, 403);
    }
  }

  try {
    const payload = await verify(token, c.env.JWT_SECRET, 'HS256');
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    c.set('jwtPayload', payload);
    c.set('userId', payload.sub);
  } catch {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  await next();
};
