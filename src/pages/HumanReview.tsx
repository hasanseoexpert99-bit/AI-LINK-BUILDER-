import { useEffect, useState, useCallback } from 'react';
import { AlertTriangle, CheckCircle, XCircle, Send, Eye, Clock, Loader2, ArrowLeft, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useReviewCount } from '../lib/reviewCount';
import type { Negotiation, Message, Conversation, AiAction, Contact } from '../lib/types';
import { NEGOTIATION_STATUS_CONFIG } from '../lib/types';

interface ReviewItem {
  negotiation: Negotiation;
  conversation: Conversation;
  messages: Message[];
  aiAction: AiAction | null;
}

export default function HumanReview() {
  const { session } = useAuth();
  const { refresh: refreshCount } = useReviewCount();
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [selected, setSelected] = useState<ReviewItem | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<'approve' | 'reject' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadReviewItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: negs, error: negErr } = await supabase
        .from('negotiations')
        .select('id, type, status, confidence_score, ai_reasoning, our_url, their_url, anchor_text, price_offered, price_counter, exchange_attempt_count, created_at, updated_at, conversation_id, conversations(id, subject, gmail_thread_id, label, status, created_at, updated_at, contacts(id, name, email))')
        .or('status.eq.escalated,confidence_score.lt.60')
        .order('updated_at', { ascending: false });

      if (negErr) throw negErr;

      const { data: convs, error: convErr } = await supabase
        .from('conversations')
        .select('id, subject, gmail_thread_id, label, status, created_at, updated_at, contacts(id, name, email)')
        .eq('label', 'human_review');

      if (convErr) throw convErr;

      const allConvIds = new Set<string>();
      const allNegIds: string[] = [];
      (negs || []).forEach(n => { if (n.conversation_id) allConvIds.add(n.conversation_id); allNegIds.push(n.id); });
      (convs || []).forEach(c => allConvIds.add(c.id));

      if (allConvIds.size === 0) { setItems([]); setLoading(false); return; }

      const [msgRes, actionsRes] = await Promise.all([
        supabase.from('messages').select('*').in('conversation_id', Array.from(allConvIds)).order('created_at', { ascending: true }),
        allNegIds.length > 0
          ? supabase.from('ai_actions').select('*').in('negotiation_id', allNegIds).order('created_at', { ascending: false })
          : { data: [], error: null },
      ]);

      if (msgRes.error) throw msgRes.error;
      if (actionsRes.error) throw actionsRes.error;

      const messagesByConv = new Map<string, Message[]>();
      (msgRes.data || []).forEach(m => {
        const arr = messagesByConv.get(m.conversation_id) || [];
        arr.push(m as Message);
        messagesByConv.set(m.conversation_id, arr);
      });

      const actionsByNeg = new Map<string, AiAction>();
      (actionsRes.data || []).forEach(a => {
        if (!actionsByNeg.has(a.negotiation_id)) actionsByNeg.set(a.negotiation_id, a as AiAction);
      });

      const reviewItems: ReviewItem[] = [];

      (negs || []).forEach(neg => {
        const convData: any = Array.isArray(neg.conversations) ? neg.conversations[0] : neg.conversations;
        const contactRaw: any = convData?.contacts;
        const contact: Contact | null = contactRaw
          ? (Array.isArray(contactRaw) ? contactRaw[0] : contactRaw)
          : null;

        const conv: Conversation = {
          id: neg.conversation_id,
          subject: convData?.subject || '',
          gmail_thread_id: convData?.gmail_thread_id || null,
          label: convData?.label || 'human_review',
          status: convData?.status || 'active',
          contact_id: contact?.id || null,
          contacts: contact ? { ...contact, website_url: '', updated_at: '' } : null,
          created_at: convData?.created_at || neg.created_at,
          updated_at: convData?.updated_at || neg.updated_at,
        };

        reviewItems.push({
          negotiation: {
            id: neg.id,
            conversation_id: neg.conversation_id,
            type: neg.type || 'exchange',
            status: neg.status || 'negotiating',
            our_url: neg.our_url || '',
            their_url: neg.their_url || '',
            anchor_text: neg.anchor_text || '',
            price_offered: neg.price_offered || 0,
            price_counter: neg.price_counter || 0,
            confidence_score: neg.confidence_score || 0,
            ai_reasoning: neg.ai_reasoning || '',
            exchange_attempt_count: neg.exchange_attempt_count || 0,
            created_at: neg.created_at,
            updated_at: neg.updated_at,
          },
          conversation: conv,
          messages: messagesByConv.get(neg.conversation_id) || [],
          aiAction: actionsByNeg.get(neg.id) || null,
        });
      });

      // Add human_review conversations not already covered by a negotiation
      const existingIds = new Set(reviewItems.map(r => r.conversation.id));
      (convs || []).forEach(conv => {
        if (existingIds.has(conv.id)) return;
        const contactRaw: any = conv.contacts;
        const contact: Contact | null = contactRaw
          ? { id: contactRaw.id || '', name: contactRaw.name || '', email: contactRaw.email || '', website_url: '', created_at: '', updated_at: '' }
          : null;
        reviewItems.push({
          negotiation: {
            id: '',
            conversation_id: conv.id,
            type: 'exchange',
            status: 'negotiating',
            our_url: '', their_url: '', anchor_text: '',
            price_offered: 0, price_counter: 0,
            confidence_score: 0,
            ai_reasoning: '',
            exchange_attempt_count: 0,
            created_at: conv.created_at,
            updated_at: conv.updated_at,
          },
          conversation: {
            id: conv.id,
            subject: conv.subject,
            gmail_thread_id: conv.gmail_thread_id,
            label: conv.label,
            status: conv.status,
            contact_id: contact?.id || null,
            contacts: contact,
            created_at: conv.created_at,
            updated_at: conv.updated_at,
          },
          messages: messagesByConv.get(conv.id) || [],
          aiAction: null,
        });
      });

      setItems(reviewItems);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load review items');
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadReviewItems(); }, [loadReviewItems]);

  async function approveDraft(item: ReviewItem) {
    if (!session) return;
    if (!editDraft.trim()) { setActionError('Please write a reply before approving.'); return; }
    setActionLoading('approve');
    setActionError(null);

    try {
      if (item.aiAction?.id) {
        await supabase.from('ai_actions')
          .update({ reviewed_at: new Date().toISOString(), reviewed_by: session.user.id })
          .eq('id', item.aiAction.id);
      }

      const { data: gmailConns } = await supabase.from('gmail_connections').select('id').eq('is_active', true).limit(1);
      const gmailConnId = gmailConns?.[0]?.id;
      const replyBody = editDraft.trim();
      const lastInbound = [...item.messages].reverse().find(m => m.direction === 'inbound');

      if (gmailConnId && item.conversation.gmail_thread_id && replyBody) {
        const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/gmail-send`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': 'application/json',
            Apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          },
          body: JSON.stringify({
            action: 'send',
            connection_id: gmailConnId,
            conversation_id: item.conversation.id,
            to: item.conversation.contacts?.email || '',
            subject: item.conversation.subject,
            body: replyBody,
            thread_id: item.conversation.gmail_thread_id,
            gmail_message_id: lastInbound?.gmail_message_id,
          }),
        });
        if (!resp.ok) throw new Error(`Send failed: ${resp.status}`);
      } else {
        // No Gmail connection — save locally
        await supabase.from('messages').insert({
          user_id: session.user.id,
          conversation_id: item.conversation.id,
          direction: 'outbound',
          body: replyBody,
          is_draft: false,
          sent_at: new Date().toISOString(),
        });
      }

      await supabase.from('conversations')
        .update({ label: 'ai_negotiating', updated_at: new Date().toISOString() })
        .eq('id', item.conversation.id);

      if (item.negotiation.id) {
        await supabase.from('negotiations')
          .update({ status: 'negotiating', updated_at: new Date().toISOString() })
          .eq('id', item.negotiation.id);
      }

      await refreshCount();
      await loadReviewItems();
      setSelected(null);
      setEditDraft('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to approve');
    }
    setActionLoading(null);
  }

  async function rejectDraft(item: ReviewItem) {
    setActionLoading('reject');
    setActionError(null);

    try {
      if (item.negotiation.id) {
        await supabase.from('negotiations')
          .update({ status: 'rejected', updated_at: new Date().toISOString() })
          .eq('id', item.negotiation.id);
      }

      await supabase.from('conversations')
        .update({ label: 'deal_lost', updated_at: new Date().toISOString() })
        .eq('id', item.conversation.id);

      await refreshCount();
      await loadReviewItems();
      setSelected(null);
      setEditDraft('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to reject');
    }
    setActionLoading(null);
  }

  const confidenceColor = (s: number) => s >= 90 ? 'text-emerald-600' : s >= 60 ? 'text-amber-600' : 'text-red-600';
  const confidenceBg    = (s: number) => s >= 90 ? 'bg-emerald-100' : s >= 60 ? 'bg-amber-100'    : 'bg-red-100';

  if (loading) return <div className="p-6 animate-pulse"><div className="card h-96" /></div>;

  if (error) {
    return (
      <div className="p-6">
        <div className="card p-8 text-center">
          <AlertTriangle className="w-10 h-10 text-red-500 mx-auto mb-3" />
          <p className="text-sm text-slate-600 mb-4">{error}</p>
          <button onClick={loadReviewItems} className="btn-primary">Retry</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-4rem)]">
      {/* List panel */}
      <div className={`w-full lg:w-96 border-r border-slate-200 flex flex-col ${selected ? 'hidden lg:flex' : ''}`}>
        <div className="px-4 py-3 border-b border-slate-100 bg-amber-50/50 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <span className="text-sm font-semibold text-amber-800">{items.length} items need review</span>
            </div>
            <p className="text-xs text-amber-600 mt-0.5">Low confidence or escalated items</p>
          </div>
          <button onClick={loadReviewItems} className="p-1 rounded hover:bg-amber-100 transition-colors" title="Refresh">
            <RefreshCw className="w-4 h-4 text-amber-600" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-thin divide-y divide-slate-100">
          {items.length === 0 ? (
            <div className="px-5 py-16 text-center">
              <CheckCircle className="w-10 h-10 text-emerald-400 mx-auto mb-2" />
              <p className="text-sm text-slate-500">All clear! No items need review.</p>
            </div>
          ) : items.map(item => (
            <button
              key={item.negotiation.id || item.conversation.id}
              onClick={() => { setSelected(item); setEditDraft(''); setActionError(null); }}
              className={`w-full px-4 py-3.5 text-left hover:bg-slate-50 transition-colors ${
                selected?.conversation.id === item.conversation.id ? 'bg-amber-50 border-l-2 border-l-amber-500' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-1">
                <span className="text-sm font-semibold text-slate-900 truncate">
                  {item.conversation.contacts?.name || item.conversation.contacts?.email || 'Unknown'}
                </span>
                <div className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold flex-shrink-0 ${confidenceBg(item.negotiation.confidence_score)} ${confidenceColor(item.negotiation.confidence_score)}`}>
                  <Eye className="w-3 h-3" />
                  {item.negotiation.confidence_score}%
                </div>
              </div>
              <p className="text-sm text-slate-600 line-clamp-1">{item.conversation.subject}</p>
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-xs text-slate-400 capitalize">{item.negotiation.type} deal</span>
                <span className={NEGOTIATION_STATUS_CONFIG[item.negotiation.status]?.color || 'text-slate-500'}>
                  {NEGOTIATION_STATUS_CONFIG[item.negotiation.status]?.label || item.negotiation.status}
                </span>
                {item.negotiation.exchange_attempt_count > 0 && (
                  <span className="text-xs text-primary-600 font-medium">
                    {item.negotiation.exchange_attempt_count}/3 exchange tries
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Detail panel */}
      <div className={`flex-1 overflow-y-auto scrollbar-thin ${!selected ? 'hidden lg:flex items-center justify-center' : ''}`}>
        {!selected ? (
          <p className="text-sm text-slate-400">Select an item to review</p>
        ) : (
          <div className="p-6 space-y-5 max-w-3xl mx-auto">
            <button onClick={() => setSelected(null)} className="lg:hidden flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900">
              <ArrowLeft className="w-4 h-4" /> Back
            </button>

            {/* AI Reasoning */}
            <div className="card p-5 border-l-4 border-l-amber-400">
              <div className="flex items-center gap-2 mb-2">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                <h4 className="text-sm font-semibold text-slate-900">AI Reasoning</h4>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                {selected.negotiation.ai_reasoning || 'No reasoning provided. Review the thread and compose a reply.'}
              </p>
              {selected.aiAction && (
                <div className="mt-3 pt-3 border-t border-slate-100 space-y-1">
                  <p className="text-xs text-slate-500">
                    <span className="font-medium">Intent:</span> {selected.aiAction.intent_type || 'Unknown'}
                  </p>
                  <p className="text-xs text-slate-500">
                    <span className="font-medium">Confidence:</span> {selected.aiAction.confidence}% —{' '}
                    {selected.aiAction.confidence >= 90 ? 'Auto-send threshold'
                      : selected.aiAction.confidence >= 60 ? 'Review recommended'
                      : 'Escalation required'}
                  </p>
                  <p className="text-xs text-slate-500">
                    <span className="font-medium">Exchange pushes:</span> {selected.negotiation.exchange_attempt_count}/3
                    {selected.negotiation.exchange_attempt_count < 3 && (
                      <span className="text-primary-600 ml-1">(still pushing for exchange)</span>
                    )}
                    {selected.negotiation.exchange_attempt_count >= 3 && (
                      <span className="text-amber-600 ml-1">(may pivot to paid)</span>
                    )}
                  </p>
                </div>
              )}
            </div>

            {/* Thread */}
            <div className="card">
              <div className="px-5 py-3 border-b border-slate-100">
                <h4 className="text-sm font-semibold text-slate-900">Email Thread</h4>
              </div>
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto scrollbar-thin">
                {selected.messages.length === 0 ? (
                  <div className="px-5 py-8 text-center text-slate-400 text-sm">No messages</div>
                ) : selected.messages.map(msg => (
                  <div key={msg.id} className="px-5 py-3">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-semibold text-slate-700">
                        {msg.direction === 'outbound' ? 'You' : 'Them'}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {new Date(msg.created_at).toLocaleString()}
                      </span>
                      {msg.is_draft && (
                        <span className="text-[10px] font-semibold bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">DRAFT</span>
                      )}
                    </div>
                    <p className="text-sm text-slate-600 whitespace-pre-wrap">{msg.body}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Reply editor */}
            <div className="card p-5">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-sm font-semibold text-slate-900">Edit & Send Reply</h4>
                <div className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span className="text-xs text-slate-400">
                    Confidence: <span className={confidenceColor(selected.negotiation.confidence_score)}>
                      {selected.negotiation.confidence_score}%
                    </span>
                  </span>
                </div>
              </div>

              {actionError && (
                <div className="mb-3 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {actionError}
                </div>
              )}

              <textarea
                value={editDraft}
                onChange={e => setEditDraft(e.target.value)}
                placeholder="Compose your reply…"
                rows={7}
                className="input-field resize-none"
              />

              <div className="flex items-center justify-between mt-4">
                <p className="text-xs text-slate-400">
                  {editDraft.trim() ? `${editDraft.trim().length} chars` : 'Write a reply to enable Send'}
                </p>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => rejectDraft(selected)}
                    disabled={actionLoading !== null}
                    className="btn-danger flex items-center gap-2 disabled:opacity-50"
                  >
                    {actionLoading === 'reject' ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />}
                    Reject
                  </button>
                  <button
                    onClick={() => approveDraft(selected)}
                    disabled={actionLoading !== null || !editDraft.trim()}
                    className="btn-success flex items-center gap-2 disabled:opacity-50"
                  >
                    {actionLoading === 'approve' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    Approve & Send
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
