import { useEffect, useRef, useState, useCallback } from 'react';
import { Mail, RefreshCw, Trash2, CheckCircle, XCircle, Clock, ExternalLink, Plus, Zap, Play } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';

interface GmailConnection {
  id: string;
  email: string;
  is_active: boolean;
  last_sync_at: string | null;
  scope: string;
}

interface SyncLog {
  id: string;
  status: string;
  messages_processed: number;
  messages_added: number;
  error_message: string | null;
  started_at: string;
  completed_at: string | null;
}

export default function Settings() {
  const { user, signOut } = useAuth();
  const [connections, setConnections] = useState<GmailConnection[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(true);

  const autoSyncEnabledRef = useRef(autoSyncEnabled);
  useEffect(() => { autoSyncEnabledRef.current = autoSyncEnabled; }, [autoSyncEnabled]);

  useEffect(() => {
    loadConnections();
    const interval = setInterval(() => {
      if (autoSyncEnabledRef.current) runAutoSync();
    }, 120000);
    return () => clearInterval(interval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadConnections() {
    setLoading(true);
    const { data } = await supabase
      .from('gmail_connections')
      .select('id, email, is_active, last_sync_at, scope')
      .order('created_at', { ascending: false });
    setConnections((data || []) as GmailConnection[]);

    if (data && data.length > 0) {
      const { data: logs } = await supabase
        .from('sync_logs')
        .select('*')
        .in('gmail_connection_id', data.map(c => c.id))
        .order('started_at', { ascending: false })
        .limit(10);
      setSyncLogs((logs || []) as SyncLog[]);
    }
    setLoading(false);
  }

  const runAutoSync = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;

    // Call the worker which handles all connections
    try {
      await fetch(`${supabaseUrl}/functions/v1/email-sync-worker`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          Apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
      });
      loadConnections();
    } catch {
      // Silent fail for background sync
    }
  }

  }, []);

  async function connectGmail() {
    setConnecting(true);
    setMessage(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const redirectUri = `${window.location.origin}/settings`;

      const resp = await fetch(
        `${supabaseUrl}/functions/v1/gmail-oauth?action=authorize_url&redirect_uri=${encodeURIComponent(redirectUri)}`,
        {
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            Apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          },
        }
      );
      const data = await resp.json();

      if (data.url) {
        window.location.href = data.url;
      } else {
        setMessage({ type: 'error', text: data.error || 'Failed to get OAuth URL. Make sure GMAIL_CLIENT_ID is configured.' });
      }
    } catch {
      setMessage({ type: 'error', text: 'Failed to initiate Gmail connection' });
    }
    setConnecting(false);
  }

  async function handleOAuthCallback() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');

    if (!code || !state) return;

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const redirectUri = `${window.location.origin}/settings`;

    setMessage({ type: 'success', text: 'Connecting your Gmail account...' });

    const resp = await fetch(`${supabaseUrl}/functions/v1/gmail-oauth?action=callback`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
        Apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ code, redirect_uri: redirectUri, state }),
    });

    const data = await resp.json();

    if (data.success) {
      setMessage({ type: 'success', text: `Gmail account ${data.email} connected successfully!` });
      window.history.replaceState({}, '', '/settings');
      loadConnections();
    } else {
      setMessage({ type: 'error', text: data.error || 'Failed to connect Gmail account' });
    }
  }

  async function syncGmail(connectionId: string) {
    setSyncing(connectionId);
    setMessage(null);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const resp = await fetch(`${supabaseUrl}/functions/v1/gmail-sync`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          Apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({
          connection_id: connectionId,
          full_sync: false,
          auto_reply: autoReplyEnabled,
        }),
      });

      const data = await resp.json();

      if (data.success) {
        const autoInfo = data.auto_replied > 0 ? ` (${data.auto_replied} auto-replied)` : '';
        setMessage({
          type: 'success',
          text: `Sync complete: ${data.messages_added} new messages${autoInfo}`,
        });
        loadConnections();
      } else {
        setMessage({ type: 'error', text: data.error || 'Sync failed' });
      }
    } catch {
      setMessage({ type: 'error', text: 'Sync request failed' });
    }

    setSyncing(null);
  }

  async function disconnectGmail(connectionId: string) {
    if (!confirm('Are you sure you want to disconnect this Gmail account?')) return;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const resp = await fetch(`${supabaseUrl}/functions/v1/gmail-oauth?action=disconnect`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          Apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ connection_id: connectionId }),
      });

      const data = await resp.json();
      if (data.success) {
        setMessage({ type: 'success', text: 'Gmail account disconnected' });
        loadConnections();
      }
    } catch {
      setMessage({ type: 'error', text: 'Failed to disconnect' });
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('code') && params.get('state')) {
      handleOAuthCallback();
    }
  }, []);

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      <h2 className="text-xl font-bold text-slate-900">Settings</h2>

      {message && (
        <div className={`rounded-lg px-4 py-3 text-sm font-medium flex items-center gap-2 ${
          message.type === 'success' ? 'bg-emerald-50 border border-emerald-200 text-emerald-700' : 'bg-red-50 border border-red-200 text-red-700'
        }`}>
          {message.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
          {message.text}
          <button onClick={() => setMessage(null)} className="ml-auto opacity-60 hover:opacity-100">&times;</button>
        </div>
      )}

      {/* Account Section */}
      <div className="card p-5">
        <h3 className="section-title mb-4">Account</h3>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-slate-900">{user?.email}</p>
            <p className="text-xs text-slate-500 mt-0.5">Signed in</p>
          </div>
          <button onClick={signOut} className="btn-secondary text-sm">Sign Out</button>
        </div>
      </div>

      {/* Automation Settings */}
      <div className="card p-5">
        <h3 className="section-title mb-4 flex items-center gap-2">
          <Zap className="w-5 h-5 text-primary-500" />
          Automation Settings
        </h3>

        <div className="space-y-4">
          <div className="flex items-center justify-between p-4 rounded-lg bg-slate-50 border border-slate-200">
            <div>
              <p className="text-sm font-medium text-slate-900">Auto-Sync Every 2 Minutes</p>
              <p className="text-xs text-slate-500 mt-0.5">Automatically check for new link building emails</p>
            </div>
            <button
              onClick={() => setAutoSyncEnabled(!autoSyncEnabled)}
              className={`relative w-12 h-6 rounded-full transition-colors ${
                autoSyncEnabled ? 'bg-primary-600' : 'bg-slate-300'
              }`}
            >
              <span className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${
                autoSyncEnabled ? 'translate-x-6' : ''
              }`} />
            </button>
          </div>

          <div className="flex items-center justify-between p-4 rounded-lg bg-slate-50 border border-slate-200">
            <div>
              <p className="text-sm font-medium text-slate-900">Auto-Send High Confidence Replies</p>
              <p className="text-xs text-slate-500 mt-0.5">Auto-send when AI confidence {'>'}= 90% (escalate otherwise)</p>
            </div>
            <button
              onClick={() => setAutoReplyEnabled(!autoReplyEnabled)}
              className={`relative w-12 h-6 rounded-full transition-colors ${
                autoReplyEnabled ? 'bg-primary-600' : 'bg-slate-300'
              }`}
            >
              <span className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${
                autoReplyEnabled ? 'translate-x-6' : ''
              }`} />
            </button>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-slate-100">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Status</p>
              <p className="text-sm font-medium text-slate-900 flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${autoSyncEnabled ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                {autoSyncEnabled ? 'Auto-sync running every 2 minutes' : 'Auto-sync paused'}
              </p>
            </div>
            <button
              onClick={runAutoSync}
              className="btn-secondary text-xs flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              Run Now
            </button>
          </div>
        </div>
      </div>

      {/* Gmail Connections */}
      <div className="card p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="section-title">Gmail Connections</h3>
          <button
            onClick={connectGmail}
            disabled={connecting}
            className="btn-primary flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            {connecting ? 'Connecting...' : 'Connect Gmail'}
          </button>
        </div>

        <p className="text-sm text-slate-500 mb-4">
          Connect your Gmail to auto-sync link building emails and send AI-drafted replies.
        </p>

        {loading ? (
          <div className="space-y-3 animate-pulse">
            {[1, 2].map(i => <div key={i} className="h-16 bg-slate-100 rounded-lg" />)}
          </div>
        ) : connections.length === 0 ? (
          <div className="text-center py-8">
            <Mail className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <p className="text-sm text-slate-500 mb-1">No Gmail accounts connected</p>
            <p className="text-xs text-slate-400">Connect your Gmail to start syncing</p>
          </div>
        ) : (
          <div className="space-y-3">
            {connections.map(conn => (
              <div key={conn.id} className="flex items-center justify-between p-4 rounded-lg border border-slate-200 bg-slate-50/50">
                <div className="flex items-center gap-3">
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center ${
                    conn.is_active ? 'bg-emerald-100' : 'bg-slate-100'
                  }`}>
                    <Mail className={`w-4 h-4 ${conn.is_active ? 'text-emerald-600' : 'text-slate-400'}`} />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-slate-900">{conn.email}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      {conn.is_active ? (
                        <span className="text-xs text-emerald-600 font-medium">Active</span>
                      ) : (
                        <span className="text-xs text-slate-400">Inactive</span>
                      )}
                      {conn.last_sync_at && (
                        <span className="text-xs text-slate-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(conn.last_sync_at).toLocaleString()}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => syncGmail(conn.id)}
                    disabled={syncing === conn.id}
                    className="btn-secondary flex items-center gap-1.5 text-xs py-1.5 px-3"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing === conn.id ? 'animate-spin' : ''}`} />
                    {syncing === conn.id ? 'Syncing...' : 'Sync'}
                  </button>
                  <button
                    onClick={() => disconnectGmail(conn.id)}
                    className="p-1.5 rounded-md hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sync Logs */}
      {syncLogs.length > 0 && (
        <div className="card p-5">
          <h3 className="section-title mb-4">Sync History</h3>
          <div className="divide-y divide-slate-100">
            {syncLogs.map(log => (
              <div key={log.id} className="py-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {log.status === 'success' ? (
                    <CheckCircle className="w-4 h-4 text-emerald-500" />
                  ) : log.status === 'partial' ? (
                    <Clock className="w-4 h-4 text-amber-500" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-500" />
                  )}
                  <span className="text-sm text-slate-700 capitalize">{log.status}</span>
                  <span className="text-xs text-slate-400">
                    {log.messages_added} new / {log.messages_processed} total
                  </span>
                </div>
                <span className="text-xs text-slate-400">
                  {new Date(log.started_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Setup Instructions */}
      <div className="card p-5 border-l-4 border-l-primary-400">
        <h3 className="section-title mb-2">Gmail Setup Instructions</h3>
        <ol className="text-sm text-slate-600 space-y-2 list-decimal list-inside">
          <li>
            Go to{' '}
            <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer" className="text-primary-600 hover:text-primary-700 inline-flex items-center gap-1">
              Google Cloud Console <ExternalLink className="w-3 h-3" />
            </a>
          </li>
          <li>Enable Gmail API and create OAuth 2.0 credentials</li>
          <li>Add redirect URI and set <code className="bg-slate-100 px-1.5 py-0.5 rounded text-xs">GMAIL_CLIENT_ID</code> / <code className="bg-slate-100 px-1.5 py-0.5 rounded text-xs">GMAIL_CLIENT_SECRET</code> as Supabase secrets</li>
        </ol>
      </div>
    </div>
  );
}
