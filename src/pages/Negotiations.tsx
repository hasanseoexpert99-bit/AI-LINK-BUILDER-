import { useEffect, useState, useCallback } from 'react';
import { DollarSign, ArrowLeftRight, Filter, TrendingUp, AlertTriangle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Negotiation, Conversation } from '../lib/types';
import { NEGOTIATION_STATUS_CONFIG, formatPrice } from '../lib/types';

type StatusFilter = 'all' | Negotiation['status'];
type TypeFilter   = 'all' | Negotiation['type'];

export default function Negotiations() {
  const [negotiations, setNegotiations] = useState<Negotiation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [typeFilter,   setTypeFilter]   = useState<TypeFilter>('all');

  const loadNegotiations = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('negotiations')
      .select('*, conversations(*, contacts(*))')
      .order('updated_at', { ascending: false });
    if (err) { setError(err.message); } else { setNegotiations((data || []) as Negotiation[]); }
    setLoading(false);
  }, []);

  useEffect(() => { loadNegotiations(); }, [loadNegotiations]);

  const filtered = negotiations.filter(n => {
    const matchStatus = statusFilter === 'all' || n.status === statusFilter;
    const matchType   = typeFilter   === 'all' || n.type   === typeFilter;
    return matchStatus && matchType;
  });

  const accepted      = negotiations.filter(n => n.status === 'accepted');
  const exchangeWon   = accepted.filter(n => n.type === 'exchange').length;
  const paidWon       = accepted.filter(n => n.type === 'paid');
  const totalPaidValue = paidWon.reduce((s, n) => s + Math.max(n.price_offered, n.price_counter), 0);

  const statusFilters: { value: StatusFilter; label: string }[] = [
    { value: 'all',          label: 'All Status'  },
    { value: 'proposing',    label: 'Proposing'   },
    { value: 'negotiating',  label: 'Negotiating' },
    { value: 'accepted',     label: 'Accepted'    },
    { value: 'rejected',     label: 'Rejected'    },
    { value: 'escalated',    label: 'Escalated'   },
  ];

  const typeFilters: { value: TypeFilter; label: string }[] = [
    { value: 'all',      label: 'All Types' },
    { value: 'exchange', label: 'Exchange'  },
    { value: 'paid',     label: 'Paid'      },
  ];

  if (loading) return <div className="p-6 animate-pulse"><div className="card h-96" /></div>;

  if (error) {
    return (
      <div className="p-6">
        <div className="card p-8 text-center">
          <AlertTriangle className="w-10 h-10 text-red-500 mx-auto mb-3" />
          <p className="text-sm text-slate-600 mb-4">{error}</p>
          <button onClick={loadNegotiations} className="btn-primary">Retry</button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat-card">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-100 flex items-center justify-center">
              <TrendingUp className="w-5 h-5 text-emerald-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-900">{accepted.length}</p>
              <p className="text-sm text-slate-500">Deals Accepted</p>
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary-100 flex items-center justify-center">
              <ArrowLeftRight className="w-5 h-5 text-primary-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-900">{exchangeWon}</p>
              <p className="text-sm text-slate-500">Link Exchanges</p>
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-100 flex items-center justify-center">
              <DollarSign className="w-5 h-5 text-amber-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-900">{formatPrice(totalPaidValue)}</p>
              <p className="text-sm text-slate-500">Paid Deal Value</p>
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <Filter className="w-4 h-4 text-slate-400" />
        <div className="flex flex-wrap gap-1.5">
          {statusFilters.map(f => (
            <button key={f.value} onClick={() => setStatusFilter(f.value)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                statusFilter === f.value ? 'bg-primary-100 text-primary-700' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="w-px h-6 bg-slate-200" />
        <div className="flex gap-1.5">
          {typeFilters.map(f => (
            <button key={f.value} onClick={() => setTypeFilter(f.value)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                typeFilter === f.value ? 'bg-primary-100 text-primary-700' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[700px]">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              {['Contact', 'Type', 'Exchange Attempts', 'Status', 'Price', 'Confidence', 'Updated'].map(h => (
                <th key={h} className="px-5 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-12 text-center text-slate-400 text-sm">No negotiations found</td>
              </tr>
            ) : filtered.map(neg => {
              const conv = neg.conversations as Conversation | undefined;
              const maxPrice = Math.max(neg.price_offered, neg.price_counter);
              return (
                <tr key={neg.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-5 py-3.5">
                    <p className="text-sm font-medium text-slate-900">{conv?.contacts?.name || 'Unknown'}</p>
                    <p className="text-xs text-slate-500">{conv?.contacts?.email}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-1.5">
                      {neg.type === 'exchange'
                        ? <ArrowLeftRight className="w-3.5 h-3.5 text-primary-500" />
                        : <DollarSign className="w-3.5 h-3.5 text-amber-500" />}
                      <span className="text-sm text-slate-700 capitalize">{neg.type}</span>
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3].map(i => (
                        <div key={i} className={`w-2.5 h-2.5 rounded-full ${
                          i <= (neg.exchange_attempt_count ?? 0) ? 'bg-primary-500' : 'bg-slate-200'
                        }`} />
                      ))}
                      <span className="text-xs text-slate-500 ml-1">{neg.exchange_attempt_count ?? 0}/3</span>
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <span className={NEGOTIATION_STATUS_CONFIG[neg.status].color}>
                      {NEGOTIATION_STATUS_CONFIG[neg.status].label}
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    {maxPrice > 0 ? (
                      <div>
                        <p className="text-sm font-medium text-slate-900">{formatPrice(maxPrice)}</p>
                        {neg.price_counter > 0 && neg.price_counter !== neg.price_offered && (
                          <p className="text-xs text-amber-600">{formatPrice(neg.price_counter)} counter</p>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">Free exchange</span>
                    )}
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full ${
                          neg.confidence_score >= 90 ? 'bg-emerald-500' :
                          neg.confidence_score >= 60 ? 'bg-amber-500' : 'bg-red-500'
                        }`} style={{ width: `${neg.confidence_score}%` }} />
                      </div>
                      <span className={`text-xs font-medium ${
                        neg.confidence_score >= 90 ? 'text-emerald-600' :
                        neg.confidence_score >= 60 ? 'text-amber-600' : 'text-red-600'
                      }`}>{neg.confidence_score}%</span>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-500">
                    {new Date(neg.updated_at).toLocaleDateString()}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
