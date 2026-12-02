import { eq } from 'drizzle-orm';
import { getDb } from '../db';
import {
  apiKeys,
  dailyArtistStats,
  dailyTrackStats,
  dailyUserStats,
  listeningEvents,
  spotifyTokens,
  users,
} from '../db/schema';
import { deleteCache, getRedis } from './cache';
import { Bindings } from '../types';

async function deleteArchivedHistory(bucket: R2Bucket, userId: string): Promise<void> {
  if (!userId || userId.includes('/') || userId.includes('..')) {
    throw new Error('Invalid user id');
  }

  const prefix = `archive/${userId}/`;
  let cursor: string | undefined;
  do {
    const listed = await bucket.list({ prefix, cursor });
    if (listed.objects.length > 0) {
      await Promise.all(listed.objects.map((object) => bucket.delete(object.key)));
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
}

/**
 * Deletes everything stored for one user.
 * Track and artist catalog rows are shared and contain no account identity, so they stay.
 */
export async function deleteUserData(userId: string, env: Bindings): Promise<void> {
  await deleteArchivedHistory(env.ARCHIVE_BUCKET, userId);

  const redis = getRedis(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN);
  await deleteCache(redis, `stats:today:${userId}`);

  const db = getDb(env.DATABASE_URL);
  await db.delete(apiKeys).where(eq(apiKeys.userId, userId));
  await db.delete(listeningEvents).where(eq(listeningEvents.userId, userId));
  await db.delete(dailyUserStats).where(eq(dailyUserStats.userId, userId));
  await db.delete(dailyTrackStats).where(eq(dailyTrackStats.userId, userId));
  await db.delete(dailyArtistStats).where(eq(dailyArtistStats.userId, userId));
  await db.delete(spotifyTokens).where(eq(spotifyTokens.userId, userId));
  await db.delete(users).where(eq(users.id, userId));
}
