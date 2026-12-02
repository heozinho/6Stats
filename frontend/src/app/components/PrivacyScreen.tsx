import { useState } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';

const SPOTIFY_APPS_URL = 'https://www.spotify.com/account/apps/';

interface PrivacyScreenProps {
  onClose: () => void;
  onDeleteAccount?: () => Promise<void>;
}

export function PrivacyScreen({ onClose, onDeleteAccount }: PrivacyScreenProps) {
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (!onDeleteAccount || deleting) return;
    const confirmed = window.confirm(
      'Delete all 6Stats data for this account? This cannot be undone. Your Spotify account is not deleted.',
    );
    if (!confirmed) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteAccount();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not delete your data');
      setDeleting(false);
    }
  };

  return (
    <div className="absolute inset-0 z-[60] bg-background text-foreground overflow-y-auto">
      <div className="max-w-2xl mx-auto px-6 pt-8 pb-24">
        <button
          type="button"
          onClick={onClose}
          className="mb-8 inline-flex items-center gap-2 text-sm text-gray-400 hover:text-foreground"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        <h1 className="text-3xl font-bold mb-3">Privacy</h1>
        <p className="text-gray-300 mb-2">
          6Stats is an experimental demo, provided as-is. It is not affiliated with, endorsed, or sponsored by Spotify.
        </p>
        <p className="text-sm text-gray-400 mb-8">Data provided by Spotify.</p>

        <section className="glass rounded-3xl p-6 mb-6 space-y-3">
          <h2 className="text-xl font-semibold">What Spotify shares with 6Stats</h2>
          <p className="text-sm text-gray-300">
            Connecting asks Spotify for these permissions:
          </p>
          <ul className="text-sm text-gray-300 list-disc pl-5 space-y-2">
            <li>
              <span className="font-medium text-foreground">user-read-recently-played</span>
              {' '}— tracks you recently played, including when they were played.
            </li>
            <li>
              <span className="font-medium text-foreground">user-top-read</span>
              {' '}— your top artists and tracks. The login request includes this scope. Charts in the app are built from the listening history 6Stats stores.
            </li>
            <li>
              <span className="font-medium text-foreground">playlist-modify-public</span>
              {' '}and{' '}
              <span className="font-medium text-foreground">playlist-modify-private</span>
              {' '}— create a playlist from the playground.
            </li>
          </ul>
          <p className="text-sm text-gray-300">
            6Stats also stores your Spotify user id, display name, and profile image URL, plus audio features Spotify returns for tracks (such as energy, danceability, valence, acousticness, and tempo) when those are available.
          </p>
        </section>

        <section className="glass rounded-3xl p-6 mb-6 space-y-3">
          <h2 className="text-xl font-semibold">Where it is stored</h2>
          <ul className="text-sm text-gray-300 list-disc pl-5 space-y-2">
            <li>
              <span className="font-medium text-foreground">Postgres (Supabase)</span>
              {' '}— your profile, Spotify access and refresh tokens, listening events, daily statistics, and Muzeebra API keys. 6Stats does not use Cloudflare KV or D1.
            </li>
            <li>
              <span className="font-medium text-foreground">Cloudflare R2</span>
              {' '}— a weekly job moves processed listening events older than 7 days out of Postgres into a private archive bucket, grouped by your account. Those files stay until you delete your data.
            </li>
            <li>
              <span className="font-medium text-foreground">Upstash Redis</span>
              {' '}— a short-lived cache entry for today’s stats, removed when you sync and when you delete your data.
            </li>
            <li>
              <span className="font-medium text-foreground">Session cookie</span>
              {' '}— an HttpOnly cookie on the API host, lasting 7 days. Page scripts cannot read it. It is not stored in localStorage.
            </li>
          </ul>
          <p className="text-sm text-gray-300">
            Track and artist names and images are stored in a shared catalog and are not deleted with your account, because they are not tied to you. Your listening history that points at them is deleted.
          </p>
        </section>

        <section className="glass rounded-3xl p-6 mb-6 space-y-3">
          <h2 className="text-xl font-semibold">How long it is kept</h2>
          <p className="text-sm text-gray-300">
            Profile, tokens, daily statistics, API keys, and archived listening history are kept until you delete your data. Recent listening events sit in Postgres until the weekly archive moves processed events older than 7 days into R2. The Redis cache expires on its own. The session cookie expires after 7 days, or sooner if you log out.
          </p>
        </section>

        <section className="glass rounded-3xl p-6 mb-6 space-y-4">
          <h2 className="text-xl font-semibold">Disconnect and delete</h2>
          <p className="text-sm text-gray-300">
            To stop Spotify from sharing anything new, remove 6Stats from your Spotify apps. That does not delete data already stored here.
          </p>
          <a
            href={SPOTIFY_APPS_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex text-sm font-semibold text-orange-300 underline underline-offset-4"
          >
            Disconnect 6Stats on Spotify
          </a>
          <p className="text-sm text-gray-300">
            Delete my data removes your profile, tokens, listening history, statistics, API keys, cached stats, and archived plays from 6Stats. It does not delete your Spotify account.
          </p>
          {onDeleteAccount ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-red-500/15 text-red-300 hover:bg-red-500/25 font-semibold disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                {deleting ? 'Deleting…' : 'Delete my data'}
              </button>
              {deleteError && <p className="text-sm text-red-300">{deleteError}</p>}
            </div>
          ) : (
            <p className="text-sm text-gray-400">
              Sign in to delete the data 6Stats has stored for you. You can disconnect the app on Spotify at any time.
            </p>
          )}
        </section>

        <p className="text-xs text-gray-500">
          Data provided by Spotify. Spotify is a trademark of Spotify AB. 6Stats is an experimental demo, provided as-is, and is not endorsed by Spotify.
        </p>
      </div>
    </div>
  );
}
