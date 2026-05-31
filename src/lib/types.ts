// ─── Core entities ────────────────────────────────────────────────────────────

export interface Contact {
  id: string;
  email: string;
  name: string;
  website_url: string;
  created_at: string;
  updated_at: string;
}

export interface Website {
  id: string;
  url: string;
  domain_rating: number;
  traffic: number;
  niche: string;
  spam_score: number;
  backlinks_count: number;
  tier: 'A' | 'B' | 'C' | 'reject';
  score: number;
  contact_id: string | null;
  created_at: string;
}

export interface Conversation {
  id: string;
  contact_id: string | null;
  subject: string;
  gmail_thread_id: string | null;
  label: 'ai_negotiating' | 'human_review' | 'deal_won' | 'deal_lost' | 'deal_paid';
  status: 'active' | 'paused' | 'completed';
  created_at: string;
  updated_at: string;
  contacts?: Contact | null;
}

export interface Message {
  id: string;
  conversation_id: string;
  direction: 'inbound' | 'outbound';
  body: string;
  gmail_message_id: string;
  is_draft: boolean;
  sent_at: string | null;
  created_at: string;
}

export interface Negotiation {
  id: string;
  conversation_id: string;
  type: 'exchange' | 'paid';
  status: 'proposing' | 'negotiating' | 'accepted' | 'rejected' | 'escalated';
  our_url: string;
  their_url: string;
  anchor_text: string;
  price_offered: number;   // cents
  price_counter: number;   // cents
  confidence_score: number;
  ai_reasoning: string;
  exchange_attempt_count: number;
  created_at: string;
  updated_at: string;
  conversations?: Conversation;
}

export interface AiAction {
  id: string;
  negotiation_id: string;
  action_type: 'intent_detected' | 'draft_created' | 'auto_sent' | 'escalated' | 'scored';
  intent_type: string;
  confidence: number;
  reasoning: string;
  payload: Record<string, unknown>;
  requires_review: boolean;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export type Page = 'dashboard' | 'conversations' | 'contacts' | 'review' | 'negotiations' | 'settings';

// ─── UI config maps ───────────────────────────────────────────────────────────

export const LABEL_CONFIG: Record<Conversation['label'], { label: string; color: string }> = {
  ai_negotiating: { label: 'AI Negotiating', color: 'badge-primary' },
  human_review:   { label: 'Human Review',   color: 'badge-warning' },
  deal_won:       { label: 'Deal Won',        color: 'badge-success' },
  deal_lost:      { label: 'Deal Lost',       color: 'badge-danger' },
  deal_paid:      { label: 'Deal Paid',       color: 'badge-primary' },
};

export const TIER_CONFIG: Record<Website['tier'], { label: string; color: string; bg: string }> = {
  A:      { label: 'Tier A', color: 'text-emerald-700', bg: 'bg-emerald-100' },
  B:      { label: 'Tier B', color: 'text-primary-700', bg: 'bg-primary-100' },
  C:      { label: 'Tier C', color: 'text-amber-700',   bg: 'bg-amber-100'   },
  reject: { label: 'Reject', color: 'text-red-700',     bg: 'bg-red-100'     },
};

export const NEGOTIATION_STATUS_CONFIG: Record<Negotiation['status'], { label: string; color: string }> = {
  proposing:   { label: 'Proposing',   color: 'badge-primary' },
  negotiating: { label: 'Negotiating', color: 'badge-warning'  },
  accepted:    { label: 'Accepted',    color: 'badge-success'  },
  rejected:    { label: 'Rejected',    color: 'badge-danger'   },
  escalated:   { label: 'Escalated',   color: 'badge-warning'  },
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Format cents as "$X" or "$X.XX" */
export function formatPrice(cents: number): string {
  if (!cents) return '$0';
  const dollars = cents / 100;
  return dollars % 1 === 0
    ? `$${dollars.toLocaleString()}`
    : `$${dollars.toFixed(2)}`;
}

export function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`;
  return n.toString();
}
