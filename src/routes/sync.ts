import { Hono } from 'hono';
import { Bindings, Variables } from '../types';
import { getDb } from '../db';
import { getValidSpotifyToken, getRecentlyPlayed, getAudioFeatures } from '../services/spotify';
import { tracks, artists, listeningEvents } from '../db/schema';
import { eq, sql } from 'drizzle-orm';
import { runAggregation } from '../crons/aggregate';
import { getRedis, deleteCache } from '../services/cache';

export const sync = new Hono<{ Bindings: Bindings; Variables: Variables }>();

sync.post('/recent', async (c) => {
  const userId = c.get('userId');
  const env = c.env;
  const db = getDb(env.DATABASE_URL);

  try {
    console.log('[sync] step 1: acquiring valid Spotify token');
    const token = await getValidSpotifyToken(userId, db, env);
    
    console.log('[sync] step 2: fetching recently played');
    const recent = await getRecentlyPlayed(token, 50);

    if (recent.items.length === 0) {
      return c.json({ message: 'No new tracks' });
    }

    console.log('[sync] step 3: got', recent.items.length, 'items, building inserts');
    const newTracks: any[] = [];
    const newArtists: any[] = [];
    const newEvents: any[] = [];

    for (const item of recent.items) {
      const track = item.track;
      
      if (track.artists && track.artists.length > 0) {
        newArtists.push({
          spotifyArtistId: track.artists[0].id,
          name: track.artists[0].name,
          genres: track.artists[0].genres || [],
          imageUrl: track.album?.images?.[0]?.url ?? null,
        });
      }

      const albumImageUrl = track.album?.images?.[0]?.url ?? null;

      newTracks.push({
        spotifyTrackId: track.id,
        name: track.name,
        artistId: track.artists?.[0]?.id,
        albumId: track.album?.id,
        durationMs: track.duration_ms,
        imageUrl: albumImageUrl,
        previewUrl: track.preview_url ?? null,
      });

      newEvents.push({
        id: crypto.randomUUID(),
        userId,
        spotifyTrackId: track.id,
        playedAt: new Date(item.played_at),
        durationMs: track.duration_ms,
        source: item.context?.type || 'unknown',
        processed: false,
      });
    }

    console.log('[sync] step 4: upserting', newArtists.length, 'artists');
    if (newArtists.length > 0) {
      // Deduplicate artists by ID
      const uniqueArtists = Array.from(new Map(newArtists.map(a => [a.spotifyArtistId, a])).values());
      await db.insert(artists).values(uniqueArtists).onConflictDoUpdate({
        target: artists.spotifyArtistId,
        set: {
          imageUrl: sql`COALESCE(artists.image_url, EXCLUDED.image_url)`,
        },
      });
    }
    
    console.log('[sync] step 5: upserting', newTracks.length, 'tracks');
    if (newTracks.length > 0) {
      // Deduplicate tracks by ID
      const uniqueTracks = Array.from(new Map(newTracks.map(t => [t.spotifyTrackId, t])).values());
      await db.insert(tracks).values(uniqueTracks).onConflictDoUpdate({
        target: tracks.spotifyTrackId,
        set: {
          imageUrl: sql`COALESCE(EXCLUDED.image_url, tracks.image_url)`,
        },
      });
    }

    // Enrich artists with profile images
    const allArtistIds = [...new Set(newArtists.map(a => a.spotifyArtistId))];
    if (allArtistIds.length > 0) {
      try {
        const artistRes = await fetch(
          `https://api.spotify.com/v1/artists?ids=${allArtistIds.slice(0, 50).join(',')}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (artistRes.ok) {
          const artistData: any = await artistRes.json();
          for (const artist of artistData.artists ?? []) {
            const imgUrl = artist.images?.[0]?.url ?? null;
            if (imgUrl) {
              await db.update(artists)
                .set({ imageUrl: imgUrl })
                .where(eq(artists.spotifyArtistId, artist.id));
            }
          }
        } else {
          console.log('[sync] artist enrich returned', artistRes.status);
        }
      } catch (err) {
        console.error('[sync] artist enrich failed:', err);
      }
    }
    
    console.log('[sync] step 5: enriching artists');
    // ... existing artist enrichment ...
    
    // NEW: Enrich tracks with Audio Features (Tempo)
    const trackIdsToEnrich = newTracks.map(t => t.spotifyTrackId);
    if (trackIdsToEnrich.length > 0) {
      try {
        const audioFeatures = await getAudioFeatures(token, trackIdsToEnrich);
        if (audioFeatures && Array.isArray(audioFeatures)) {
          for (const feature of audioFeatures) {
            if (!feature) continue;
            await db.update(tracks)
              .set({ 
                tempo: Math.round(feature.tempo || 0),
                valence: Math.round((feature.valence || 0) * 100),
                energy: Math.round((feature.energy || 0) * 100),
                danceability: Math.round((feature.danceability || 0) * 100),
                acousticness: Math.round((feature.acousticness || 0) * 100),
              })
              .where(eq(tracks.spotifyTrackId, feature.id));
          }
        }
      } catch (err) {
        console.error('[sync] audio features enrichment failed:', err);
      }
    }

    console.log('[sync] step 6: inserting', newEvents.length, 'events');
    if (newEvents.length > 0) {
      // Deduplicate events by (userId, trackId, playedAt)
      const uniqueEvents = Array.from(new Map(newEvents.map(e => [`${e.userId}-${e.spotifyTrackId}-${e.playedAt.getTime()}`, e])).values());
      await db.insert(listeningEvents).values(uniqueEvents).onConflictDoNothing();
    }

    console.log('[sync] step 7: running aggregation');
    await runAggregation(env);

    console.log('[sync] step 8: busting cache');
    const redis = getRedis(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN);
    await deleteCache(redis, `stats:today:${userId}`);

    console.log('[sync] done');
    return c.json({ message: 'Sync complete', synced: newEvents.length });
  } catch (err: any) {
    console.error('[sync] FAILED:', err);
    const errObj: any = {};
    Object.getOwnPropertyNames(err).forEach(key => errObj[key] = err[key]);
    if (err.cause) {
      errObj.cause = {};
      Object.getOwnPropertyNames(err.cause).forEach(key => errObj.cause[key] = err.cause[key]);
    }
    return c.json({ error: errObj }, 500);
  }

});
