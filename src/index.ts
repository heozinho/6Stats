import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { Bindings, Variables } from './types';
import { auth } from './routes/auth';
import { sync } from './routes/sync';
import { stats } from './routes/stats';
import { playlists } from './routes/playlists';
import { runArchiving } from './crons/archive';
import { syncAllUsers } from './crons/syncAll';
import { isAllowedOrigin } from './lib/security';
import { requireSession } from './middleware/session';

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('X-Frame-Options', 'DENY');
  c.header('Cache-Control', 'no-store');
});

app.use('*', cors({
  origin: (origin) => (isAllowedOrigin(origin) ? origin : null),
  allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
  maxAge: 600,
}));

app.get('/db-fix-mood', async (c) => {
  const { getDb } = await import('./db');
  const { sql } = await import('drizzle-orm');
  const db = getDb(c.env.DATABASE_URL);
  try {
    await db.execute(sql`ALTER TABLE tracks ADD COLUMN IF NOT EXISTS valence integer;`);
    await db.execute(sql`ALTER TABLE tracks ADD COLUMN IF NOT EXISTS energy integer;`);
    await db.execute(sql`ALTER TABLE tracks ADD COLUMN IF NOT EXISTS danceability integer;`);
    await db.execute(sql`ALTER TABLE tracks ADD COLUMN IF NOT EXISTS acousticness integer;`);
    return c.json({ ok: true });
  } catch (e: any) {
    return c.json({ ok: false, error: e.message });
  }
});

app.route('/auth', auth);

app.use('/sync/*', requireSession);
app.use('/stats/*', requireSession);
app.use('/playlists/*', requireSession);

app.route('/sync', sync);
app.route('/stats', stats);
app.route('/playlists', playlists);

app.get('/', (c) => c.text('6Stats API is running'));

export default {
  fetch: app.fetch,
  
  // Cloudflare Scheduled Worker handler
  async scheduled(event: ScheduledEvent, env: Bindings, ctx: ExecutionContext) {
    if (event.cron === '0 0 * * *') { // Every midnight — sync all users + aggregate
      ctx.waitUntil(syncAllUsers(env));
    }
    if (event.cron === '0 2 * * 7') { // Every Sunday at 2 AM — archive old events
      ctx.waitUntil(runArchiving(env));
    }
  }
};
