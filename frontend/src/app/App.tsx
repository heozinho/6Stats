import { useState, useEffect, useCallback } from 'react';
import { LayoutDashboard, History, LogOut, RefreshCw, Wrench } from 'lucide-react';
import { WelcomeScreen } from './components/WelcomeScreen';
import { Dashboard } from './components/Dashboard';
import { StatCard } from './components/StatCard';
import { HistoryScreen } from './components/HistoryScreen';
import { AnalyticsPlayground } from './components/AnalyticsPlayground';
import { GlowBackground } from './components/GlowBackground';
import { Moon, Sun, Settings } from 'lucide-react';
import { SettingsScreen } from './components/SettingsScreen';
import { PrivacyScreen } from './components/PrivacyScreen';
import { readOAuthCallbackOnce, type OAuthCallback } from '../lib/oauth';

export interface LiveStats {
  todayStats: any;
  topTracks: any[];
  topArtists: any[];
}

let connectRequest: Promise<Response> | null = null;

function connectWithSpotify(backendUrl: string, callback: Extract<OAuthCallback, { status: 'success' }>) {
  if (!connectRequest) {
    connectRequest = fetch(`${backendUrl}/auth/spotify/connect`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: callback.code,
        redirect_uri: callback.redirectUri,
        code_verifier: callback.verifier,
      }),
    });
  }
  return connectRequest;
}

export default function App() {
  const [screen, setScreen] = useState<'welcome' | 'app' | 'loading'>('loading');
  const [statusMessage, setStatusMessage] = useState('Loading...');
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'history' | 'playground' | 'settings'>('dashboard');
  const [showStatCard, setShowStatCard] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveStats, setLiveStats] = useState<LiveStats | null>(null);
  const [lastSynced, setLastSynced] = useState<number>(0);
  const [syncing, setSyncing] = useState(false);
  const [recentHistory, setRecentHistory] = useState<any[]>([]);
  const [bpm, setBpm] = useState<number>(120);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    return (localStorage.getItem('6stats_theme') as 'dark' | 'light') || 'dark';
  });

  useEffect(() => {
    document.documentElement.className = theme;
    localStorage.setItem('6stats_theme', theme);
  }, [theme]);

  const backendUrl = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8788';

  const logout = useCallback((reason?: 'expired' | 'manual') => {
    localStorage.removeItem('6stats_token');
    void fetch(`${backendUrl}/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => undefined);
    setScreen('welcome');
    setShowPrivacy(false);
    setLiveStats(null);
    setRecentHistory([]);
    setShowStatCard(false);
    if (reason === 'expired') {
      setError('Session expired — please log in again.');
    }
  }, [backendUrl]);

  // Authenticated fetch — the session cookie is HttpOnly, so it is sent with credentials.
  const fetchWithAuth = useCallback(async (input: string, init?: RequestInit): Promise<Response> => {
    const res = await fetch(input, {
      ...init,
      credentials: 'include',
      headers: {
        ...(init?.headers ?? {}),
      },
    });
    if (res.status === 401) {
      logout('expired');
      throw new Error('Session expired');
    }
    return res;
  }, [logout]);

  const deleteAccount = useCallback(async () => {
    const res = await fetchWithAuth(`${backendUrl}/auth/me`, { method: 'DELETE' });
    if (!res.ok) {
      let message = 'Could not delete your data';
      try {
        const data = await res.json();
        if (typeof data?.error === 'string') message = data.error;
      } catch {
        // The status is enough when the body is not JSON.
      }
      throw new Error(message);
    }
    localStorage.removeItem('6stats_token');
    setScreen('welcome');
    setShowPrivacy(false);
    setLiveStats(null);
    setRecentHistory([]);
    setShowStatCard(false);
    setActiveTab('dashboard');
  }, [backendUrl, fetchWithAuth]);

  // App-level sync — called once on login and whenever the user taps "Sync Now"
  const triggerSync = useCallback(async () => {
    setSyncing(true);
    try {
      await fetchWithAuth(`${backendUrl}/sync/recent`, { method: 'POST' });
      setLastSynced(Date.now());
    } catch (err) {
      console.error('Sync failed:', err);
    } finally {
      setSyncing(false);
    }
  }, [backendUrl, fetchWithAuth]);

  useEffect(() => {
    localStorage.removeItem('6stats_token');
    let active = true;

    void (async () => {
      const callback = await readOAuthCallbackOnce();
      if (!active) return;

      if (callback.status === 'error') {
        setError(callback.message);
        setScreen('welcome');
        return;
      }

      if (callback.status === 'success') {
        setStatusMessage('Connecting to Spotify...');
        setScreen('loading');
        try {
          const res = await connectWithSpotify(backendUrl, callback);
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(typeof data?.error === 'string' ? data.error : 'Failed to connect with Spotify');
          }
          const me = await fetch(`${backendUrl}/auth/me`, { credentials: 'include' });
          if (!active) return;
          if (!me.ok) {
            throw new Error('Your browser blocked the session cookie. Allow cookies for this site and try again.');
          }
          setScreen('app');
        } catch (err) {
          if (!active) return;
          console.error(err);
          setError(err instanceof Error ? err.message : 'Authentication failed');
          setScreen('welcome');
        }
        return;
      }

      try {
        const me = await fetch(`${backendUrl}/auth/me`, { credentials: 'include' });
        if (!active) return;
        setScreen(me.ok ? 'app' : 'welcome');
      } catch {
        if (active) setScreen('welcome');
      }
    })();

    return () => {
      active = false;
    };
  }, [backendUrl]);

  // Auto-sync when app becomes visible (login or tab focus)
  useEffect(() => {
    if (screen === 'app') {
      triggerSync();
    }
  }, [screen]);

  // Auto-poll every 5 minutes
  useEffect(() => {
    if (screen !== 'app') return;
    const interval = setInterval(() => {
      if (!syncing) triggerSync();
    }, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [screen, syncing, triggerSync]);


  return (
    <div className="relative size-full bg-background text-foreground overflow-hidden flex flex-col">
      {/* Error toast */}
      {error && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-red-500 text-white px-6 py-3 rounded-full shadow-lg flex items-center gap-3 whitespace-nowrap">
          {error}
          <button className="font-bold" onClick={() => setError(null)}>✕</button>
        </div>
      )}

      {/* Loading state */}
      {screen === 'loading' && (
        <div className="flex-1 flex flex-col items-center justify-center p-6">
          <div className="animate-spin w-16 h-16 border-4 border-orange-500 border-t-transparent rounded-full mb-4" />
          <p className="text-xl font-bold bg-gradient-to-r from-orange-400 to-yellow-400 bg-clip-text text-transparent">
            {statusMessage}
          </p>
        </div>
      )}

      {/* Welcome */}
      {screen === 'welcome' && (
        <WelcomeScreen
          onOpenPrivacy={() => setShowPrivacy(true)}
          onError={setError}
        />
      )}

      {/* Main app with tabs */}
      {screen === 'app' && (
        <>
          <GlowBackground bpm={bpm} />
          
          {/* Top-right controls: Sync · Theme · Logout */}
          <div className="absolute top-5 right-4 z-50 flex items-center gap-1.5">
            <button
              onClick={triggerSync}
              disabled={syncing}
              title="Sync latest plays"
              className="p-2.5 rounded-full bg-white/5 hover:bg-white/10 glass transition-all disabled:opacity-40"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin text-orange-400' : ''}`} />
            </button>
            <button
              onClick={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}
              className="p-2.5 rounded-full bg-white/5 hover:bg-white/10 glass transition-all"
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              onClick={() => logout('manual')}
              className="p-2.5 rounded-full bg-white/5 hover:bg-red-500/20 hover:text-red-400 glass transition-all"
              title="Log out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          {/* Tab content */}
          <div className="flex-1 overflow-hidden">
            {activeTab === 'dashboard' && (
              <Dashboard
                backendUrl={backendUrl}
                fetchWithAuth={fetchWithAuth}
                lastSynced={lastSynced}
                onBpmChange={(b) => setBpm(b)}
                onHistoryChange={(h) => setRecentHistory(h)}
                history={recentHistory}
                onNavigateToPlayground={() => setActiveTab('playground')}
                onViewStatCard={(stats) => {
                  setLiveStats(stats);
                  setShowStatCard(true);
                }}
              />
            )}
            {activeTab === 'history' && (
              <HistoryScreen
                backendUrl={backendUrl}
                fetchWithAuth={fetchWithAuth}
                lastSynced={lastSynced}
              />
            )}
            {activeTab === 'playground' && (
              <AnalyticsPlayground
                history={recentHistory}
                backendUrl={backendUrl}
                fetchWithAuth={fetchWithAuth}
              />
            )}
            {activeTab === 'settings' && (
              <SettingsScreen
                backendUrl={backendUrl}
                fetchWithAuth={fetchWithAuth}
                onOpenPrivacy={() => setShowPrivacy(true)}
              />
            )}
          </div>

          {/* Bottom navigation */}
          <nav className="shrink-0 flex border-t border-white/10 bg-background/95 backdrop-blur-xl">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`flex-1 flex flex-col items-center py-4 gap-1 transition-colors ${
                activeTab === 'dashboard' ? 'text-orange-400' : 'text-gray-500 hover:text-gray-300'
              }`}
            >
              <LayoutDashboard className="w-5 h-5" />
              <span className="text-xs font-semibold">Stats</span>
            </button>
            <button
              onClick={() => setActiveTab('history')}
              className={`flex-1 flex flex-col items-center py-4 gap-1 transition-colors ${
                activeTab === 'history' ? 'text-teal-400' : 'text-gray-500 hover:text-gray-300'
              }`}
            >
              <History className="w-5 h-5" />
              <span className="text-xs font-semibold">History</span>
            </button>
            <button
              onClick={() => setActiveTab('playground')}
              className={`flex-1 flex flex-col items-center py-4 gap-1 transition-colors ${
                activeTab === 'playground' ? 'text-yellow-400' : 'text-gray-500 hover:text-gray-300'
              }`}
            >
              <Wrench className="w-5 h-5" />
              <span className="text-xs font-semibold">Playground</span>
            </button>
            <button
              onClick={() => setActiveTab('settings')}
              className={`flex-1 flex flex-col items-center py-4 gap-1 transition-colors ${
                activeTab === 'settings' ? 'text-purple-400' : 'text-gray-500 hover:text-gray-300'
              }`}
            >
              <Settings className="w-5 h-5" />
              <span className="text-xs font-semibold">Settings</span>
            </button>
          </nav>
        </>
      )}

      {showPrivacy && (
        <PrivacyScreen
          onClose={() => setShowPrivacy(false)}
          onDeleteAccount={screen === 'app' ? deleteAccount : undefined}
        />
      )}

      {/* Stat card overlay */}
      {showStatCard && liveStats && (
        <StatCard
          onClose={() => setShowStatCard(false)}
          todayStats={liveStats.todayStats}
          topTracks={liveStats.topTracks}
          topArtists={liveStats.topArtists}
        />
      )}
    </div>
  );
}
