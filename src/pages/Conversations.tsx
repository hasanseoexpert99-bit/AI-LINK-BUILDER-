import { useEffect, useState, useCallback, useRef } from 'react';
import { Filter, MailOpen, ArrowLeft, Send, Sparkles, Loader2, AlertTriangle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import type { Conversation, Message } from '../lib/types';
import { LABEL_CONFIG } from '../lib/types';

type LabelFilter = 'all' | Conversation['label'];

export default function Conversations() {
  const { session } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected]           = useState<Conversation | null>(null);
  const [messages,  setMessages]           = useState<Message[]>([]);
  const [filter,    setFilter]             = useState<LabelFilter>('all');
  const [loading,   setLoading]            = useState(true);
  const [error,     setError]              = useState<string | null>(null);
  const [replyText, setReplyText]          = useState('');
  const [sending,   setSending]            = useState(false);
  const [sendError, setSendError]          = useState<string | null>(null);
  const [aiGenerating, setAiGenerating]   = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const loadConversations = useCallback(async () => {
    setLoading(true);
    setError(null);
    let query = supabase.from('conversations').select('*, contacts(*)').order('updated_at', { ascending: false });
    if (filter !== 'all') query = query.eq('label', filter);
    const { data, error: err } = await query;
    if (err) setError(err.message);
    else setConversations((data || []) as Conversation[]);
    setLoading(false);
  }, [filter]);

  useEffect(() => { loadConversations(); }, [loadConversations]);

  // Auto-scroll messages
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  async function selectConversation(conv: Conversation) {
    setSelected(conv);
    setReplyText('');
    setSendError(null);
    const { data } = await supabase
      .from('messages').select('*').eq('conversation_id', conv.id).order('created_at', { ascending: true });
    setMessages((data || []) as Message[]);
  }

  async function generateAiReply() {
    if (!selected || !session) return;
    setAiGenerating(true);

    try {
      const lastInbound = [...messages].reverse().find(m => m.direction === 'inbound');
      if (!lastInbound) { setAiGenerating(false); return; }

      const { data: negs } = await supabase
        .from('negotiations').select('*').eq('conversation_id', selected.id).order('updated_at', { ascending: false }).limit(1);
      const neg = negs?.[0];

      // Build conversation history for Gemini
      const history = messages.slice(-8).map(m => ({
        role: (m.direction === 'outbound' ? 'model' : 'user') as 'user' | 'model',
        parts: [{ text: m.body }],
      }));

      const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-negotiate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          Apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({
          message: lastInbound.body,
          conversation_id: selected.id,
          contact_name: selected.contacts?.name || selected.contacts?.email || 'there',
          contact_email: selected.contacts?.email || '',
          current_type: neg?.type || 'exchange',
          price_offered: neg?.price_offered || 0,
          our_url: neg?.our_url || '',
          their_url: neg?.their_url || '',
          exchange_attempt_count: neg?.exchange_attempt_count || 0,
          conversation_history: history,
        }),
      });

      if (!resp.ok) throw new Error(`AI service error: ${resp.status}`);
      const data = await resp.json();
      if (data.suggested_reply) setReplyText(data.suggested_reply);
      else if (data.error) throw new Error(data.error);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'AI generation failed');
    }
    setAiGenerating(false);
  }

  async function sendReply() {
    if (!selected || !replyText.trim() || !session) return;
    setSending(true);
    setSendError(null);

    try {
      const { data: gmailConns } = await supabase.from('gmail_connections').select('id').eq('is_active', true).limit(1);
      const gmailConnId = gmailConns?.[0]?.id;

      if (gmailConnId && selected.gmail_thread_id) {
        const lastInbound = [...messages].reverse().find(m => m.direction === 'inbound');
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
            conversation_id: selected.id,
            to: selected.contacts?.email || '',
            subject: selected.subject,
            body: replyText,
            thread_id: selected.gmail_thread_id,
            gmail_message_id: lastInbound?.gmail_message_id,
          }),
        });
        if (!resp.ok) throw new Error(`Gmail send failed: ${resp.status}`);
      } else {
        await supabase.from('messages').insert({
          user_id: session.user.id,
          conversation_id: selected.id,
          direction: 'outbound',
          body: replyText,
          is_draft: false,
          sent_at: new Date().toISOString(),
        });
      }

      const { data } = await supabase.from('messages').select('*').eq('conversation_id', selected.id).order('created_at', { ascending: true });
      setMessages((data || []) as Message[]);
      setReplyText('');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Failed to send');
    }
    setSending(false);
  }

  const labels: { value: LabelFilter; label: string }[] = [
    { value: 'all',           label: 'All'           },
    { value: 'ai_negotiating',label: 'AI Negotiating'},
    { value: 'human_review',  label: 'Human Review'  },
    { value: 'deal_won',      label: 'Deal Won'      },
    { value: 'deal_paid',     label: 'Deal Paid'     },
    { value: 'deal_lost',     label: 'Deal Lost'     },
  ];

  if (loading) return <div className="p-6 animate-pulse"><div className="card h-96" /></div>;

  if (error) {
    return (
      <div className="p-6">
        <div className="card p-8 text-center">
          <AlertTriangle className="w-10 h-10 text-red-500 mx-auto mb-3" />
          <p className="text-sm text-slate-600 mb-4">{error}</p>
          <button onClick={loadConversations} className="btn-primary">Retry</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-4rem)]">
      {/* List */}
      <div className={`w-full lg:w-96 border-r border-slate-200 flex flex-col ${selected ? 'hidden lg:flex' : ''}`}>
        <div className="px-4 py-3 border-b border-slate-100">
          <div className="flex items-center gap-2 mb-3">
            <Filter className="w-4 h-4 text-slate-400" />
            <span className="text-xs font-medium text-slate-500 uppercase tracking-wider">Filter</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {labels.map(l => (
              <button key={l.value} onClick={() => setFilter(l.value)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  filter === l.value ? 'bg-primary-100 text-primary-700' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}>
                {l.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-thin divide-y divide-slate-100">
          {conversations.length === 0 ? (
            <div className="px-5 py-16 text-center text-slate-400 text-sm">No conversations found</div>
          ) : conversations.map(conv => (
            <button key={conv.id} onClick={() => selectConversation(conv)}
              className={`w-full px-4 py-3.5 text-left hover:bg-slate-50 transition-colors ${
                selected?.id === conv.id ? 'bg-primary-50 border-l-2 border-l-primary-500' : ''
              }`}>
              <div className="flex items-start justify-between gap-2 mb-1">
                <span className="text-sm font-semibold text-slate-900 truncate">
                  {conv.contacts?.name || conv.contacts?.email || 'Unknown'}
                </span>
                <span className={LABEL_CONFIG[conv.label].color + ' flex-shrink-0'}>
                  {LABEL_CONFIG[conv.label].label}
                </span>
              </div>
              <p className="text-sm text-slate-700 font-medium line-clamp-1">{conv.subject}</p>
              <p className="text-xs text-slate-400 mt-1">{new Date(conv.updated_at).toLocaleDateString()}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Thread */}
      <div className={`flex-1 flex flex-col ${!selected ? 'hidden lg:flex' : ''}`}>
        {!selected ? (
          <div className="flex-1 flex items-center justify-center text-slate-400">
            <div className="text-center">
              <MailOpen className="w-12 h-12 mx-auto mb-3 text-slate-300" />
              <p className="text-sm">Select a conversation to view messages</p>
            </div>
          </div>
        ) : (
          <>
            {/* Thread header */}
            <div className="px-6 py-4 border-b border-slate-200 bg-white flex items-center gap-3">
              <button onClick={() => setSelected(null)} className="lg:hidden p-1 rounded hover:bg-slate-100">
                <ArrowLeft className="w-5 h-5 text-slate-500" />
              </button>
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-semibold text-slate-900 truncate">{selected.subject}</h3>
                <p className="text-sm text-slate-500">with {selected.contacts?.name || selected.contacts?.email}</p>
              </div>
              <span className={LABEL_CONFIG[selected.label].color}>{LABEL_CONFIG[selected.label].label}</span>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto scrollbar-thin p-6 space-y-4 bg-slate-50/50">
              {messages.map(msg => (
                <div key={msg.id} className={`flex ${msg.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[70%] rounded-xl px-4 py-3 ${
                    msg.direction === 'outbound'
                      ? 'bg-primary-600 text-white'
                      : 'bg-white border border-slate-200 text-slate-800'
                  } ${msg.is_draft ? 'opacity-60 border-dashed' : ''}`}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`text-xs font-medium ${msg.direction === 'outbound' ? 'text-primary-200' : 'text-slate-500'}`}>
                        {msg.direction === 'outbound' ? 'You' : selected.contacts?.name || 'Them'}
                      </span>
                      {msg.is_draft && (
                        <span className="text-[10px] font-semibold bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">Draft</span>
                      )}
                    </div>
                    <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.body}</p>
                    <p className={`text-[11px] mt-2 ${msg.direction === 'outbound' ? 'text-primary-200' : 'text-slate-400'}`}>
                      {new Date(msg.sent_at || msg.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>
              ))}
              {messages.length === 0 && (
                <div className="flex items-center justify-center h-full text-slate-400 text-sm">
                  No messages in this conversation
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Reply bar */}
            <div className="px-6 py-4 border-t border-slate-200 bg-white space-y-3">
              {sendError && (
                <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {sendError}
                </div>
              )}
              <textarea
                value={replyText}
                onChange={e => setReplyText(e.target.value)}
                placeholder="Type a reply or let AI generate one…"
                rows={4}
                className="input-field w-full resize-none"
              />
              <div className="flex items-center gap-2">
                <button onClick={generateAiReply} disabled={aiGenerating}
                  className="btn-secondary flex items-center gap-2 text-xs">
                  {aiGenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  {aiGenerating ? 'Generating…' : 'AI Draft Reply'}
                </button>
                <button onClick={sendReply} disabled={sending || !replyText.trim()}
                  className="btn-primary flex items-center gap-2">
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  {sending ? 'Sending…' : 'Send'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
