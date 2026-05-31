import { useEffect, useState, useCallback } from 'react';
import { TrendingUp, MessageSquare, AlertTriangle, CheckCircle, DollarSign, Users, ArrowLeftRight, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Conversation, Negotiation } from '../lib/types';
import { LABEL_CONFIG, NEGOTIATION_STATUS_CONFIG, formatPrice } from '../lib/types';

interface DashboardStats {
  activeConversations: number;
  aiNegotiating: number;
  humanReview: number;
  dealsWon: number;
  dealsLost: number;
  dealPaid: number;
  totalContacts: number;
  successRate: number;
}

export default function Dashboard() {
  const [stats, setStats] = useState<DashboardStats>({
    activeConversations: 0, aiNegotiating: 0, humanReview: 0,
    dealsWon: 0, dealsLost: 0, dealPaid: 0, totalContacts: 0, successRate: 0,
  });
  const [recentConversations, setRecentConversations] = useState<Conversation[]>([]);
  const [recentNegotiations, setRecentNegotiations] = useState<Negotiation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Use count queries for accurate totals — not capped by row fetch limit
      const [
        { count: totalConvs },
        { count: aiNeg },
        { count: humanRev },
        { count: won },
        { count: lost },
        { count: paid },
        { count: active },
        { count: contacts },
        convRes,
        negRes,
      ] = await Promise.all([
        supabase.from('conversations').select('*', { count: 'exact', head: true }),
        supabase.from('conversations').select('*', { count: 'exact', head: true }).eq('label', 'ai_negotiating'),
        supabase.from('conversations').select('*', { count: 'exact', head: true }).eq('label', 'human_review'),
        supabase.from('conversations').select('*', { count: 'exact', head: true }).eq('label', 'deal_won'),
        supabase.from('conversations').select('*', { count: 'exact', head: true }).eq('label', 'deal_lost'),
        supabase.from('conversations').select('*', { count: 'exact', head: true }).eq('label', 'deal_paid'),
        supabase.from('conversations').select('*', { count: 'exact', head: true }).eq('status', 'active'),
        supabase.from('contacts').select('*', { count: 'exact', head: true }),
        supabase.from('conversations').select('*, contacts(*)').order('updated_at', { ascending: false }).limit(10),
        supabase.from('negotiations').select('*, conversations(*)').order('updated_at', { ascending: false }).limit(10),
      ]);

      if (convRes.error) throw convRes.error;
      if (negRes.error) throw negRes.error;

      const dealsWon = won ?? 0;
      const dealPaid = paid ?? 0;
      const dealsLost = lost ?? 0;
      const totalDeals = dealsWon + dealPaid + dealsLost;

      setStats({
        activeConversations: active ?? 0,
        aiNegotiating: aiNeg ?? 0,
        humanReview: humanRev ?? 0,
        dealsWon,
        dealsLost,
        dealPaid,
        totalContacts: contacts ?? 0,
        successRate: totalDeals > 0 ? Math.round((dealsWon + dealPaid) / totalDeals * 100) : 0,
      });
      setRecentConversations((convRes.data || []) as Conversation[]);
      setRecentNegotiations((negRes.data || []) as Negotiation[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadDashboard(); }, [loadDashboard]);

  if (loading) {
    return (
      <div className="p-6 space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => <div key={i} className="card p-6 h-32" />)}
        </div>
        <div className="card p-6 h-96" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6">
        <div className="card p-8 text-center">
          <AlertTriangle className="w-10 h-10 text-red-500 mx-auto mb-3" />
          <p className="text-sm text-slate-600 mb-4">{error}</p>
          <button onClick={loadDashboard} className="btn-primary">Retry</button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Refresh */}
      <div className="flex justify-end">
        <button onClick={loadDashboard} className="btn-secondary flex items-center gap-2 text-xs">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* Main KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard icon={MessageSquare} iconBg="bg-primary-100" iconColor="text-primary-600"
          label="Active Conversations" value={stats.activeConversations} />
        <StatCard icon={CheckCircle} iconBg="bg-emerald-100" iconColor="text-emerald-600"
          label="Deals Won" value={stats.dealsWon + stats.dealPaid} />
        <StatCard icon={AlertTriangle} iconBg="bg-amber-100" iconColor="text-amber-600"
          label="Need Review" value={stats.humanReview} />
        <StatCard icon={TrendingUp} iconBg="bg-slate-100" iconColor="text-slate-600"
          label="Success Rate" value={`${stats.successRate}%`} />
      </div>

      {/* Mini stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <MiniStat label="AI Negotiating" value={stats.aiNegotiating} color="primary" />
        <MiniStat label="Human Review"   value={stats.humanReview}   color="amber"   />
        <MiniStat label="Deal Won"       value={stats.dealsWon}      color="emerald" />
        <MiniStat label="Deal Paid"      value={stats.dealPaid}      color="primary" />
        <MiniStat label="Deal Lost"      value={stats.dealsLost}     color="red"     />
      </div>

      {/* Detail panels */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Conversations */}
        <div className="lg:col-span-2 card">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="section-title">Recent Conversations</h3>
            <span className="text-sm text-slate-500">{stats.activeConversations} active</span>
          </div>
          <div className="divide-y divide-slate-100">
            {recentConversations.length === 0 ? (
              <div className="px-5 py-12 text-center text-slate-400 text-sm">
                No conversations yet. Connect Gmail to start syncing.
              </div>
            ) : recentConversations.map(conv => (
              <div key={conv.id} className="px-5 py-3.5 hover:bg-slate-50 transition-colors">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-medium text-slate-900">
                    {conv.contacts?.name || conv.contacts?.email || 'Unknown'}
                  </span>
                  <span className={LABEL_CONFIG[conv.label].color}>{LABEL_CONFIG[conv.label].label}</span>
                </div>
                <p className="text-sm text-slate-500 line-clamp-1">{conv.subject}</p>
                <p className="text-xs text-slate-400 mt-1">{new Date(conv.updated_at).toLocaleDateString()}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Deals */}
        <div className="card">
          <div className="px-5 py-4 border-b border-slate-100">
            <h3 className="section-title">Recent Deals</h3>
          </div>
          <div className="divide-y divide-slate-100">
            {recentNegotiations.length === 0 ? (
              <div className="px-5 py-12 text-center text-slate-400 text-sm">No deals yet</div>
            ) : recentNegotiations.map(neg => (
              <div key={neg.id} className="px-5 py-3.5">
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    {neg.type === 'exchange'
                      ? <ArrowLeftRight className="w-4 h-4 text-primary-500" />
                      : <DollarSign className="w-4 h-4 text-emerald-500" />}
                    <span className="text-sm font-medium text-slate-900 capitalize">{neg.type}</span>
                  </div>
                  <span className={NEGOTIATION_STATUS_CONFIG[neg.status].color}>
                    {NEGOTIATION_STATUS_CONFIG[neg.status].label}
                  </span>
                </div>
                {neg.type === 'paid' && (neg.price_offered > 0 || neg.price_counter > 0) && (
                  <p className="text-xs text-slate-500 mb-1">
                    {neg.price_counter > 0 ? `Counter: ${formatPrice(neg.price_counter)}` : `Offered: ${formatPrice(neg.price_offered)}`}
                  </p>
                )}
                {/* Exchange attempt tracker */}
                {neg.type === 'exchange' && (
                  <p className="text-xs text-slate-400 mb-1">
                    Exchange pushes: {neg.exchange_attempt_count ?? 0}/3
                  </p>
                )}
                <div className="flex items-center gap-1.5 mt-1">
                  <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${
                      neg.confidence_score >= 90 ? 'bg-emerald-500' :
                      neg.confidence_score >= 60 ? 'bg-amber-500' : 'bg-red-500'
                    }`} style={{ width: `${neg.confidence_score}%` }} />
                  </div>
                  <span className="text-xs text-slate-400">{neg.confidence_score}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Contact count footer */}
      <div className="card p-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center">
          <Users className="w-5 h-5 text-slate-500" />
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-900">{stats.totalContacts} Total Contacts</p>
          <p className="text-xs text-slate-500">Across all link-building campaigns</p>
        </div>
      </div>
    </div>
  );
}

function StatCard({ icon: Icon, iconBg, iconColor, label, value }: {
  icon: typeof MessageSquare; iconBg: string; iconColor: string; label: string; value: number | string;
}) {
  return (
    <div className="stat-card">
      <div className={`w-10 h-10 rounded-lg ${iconBg} flex items-center justify-center`}>
        <Icon className={`w-5 h-5 ${iconColor}`} />
      </div>
      <div className="mt-3">
        <p className="text-2xl font-bold text-slate-900">{value}</p>
        <p className="text-sm text-slate-500 mt-0.5">{label}</p>
      </div>
    </div>
  );
}

function MiniStat({ label, value, color }: { label: string; value: number; color: string }) {
  const colorMap: Record<string, string> = {
    primary: 'bg-primary-50 border-primary-200 text-primary-700',
    amber:   'bg-amber-50 border-amber-200 text-amber-700',
    emerald: 'bg-emerald-50 border-emerald-200 text-emerald-700',
    red:     'bg-red-50 border-red-200 text-red-700',
  };
  return (
    <div className={`rounded-lg border p-3 text-center ${colorMap[color] ?? colorMap.primary}`}>
      <p className="text-xl font-bold">{value}</p>
      <p className="text-xs mt-0.5 font-medium opacity-80">{label}</p>
    </div>
  );
}
