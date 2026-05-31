import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.modify",
].join(" ");

function getOAuthUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: Deno.env.get("GMAIL_CLIENT_ID") || "",
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPES,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function exchangeCodeForTokens(code: string, redirectUri: string) {
  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: Deno.env.get("GMAIL_CLIENT_ID") || "",
      client_secret: Deno.env.get("GMAIL_CLIENT_SECRET") || "",
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  return resp.json();
}

async function refreshAccessToken(refreshToken: string) {
  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: Deno.env.get("GMAIL_CLIENT_ID") || "",
      client_secret: Deno.env.get("GMAIL_CLIENT_SECRET") || "",
      grant_type: "refresh_token",
    }),
  });
  return resp.json();
}

async function getGmailProfile(accessToken: string) {
  const resp = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return resp.json();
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

    const url = new URL(req.url);
    const action = url.searchParams.get("action");

    // ACTION: Get OAuth URL to redirect user to Google consent screen
    if (action === "authorize_url") {
      const redirectUri = url.searchParams.get("redirect_uri") || `${url.origin}/settings`;
      const state = crypto.randomUUID();

      // Store state in user metadata for CSRF protection
      await supabase.auth.admin.updateUserById(user.id, {
        app_metadata: { gmail_oauth_state: state },
      });

      const oauthUrl = getOAuthUrl(redirectUri, state);

      return new Response(JSON.stringify({ url: oauthUrl }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ACTION: Handle OAuth callback - exchange code for tokens
    if (action === "callback") {
      const body = await req.json();
      const { code, redirect_uri, state } = body;

      // Verify state for CSRF protection
      const storedState = user.app_metadata?.gmail_oauth_state;
      if (state !== storedState) {
        return new Response(JSON.stringify({ error: "Invalid state parameter" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const tokens = await exchangeCodeForTokens(code, redirect_uri);

      if (tokens.error) {
        return new Response(JSON.stringify({ error: tokens.error_description || tokens.error }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Get Gmail profile to retrieve email address
      const profile = await getGmailProfile(tokens.access_token);
      const gmailEmail = profile.emailAddress;

      if (!gmailEmail) {
        return new Response(JSON.stringify({ error: "Could not retrieve Gmail address" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Calculate token expiry
      const expiry = new Date(Date.now() + tokens.expires_in * 1000).toISOString();

      // Upsert the connection
      const { error: upsertError } = await supabase
        .from("gmail_connections")
        .upsert({
          user_id: user.id,
          email: gmailEmail,
          access_token: tokens.access_token,
          refresh_token: tokens.refresh_token,
          token_expiry: expiry,
          scope: tokens.scope,
          is_active: true,
          last_history_id: profile.historyId?.toString() || "",
          updated_at: new Date().toISOString(),
        }, { onConflict: "user_id,email" });

      if (upsertError) {
        return new Response(JSON.stringify({ error: "Failed to save connection" }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Clear the stored OAuth state
      await supabase.auth.admin.updateUserById(user.id, {
        app_metadata: { gmail_oauth_state: null },
      });

      return new Response(JSON.stringify({
        success: true,
        email: gmailEmail,
        message: "Gmail account connected successfully",
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ACTION: Get connection status
    if (action === "status") {
      const { data: connections } = await supabase
        .from("gmail_connections")
        .select("id, email, is_active, last_sync_at, scope")
        .eq("user_id", user.id);

      return new Response(JSON.stringify({ connections: connections || [] }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ACTION: Refresh token if expired
    if (action === "refresh") {
      const { data: connections } = await supabase
        .from("gmail_connections")
        .select("*")
        .eq("user_id", user.id)
        .eq("is_active", true);

      const refreshed: string[] = [];

      for (const conn of connections || []) {
        const isExpired = new Date(conn.token_expiry) < new Date();
        if (isExpired) {
          const tokens = await refreshAccessToken(conn.refresh_token);
          if (tokens.access_token) {
            const expiry = new Date(Date.now() + tokens.expires_in * 1000).toISOString();
            await supabase
              .from("gmail_connections")
              .update({
                access_token: tokens.access_token,
                token_expiry: expiry,
                scope: tokens.scope || conn.scope,
                updated_at: new Date().toISOString(),
              })
              .eq("id", conn.id);
            refreshed.push(conn.email);
          }
        }
      }

      return new Response(JSON.stringify({ refreshed }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ACTION: Disconnect a Gmail account
    if (action === "disconnect") {
      const body = await req.json();
      const { connection_id } = body;

      await supabase
        .from("gmail_connections")
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq("id", connection_id)
        .eq("user_id", user.id);

      // Revoke the Google token
      const { data: conn } = await supabase
        .from("gmail_connections")
        .select("access_token")
        .eq("id", connection_id)
        .single();

      if (conn?.access_token) {
        await fetch(`https://oauth2.googleapis.com/revoke?token=${conn.access_token}`, {
          method: "POST",
        });
      }

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
