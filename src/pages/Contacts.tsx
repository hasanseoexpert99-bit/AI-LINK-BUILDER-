import { useEffect, useState } from 'react';
import { Globe, Search, Import as SortAsc, ExternalLink } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Contact, Website } from '../lib/types';
import { TIER_CONFIG } from '../lib/types';

interface ContactWithWebsite extends Contact {
  websites: Website[];
}

export default function Contacts() {
  const [contacts, setContacts] = useState<ContactWithWebsite[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<string>('all');

  useEffect(() => {
    loadContacts();
  }, []);

  async function loadContacts() {
    setLoading(true);
    const { data } = await supabase
      .from('contacts')
      .select('*, websites(*)')
      .order('created_at', { ascending: false });
    setContacts((data || []) as ContactWithWebsite[]);
    setLoading(false);
  }

  const filtered = contacts.filter(c => {
    const matchesSearch = !search ||
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.email.toLowerCase().includes(search.toLowerCase()) ||
      c.website_url.toLowerCase().includes(search.toLowerCase());

    const matchesTier = tierFilter === 'all' ||
      c.websites?.some(w => w.tier === tierFilter);

    return matchesSearch && matchesTier;
  });

  if (loading) {
    return <div className="p-6 animate-pulse"><div className="card h-96" /></div>;
  }

  return (
    <div className="p-6 space-y-4">
      {/* Header Controls */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search contacts by name, email, or website..."
            className="input-field pl-9"
          />
        </div>
        <div className="flex items-center gap-2">
          <SortAsc className="w-4 h-4 text-slate-400" />
          <div className="flex gap-1.5">
            {['all', 'A', 'B', 'C', 'reject'].map(tier => (
              <button
                key={tier}
                onClick={() => setTierFilter(tier)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  tierFilter === tier
                    ? 'bg-primary-100 text-primary-700'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tier === 'all' ? 'All' : `Tier ${tier}`}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Contact Cards */}
      {filtered.length === 0 ? (
        <div className="card p-16 text-center text-slate-400 text-sm">No contacts found</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(contact => {
            const website = contact.websites?.[0];
            const tierInfo = website ? TIER_CONFIG[website.tier] : null;

            return (
              <div key={contact.id} className="card-hover p-5">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center">
                      <Globe className="w-5 h-5 text-slate-500" />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">
                        {contact.name || 'Unnamed'}
                      </h4>
                      <p className="text-xs text-slate-500">{contact.email}</p>
                    </div>
                  </div>
                  {tierInfo && (
                    <span className={`${tierInfo.bg} ${tierInfo.color} px-2 py-0.5 rounded-md text-xs font-semibold`}>
                      {tierInfo.label}
                    </span>
                  )}
                </div>

                {contact.website_url && (
                  <a
                    href={contact.website_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 text-xs text-primary-600 hover:text-primary-700 mb-3"
                  >
                    {contact.website_url}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}

                {website && (
                  <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-100">
                    <Metric label="DR" value={website.domain_rating} />
                    <Metric label="Traffic" value={formatNumber(website.traffic)} />
                    <Metric label="Spam" value={`${website.spam_score}%`} />
                    <Metric label="Backlinks" value={formatNumber(website.backlinks_count)} />
                    <Metric label="Score" value={website.score} />
                    <Metric label="Niche" value={website.niche || '-'} />
                  </div>
                )}

                {!website && (
                  <p className="text-xs text-slate-400 pt-3 border-t border-slate-100">
                    No website data available
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="text-center">
      <p className="text-sm font-semibold text-slate-900">{value}</p>
      <p className="text-[10px] text-slate-400 uppercase tracking-wider">{label}</p>
    </div>
  );
}

function formatNumber(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return n.toString();
}
