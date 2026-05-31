import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const LINK_BUILDING_KEYWORDS = [
  "link exchange", "guest post", "backlink", "link building", "link insertion",
  "sponsored post", "collaboration", "partnership", "link placement",
  "article exchange", "content exchange", "mutual link", "reciprocal link",
  "outreach", "link opportunity", "exchange opportunity", "blog collaboration",
  "website collaboration", "seo opportunity", "link partner"
];

async function ensureValidToken(conn: any): Promise<string> {
  const isExpired = new Date(conn.token_expiry) < new Date();
  if (!isExpired) return conn.access_token;

  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: conn.refresh_token,
      client_id: Deno.env.get("GMAIL_CLIENT_ID") || "",
      client_secret: Deno.env.get("GMAIL_CLIENT_SECRET") || "",
      grant_type: "refresh_token",
    }),
  });
  const tokens = await resp.json();

  if (!tokens.access_token) {
    throw new Error("Failed to refresh Gmail token");
  }

  return tokens.access_token;
}

async function fetchGmailMessages(accessToken: string, afterHistoryId?: string): Promise<any[]> {
  const messages: any[] = [];

  // Build query for link building related emails
  const queryParts = LINK_BUILDING_KEYWORDS.map(kw => `"${kw}"`);
  const query = `(${queryParts.join(" OR ")}) in:inbox is:unread`;

  const params = new URLSearchParams({
    q: query,
    maxResults: "20",
  });

  const resp = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await resp.json();

  if (data.messages) {
    messages.push(...data.messages);
  }

  return messages;
}

async function fetchMessageDetail(accessToken: string, messageId: string): Promise<any> {
  const resp = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}?format=full`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  return resp.json();
}

function getHeader(headers: any[], name: string): string {
  const h = headers?.find((x: any) => x.name.toLowerCase() === name.toLowerCase());
  return h?.value || "";
}

function extractBody(payload: any): string {
  if (payload.body?.data) {
    return atob(payload.body.data.replace(/-/g, "+").replace(/_/g, "/"));
  }
  if (payload.parts) {
    for (const part of payload.parts) {
      if (part.mimeType === "text/plain" && part.body?.data) {
        return atob(part.body.data.replace(/-/g, "+").replace(/_/g, "/"));
      }
    }
    for (const part of payload.parts) {
      if (part.mimeType === "text/html" && part.body?.data) {
        return atob(part.body.data.replace(/-/g, "+").replace(/_/g, "/"));
      }
    }
  }
  return "";
}

function extractSenderEmail(from: string): string {
  const match = from.match(/<(.+?)>/);
  return match ? match[1] : from;
}

function extractSenderName(from: string): string {
  const match = from.match(/^(.+?)\s*</);
  return match ? match[1].replace(/"/g, "").trim() : from.split("@")[0];
}

async function analyzeWithAI(
  message: string,
  contactName: string,
  exchangeAttemptCount: number,
  priceOffered: number,
  currentType: "exchange" | "paid",
): Promise<{
  intent: string;
  confidence: number;
  reasoning: string;
  suggestedReply: string;
  shouldEscalate: boolean;
  exchangeAttemptCount: number;
  counterType?: "exchange" | "paid";
  counterPrice?: number;
}> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";

  const resp = await fetch(`${supabaseUrl}/functions/v1/ai-negotiate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      conversation_id: "",
      contact_name: contactName,
      contact_email: "",
      current_type: currentType,
      price_offered: priceOffered,
      exchange_attempt_count: exchangeAttemptCount,
    }),
  });

  if (!resp.ok) {
    throw new Error(`ai-negotiate returned ${resp.status}`);
  }

  const data = await resp.json();

  return {
    intent: data.intent || "unknown",
    confidence: data.confidence || 0,
    reasoning: data.reasoning || "",
    suggestedReply: data.suggested_reply || "",
    shouldEscalate: data.should_escalate || false,
    exchangeAttemptCount: data.exchange_attempt_count ?? exchangeAttemptCount,
    counterType: data.counter_type,
    counterPrice: data.counter_price,
  };
}

async function sendReply(accessToken: string, to: string, subject: string, body: string, threadId?: string, inReplyTo?: string): Promise<boolean> {
  const lines: string[] = [];
  lines.push(`To: ${to}`);
  lines.push(`Subject: =?utf-8?B?${btoa(subject)}?=`);
  if (inReplyTo) {
    lines.push(`In-Reply-To: ${inReplyTo}`);
    lines.push(`References: ${inReplyTo}`);
  }
  lines.push("Content-Type: text/plain; charset=utf-8");
  lines.push("MIME-Version: 1.0");
  lines.push("");
  lines.push(body);

  const raw = btoa(lines.join("\r\n")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const resp = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ raw, threadId }),
  });

  const result = await resp.json();
  return !!result.id;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") || "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || ""
    );

    // Get all active Gmail connections
    const { data: connections, error } = await supabase
      .from("gmail_connections")
      .select("*")
      .eq("is_active", true);

    if (error || !connections || connections.length === 0) {
      return new Response(JSON.stringify({
        success: true,
        message: "No active Gmail connections to sync",
        processed: 0,
        auto_replied: 0,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let totalProcessed = 0;
    let totalAutoReplied = 0;
    const results: any[] = [];

    for (const conn of connections) {
      try {
        const accessToken = await ensureValidToken(conn);

        // Fetch link building related messages
        const messageList = await fetchGmailMessages(accessToken, conn.last_history_id);

        let processed = 0;
        let autoReplied = 0;

        for (const msg of messageList) {
          // Check if we already have this message
          const { data: existing } = await supabase
            .from("messages")
            .select("id")
            .eq("gmail_message_id", msg.id)
            .maybeSingle();

          if (existing) continue;

          // Fetch full message
          const detail = await fetchMessageDetail(accessToken, msg.id);
          if (!detail || detail.error) continue;

          const headers = detail.payload?.headers || [];
          const subject = getHeader(headers, "subject");
          const from = getHeader(headers, "from");
          const threadId = detail.threadId;
          const messageId = detail.id;
          const bodyText = extractBody(detail.payload);

          if (!bodyText || bodyText.length < 10) continue;

          const senderEmail = extractSenderEmail(from);
          const senderName = extractSenderName(from);

          // Upsert contact
          const { data: contact } = await supabase
            .from("contacts")
            .upsert({
              email: senderEmail,
              name: senderName,
              website_url: senderEmail.includes("@") ? `https://${senderEmail.split("@")[1]}` : "",
              updated_at: new Date().toISOString(),
            }, { onConflict: "email" })
            .select("id")
            .maybeSingle();

          // Find or create conversation
          const { data: existingConv } = await supabase
            .from("conversations")
            .select("id")
            .eq("gmail_thread_id", threadId)
            .maybeSingle();

          let conversationId: string;

          if (existingConv) {
            conversationId = existingConv.id;
          } else {
            const { data: newConv } = await supabase
              .from("conversations")
              .insert({
                contact_id: contact?.id,
                subject: subject || "(no subject)",
                gmail_thread_id: threadId,
                label: "ai_negotiating",
                status: "active",
              })
              .select("id")
              .maybeSingle();

            conversationId = newConv?.id || "";
          }

          if (!conversationId) continue;

          // Save the inbound message
          await supabase.from("messages").insert({
            conversation_id: conversationId,
            direction: "inbound",
            body: bodyText.substring(0, 10000),
            gmail_message_id: messageId,
            is_draft: false,
            sent_at: new Date(parseInt(detail.internalDate)).toISOString(),
          });

          processed++;

          // Analyze with AI — look up existing negotiation first for context
          const { data: existingNeg } = await supabase
            .from("negotiations")
            .select("id, type, price_offered, exchange_attempt_count")
            .eq("conversation_id", conversationId)
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          const prevAttempts = existingNeg?.exchange_attempt_count ?? 0;
          const prevType = (existingNeg?.type as "exchange" | "paid") || "exchange";
          const prevPrice = existingNeg?.price_offered ?? 0;

          const ai = await analyzeWithAI(bodyText, senderName, prevAttempts, prevPrice, prevType);

          // Upsert negotiation record
          let negotiationId = existingNeg?.id;
          if (existingNeg?.id) {
            await supabase
              .from("negotiations")
              .update({
                type: ai.counterType || prevType,
                status: ai.shouldEscalate ? "escalated" : "negotiating",
                confidence_score: ai.confidence,
                ai_reasoning: ai.reasoning,
                exchange_attempt_count: ai.exchangeAttemptCount,
                price_counter: ai.counterPrice || 0,
                updated_at: new Date().toISOString(),
              })
              .eq("id", existingNeg.id);
          } else {
            const { data: newNeg } = await supabase
              .from("negotiations")
              .insert({
                conversation_id: conversationId,
                type: ai.counterType || "exchange",
                status: ai.shouldEscalate ? "escalated" : "negotiating",
                confidence_score: ai.confidence,
                ai_reasoning: ai.reasoning,
                exchange_attempt_count: ai.exchangeAttemptCount,
                price_counter: ai.counterPrice || 0,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              })
              .select("id")
              .maybeSingle();
            negotiationId = newNeg?.id;
          }

          const negotiation = { id: negotiationId };

          // Log AI action
          await supabase.from("ai_actions").insert({
            negotiation_id: negotiation?.id || negotiationId,
            action_type: "intent_detected",
            intent_type: ai.intent,
            confidence: ai.confidence,
            reasoning: ai.reasoning,
            requires_review: ai.shouldEscalate,
          });

          // AUTO-SEND for confidence >= 90%
          if (ai.confidence >= 90 && !ai.shouldEscalate && ai.suggestedReply) {
            const sent = await sendReply(
              accessToken,
              senderEmail,
              subject.startsWith("Re:") ? subject : `Re: ${subject}`,
              ai.suggestedReply,
              threadId,
              messageId
            );

            if (sent) {
              // Save the outbound message
              await supabase.from("messages").insert({
                conversation_id: conversationId,
                direction: "outbound",
                body: ai.suggestedReply,
                is_draft: false,
                sent_at: new Date().toISOString(),
              });

              // Log auto-send action
              await supabase.from("ai_actions").insert({
                negotiation_id: negotiation?.id || negotiationId,
                action_type: "auto_sent",
                intent_type: ai.intent,
                confidence: ai.confidence,
                reasoning: "Auto-sent due to confidence >= 90%",
                requires_review: false,
              });

              autoReplied++;
            }
          } else if (ai.confidence >= 60 && ai.confidence < 90) {
            // Update conversation label for human review
            await supabase
              .from("conversations")
              .update({ label: "human_review" })
              .eq("id", conversationId);
          } else if (ai.confidence < 60 || ai.shouldEscalate) {
            // Escalate to human review
            await supabase
              .from("conversations")
              .update({ label: "human_review" })
              .eq("id", conversationId);

            await supabase
              .from("ai_actions")
              .insert({
                negotiation_id: negotiation?.id || negotiationId,
                action_type: "escalated",
                intent_type: ai.intent,
                confidence: ai.confidence,
                reasoning: ai.reasoning,
                requires_review: true,
              });
          }
        }

        // Update connection sync state
        await supabase
          .from("gmail_connections")
          .update({
            last_sync_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", conn.id);

        // Log sync
        await supabase.from("sync_logs").insert({
          gmail_connection_id: conn.id,
          status: "success",
          messages_processed: processed,
          messages_added: processed,
          started_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
        });

        totalProcessed += processed;
        totalAutoReplied += autoReplied;

        results.push({
          email: conn.email,
          processed,
          auto_replied: autoReplied,
        });

      } catch (connError) {
        results.push({
          email: conn.email,
          error: String(connError),
        });
      }
    }

    return new Response(JSON.stringify({
      success: true,
      total_processed: totalProcessed,
      total_auto_replied: totalAutoReplied,
      results,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (error) {
    return new Response(JSON.stringify({
      error: "Internal server error",
      details: String(error),
    }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
