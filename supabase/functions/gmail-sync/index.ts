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

async function ensureValidToken(supabase: any, connectionId: string, conn: any): Promise<string> {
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

  const expiry = new Date(Date.now() + tokens.expires_in * 1000).toISOString();
  await supabase
    .from("gmail_connections")
    .update({
      access_token: tokens.access_token,
      token_expiry: expiry,
      updated_at: new Date().toISOString(),
    })
    .eq("id", connectionId);

  return tokens.access_token;
}

async function fetchGmailMessages(accessToken: string, query: string, maxResults: number): Promise<any[]> {
  const messages: any[] = [];
  let pageToken: string | null = null;

  for (let page = 0; page < 3; page++) {
    const params = new URLSearchParams({
      q: query,
      maxResults: maxResults.toString(),
    });
    if (pageToken) params.set("pageToken", pageToken);

    const resp = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?${params}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await resp.json();

    if (data.messages) {
      messages.push(...data.messages);
    }

    pageToken = data.nextPageToken;
    if (!pageToken || messages.length >= maxResults) break;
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
  return match ? match[1] : from.trim();
}

function extractSenderName(from: string): string {
  const match = from.match(/^(.+?)\s*</);
  return match ? match[1].replace(/"/g, "").trim() : from.split("@")[0];
}

function isLinkBuildingEmail(body: string, subject: string): boolean {
  const text = `${subject} ${body}`.toLowerCase();
  return LINK_BUILDING_KEYWORDS.some(kw => text.includes(kw));
}

async function analyzeWithAI(supabase: any, message: string, contactName: string): Promise<{
  intent: string;
  confidence: number;
  reasoning: string;
  suggestedReply: string;
  shouldEscalate: boolean;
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
      current_type: "exchange",
    }),
  });

  const data = await resp.json();

  return {
    intent: data.intent || "unknown",
    confidence: data.confidence || 0,
    reasoning: data.reasoning || "",
    suggestedReply: data.suggested_reply || "",
    shouldEscalate: data.should_escalate || false,
  };
}

async function sendReply(accessToken: string, to: string, subject: string, body: string, threadId?: string, inReplyToMessageId?: string): Promise<string | null> {
  const lines: string[] = [];
  lines.push(`To: ${to}`);
  lines.push(`Subject: =?utf-8?B?${btoa(subject)}?=`);

  if (inReplyToMessageId) {
    // Try to fetch the original message to get its Message-ID header
    try {
      const origResp = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${inReplyToMessageId}?format=full`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const origMsg = await origResp.json();
      const headers = origMsg.payload?.headers || [];

      const messageIdHeader = headers.find((h: any) => h.name.toLowerCase() === 'message-id');
      const referencesHeader = headers.find((h: any) => h.name.toLowerCase() === 'references');

      if (messageIdHeader) {
        const messageId = messageIdHeader.value;
        lines.push(`In-Reply-To: ${messageId}`);

        // Build References header with full chain
        if (referencesHeader) {
          lines.push(`References: ${referencesHeader.value} ${messageId}`);
        } else {
          lines.push(`References: ${messageId}`);
        }
      }
    } catch {
      // If we can't fetch the original message, just use threadId for threading
      console.log("Could not fetch original message for threading");
    }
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
  return result.id || null;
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

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing authorization" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: { user }, error: authError } = await supabase.auth.getUser(
      authHeader.replace("Bearer ", "")
    );

    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Invalid token" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userId = user.id;
    const body = await req.json();
    const { connection_id, full_sync, auto_reply } = body;

    if (!connection_id) {
      return new Response(JSON.stringify({ error: "connection_id is required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: conn, error: connError } = await supabase
      .from("gmail_connections")
      .select("*")
      .eq("id", connection_id)
      .eq("user_id", userId)
      .eq("is_active", true)
      .single();

    if (connError || !conn) {
      return new Response(JSON.stringify({ error: "Gmail connection not found or inactive" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const accessToken = await ensureValidToken(supabase, connection_id, conn);

    const syncStartTime = new Date().toISOString();
    let messagesProcessed = 0;
    let messagesAdded = 0;
    let autoReplied = 0;
    let syncStatus = "success";
    let syncError: string | null = null;

    try {
      // Build query - fetch ALL unread inbox emails (not just link building)
      // We'll filter for link building after fetching
      const queryParts = LINK_BUILDING_KEYWORDS.map(kw => `"${kw}"`);
      const keywordQuery = queryParts.join(" OR ");

      // For partial sync: fetch unread emails OR emails matching keywords from last 30 days
      // For full sync: fetch all emails matching keywords from 2024
      let gmailQuery: string;
      if (full_sync) {
        gmailQuery = `(${keywordQuery}) after:2024/01/01`;
      } else {
        // Get unread messages OR messages with link building keywords from last 30 days
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0].replace(/-/g, "/");
        gmailQuery = `in:inbox is:unread after:${thirtyDaysAgo}`;
      }

      const messageList = await fetchGmailMessages(accessToken, gmailQuery, full_sync ? 100 : 50);
      messagesProcessed = messageList.length;

      for (const msg of messageList) {
        const { data: existing } = await supabase
          .from("messages")
          .select("id")
          .eq("gmail_message_id", msg.id)
          .eq("user_id", userId)
          .maybeSingle();

        if (existing) continue;

        const detail = await fetchMessageDetail(accessToken, msg.id);
        if (!detail || detail.error) {
          console.log("Error fetching message detail:", detail?.error);
          continue;
        }

        const headers = detail.payload?.headers || [];
        const subject = getHeader(headers, "subject");
        const from = getHeader(headers, "from");
        const to = getHeader(headers, "to");
        const threadId = detail.threadId;
        const internalDate = new Date(parseInt(detail.internalDate)).toISOString();
        const bodyText = extractBody(detail.payload);
        const labels = detail.labelIds || [];

        // Check if this is a link building email (skip check for full_sync)
        if (!full_sync && !isLinkBuildingEmail(bodyText, subject)) {
          continue;
        }

        const senderEmail = extractSenderEmail(from);
        const senderName = extractSenderName(from);

        // Determine direction: if SENT label exists, it's outbound
        const isSent = labels.includes("SENT");
        const isDraft = labels.includes("DRAFT");
        const direction = isSent ? "outbound" : "inbound";

        if (direction === "inbound") {
          // Upsert contact
          const { data: contact } = await supabase
            .from("contacts")
            .upsert({
              user_id: userId,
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
            .eq("user_id", userId)
            .maybeSingle();

          let conversationId: string;

          if (existingConv) {
            conversationId = existingConv.id;
          } else {
            const { data: newConv, error: convErr } = await supabase
              .from("conversations")
              .insert({
                user_id: userId,
                contact_id: contact?.id,
                subject: subject || "(no subject)",
                gmail_thread_id: threadId,
                label: "ai_negotiating",
                status: "active",
              })
              .select("id")
              .maybeSingle();

            if (convErr) {
              console.log("Error creating conversation:", convErr);
              continue;
            }
            conversationId = newConv?.id || "";
          }

          if (conversationId) {
            const { error: msgErr } = await supabase.from("messages").insert({
              user_id: userId,
              conversation_id: conversationId,
              direction,
              body: bodyText.substring(0, 10000),
              gmail_message_id: msg.id,
              is_draft: isDraft,
              sent_at: internalDate,
            });

            if (msgErr) {
              console.log("Error inserting message:", msgErr);
              continue;
            }
            messagesAdded++;

            // AUTO-REPLY LOGIC
            if (auto_reply && !isDraft) {
              const ai = await analyzeWithAI(supabase, bodyText, senderName);

              const { data: negotiation, error: negErr } = await supabase
                .from("negotiations")
                .insert({
                  user_id: userId,
                  conversation_id: conversationId,
                  type: ai.intent.includes("paid") ? "paid" : "exchange",
                  status: ai.shouldEscalate ? "escalated" : "negotiating",
                  confidence_score: ai.confidence,
                  ai_reasoning: ai.reasoning,
                  our_url: "",
                  their_url: "",
                  anchor_text: "",
                  price_offered: 0,
                  price_counter: 0,
                  updated_at: new Date().toISOString(),
                })
                .select("id")
                .maybeSingle();

              if (!negErr && negotiation) {
                await supabase.from("ai_actions").insert({
                  user_id: userId,
                  negotiation_id: negotiation?.id,
                  action_type: "intent_detected",
                  intent_type: ai.intent,
                  confidence: ai.confidence,
                  reasoning: ai.reasoning,
                  payload: {},
                  requires_review: ai.shouldEscalate,
                });

                // AUTO-SEND for confidence >= 80% (handles 80% of cases)
                if (ai.confidence >= 80 && !ai.shouldEscalate && ai.suggestedReply) {
                  const replySubject = subject.startsWith("Re:") ? subject : `Re: ${subject}`;
                  const sentId = await sendReply(accessToken, senderEmail, replySubject, ai.suggestedReply, threadId, msg.id);

                  if (sentId) {
                    await supabase.from("messages").insert({
                      user_id: userId,
                      conversation_id: conversationId,
                      direction: "outbound",
                      body: ai.suggestedReply,
                      gmail_message_id: sentId,
                      is_draft: false,
                      sent_at: new Date().toISOString(),
                    });

                    await supabase.from("ai_actions").insert({
                      user_id: userId,
                      negotiation_id: negotiation?.id,
                      action_type: "auto_sent",
                      intent_type: ai.intent,
                      confidence: ai.confidence,
                      reasoning: "Auto-sent due to confidence >= 80%",
                      payload: {},
                      requires_review: false,
                    });

                    autoReplied++;
                  }
                } else if (ai.shouldEscalate) {
                  // Only escalate if truly uncertain (50% confidence) or aggressive/legal intent
                  await supabase
                    .from("conversations")
                    .update({ label: "human_review" })
                    .eq("id", conversationId);

                  await supabase.from("ai_actions").insert({
                    user_id: userId,
                    negotiation_id: negotiation?.id,
                    action_type: "escalated",
                    intent_type: ai.intent,
                    confidence: ai.confidence,
                    reasoning: ai.reasoning,
                    payload: {},
                    requires_review: true,
                  });
                }
              }
            }
          }
        } else {
          // Outbound message
          const { data: existingConv } = await supabase
            .from("conversations")
            .select("id")
            .eq("gmail_thread_id", threadId)
            .eq("user_id", userId)
            .maybeSingle();

          if (existingConv) {
            await supabase.from("messages").insert({
              user_id: userId,
              conversation_id: existingConv.id,
              direction: "outbound",
              body: bodyText.substring(0, 10000),
              gmail_message_id: msg.id,
              is_draft: isDraft,
              sent_at: internalDate,
            });
            messagesAdded++;
          }
        }
      }

      await supabase
        .from("gmail_connections")
        .update({
          last_sync_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", connection_id);

    } catch (syncErr) {
      syncStatus = "partial";
      syncError = String(syncErr);
    }

    try {
      const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
      await fetch(`${supabaseUrl}/rest/v1/sync_logs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": serviceKey,
          "Authorization": `Bearer ${serviceKey}`,
          "Prefer": "return=minimal",
        },
        body: JSON.stringify({
          gmail_connection_id: connection_id,
          status: syncStatus,
          messages_processed: messagesProcessed,
          messages_added: messagesAdded,
          error_message: syncError,
          started_at: syncStartTime,
          completed_at: new Date().toISOString(),
        }),
      });
    } catch {
      // Ignore sync_logs insert errors
    }

    return new Response(JSON.stringify({
      success: true,
      messages_processed: messagesProcessed,
      messages_added: messagesAdded,
      auto_replied: autoReplied,
      status: syncStatus,
      error: syncError,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (error) {
    return new Response(JSON.stringify({ error: "Internal server error", details: String(error) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
