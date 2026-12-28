-- Supabase Row Level Security (RLS) lockdown for 6Stats.
--
-- Why: 6Stats runs its API on Cloudflare Workers and connects directly via DATABASE_URL
-- (using the Postgres role, which bypasses RLS). Enabling RLS on every public table with
-- no permissive anon/authenticated policies blocks accidental exposure of sensitive tables
-- (especially spotify_tokens and api_keys) through Supabase's default PostgREST API.
--
-- Apply via Supabase SQL Editor or:
--   psql "$DATABASE_URL" -f drizzle/rls_lockdown.sql

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spotify_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listening_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_user_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_track_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_artist_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
