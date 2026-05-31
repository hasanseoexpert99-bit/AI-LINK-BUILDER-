import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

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

async function fetchMessageHeaders(accessToken: string, messageId: string): Promise<{ messageId: string; references: string } | null> {
  try {
    const resp = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}?format=full`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const msg = await resp.json();
    const headers = msg.payload?.headers || [];

    const messageIdHeader = headers.find((h: any) => h.name.toLowerCase() === 'message-id');
    const referencesHeader = headers.find((h: any) => h.name.toLowerCase() === 'references');

    if (messageIdHeader) {
      const msgId = messageIdHeader.value;
      const refs = referencesHeader ? `${referencesHeader.value} ${msgId}` : msgId;
      return { messageId: msgId, references: refs };
    }
  } catch {
    console.log("Could not fetch message headers for threading");
  }
  return null;
}

function buildRawEmail(to: string, subject: string, body: string, threadId?: string, inReplyToMessageId?: string, inReplyToHeaders?: { messageId: string; references: string }): string {
  const lines: string[] = [];

  lines.push(`To: ${to}`);
  lines.push(`Subject: =?utf-8?B?${btoa(subject)}?=`);

  if (inReplyToHeaders) {
    lines.push(`In-Reply-To: ${inReplyToHeaders.messageId}`);
    lines.push(`References: ${inReplyToHeaders.references}`);
  }

  lines.push("Content-Type: text/plain; charset=utf-8");
  lines.push("MIME-Version: 1.0");
  lines.push("");
  lines.push(body);

  const raw = lines.join("\r\n");
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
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

    const body = await req.json();
    const { connection_id, conversation_id, to, subject, body: emailBody, thread_id, gmail_message_id, action } = body;

    if (!connection_id) {
      return new Response(JSON.stringify({ error: "connection_id is required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Get the Gmail connection
    const { data: conn, error: connError } = await supabase
      .from("gmail_connections")
      .select("*")
      .eq("id", connection_id)
      .eq("user_id", user.id)
      .eq("is_active", true)
      .single();

    if (connError || !conn) {
      return new Response(JSON.stringify({ error: "Gmail connection not found or inactive" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const accessToken = await ensureValidToken(supabase, connection_id, conn);

    // ACTION: Send a reply
    if (action === "send") {
      if (!to || !subject || !emailBody) {
        return new Response(JSON.stringify({ error: "to, subject, and body are required" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      let inReplyToHeaders: { messageId: string; references: string } | undefined;
      if (gmail_message_id) {
        inReplyToHeaders = await fetchMessageHeaders(accessToken, gmail_message_id) || undefined;
      }

      const raw = buildRawEmail(to, subject, emailBody, thread_id, gmail_message_id, inReplyToHeaders);

      const sendResp = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw, threadId: thread_id }),
      });

      const sendResult = await sendResp.json();

      if (sendResult.error) {
        return new Response(JSON.stringify({ error: sendResult.error.message || "Failed to send email" }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Save the sent message to our database
      if (conversation_id) {
        await supabase.from("messages").insert({
          conversation_id,
          direction: "outbound",
          body: emailBody,
          gmail_message_id: sendResult.id,
          is_draft: false,
          sent_at: new Date().toISOString(),
        });

        await supabase
          .from("conversations")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", conversation_id);
      }

      return new Response(JSON.stringify({
        success: true,
        message_id: sendResult.id,
        thread_id: sendResult.threadId,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ACTION: Create a draft
    if (action === "draft") {
      if (!to || !subject || !emailBody) {
        return new Response(JSON.stringify({ error: "to, subject, and body are required" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      let inReplyToHeaders: { messageId: string; references: string } | undefined;
      if (gmail_message_id) {
        inReplyToHeaders = await fetchMessageHeaders(accessToken, gmail_message_id) || undefined;
      }

      const raw = buildRawEmail(to, subject, emailBody, thread_id, gmail_message_id, inReplyToHeaders);

      const draftResp = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/drafts", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: { raw, threadId: thread_id },
        }),
      });

      const draftResult = await draftResp.json();

      if (draftResult.error) {
        return new Response(JSON.stringify({ error: draftResult.error.message || "Failed to create draft" }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Save draft to our database
      if (conversation_id) {
        await supabase.from("messages").insert({
          conversation_id,
          direction: "outbound",
          body: emailBody,
          gmail_message_id: draftResult.message?.id || "",
          is_draft: true,
          sent_at: null,
        });
      }

      return new Response(JSON.stringify({
        success: true,
        draft_id: draftResult.id,
        message_id: draftResult.message?.id,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ACTION: Send an existing draft
    if (action === "send_draft") {
      const { draft_id } = body;
      if (!draft_id) {
        return new Response(JSON.stringify({ error: "draft_id is required" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const sendResp = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/drafts/send`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: draft_id }),
      });

      const sendResult = await sendResp.json();

      if (sendResult.error) {
        return new Response(JSON.stringify({ error: sendResult.error.message || "Failed to send draft" }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Update the message in our database from draft to sent
      if (conversation_id) {
        await supabase
          .from("messages")
          .update({ is_draft: false, sent_at: new Date().toISOString() })
          .eq("conversation_id", conversation_id)
          .eq("is_draft", true)
          .order("created_at", { ascending: false })
          .limit(1);

        await supabase
          .from("conversations")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", conversation_id);
      }

      return new Response(JSON.stringify({
        success: true,
        message_id: sendResult.id,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unknown action. Use: send, draft, or send_draft" }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (error) {
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
