import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// ─── CORS ────────────────────────────────────────────────────────────────────
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") || "").split(",").map(s => s.trim()).filter(Boolean);

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed =
    ALLOWED_ORIGINS.length === 0 ||
    (origin && ALLOWED_ORIGINS.includes(origin));
  return {
    "Access-Control-Allow-Origin": allowed && origin ? origin : (ALLOWED_ORIGINS[0] || "*"),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
  };
}

// ─── Types ───────────────────────────────────────────────────────────────────
interface NegotiateRequest {
  message: string;
  conversation_id: string;
  contact_name: string;
  contact_email: string;
  current_type: "exchange" | "paid";
  price_offered?: number;        // cents
  our_url?: string;
  their_url?: string;
  exchange_attempt_count?: number; // how many times we've pushed exchange already
  conversation_history?: { role: "user" | "model"; parts: { text: string }[] }[];
}

interface NegotiateResponse {
  intent: string;
  confidence: number;
  reasoning: string;
  suggested_reply: string;
  should_escalate: boolean;
  counter_type?: "exchange" | "paid";
  counter_price?: number; // cents
  exchange_attempt_count: number;
}

// ─── Gemini call ─────────────────────────────────────────────────────────────
async function callGemini(prompt: string, history?: { role: string; parts: { text: string }[] }[]): Promise<string> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY not set");

  const contents = [
    ...(history || []),
    { role: "user", parts: [{ text: prompt }] },
  ];

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents,
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 1024,
          responseMimeType: "application/json",
        },
        safetySettings: [
          { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
          { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
        ],
      }),
    }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gemini API error ${res.status}: ${err}`);
  }

  const data = await res.json();
  const text: string = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
  return text;
}

// ─── System prompt builder ────────────────────────────────────────────────────
function buildSystemPrompt(req: NegotiateRequest): string {
  const exchangeAttempts = req.exchange_attempt_count ?? 0;
  const priceUsd = req.price_offered ? (req.price_offered / 100).toFixed(0) : "0";

  return `You are an expert SEO link-building outreach negotiator working on behalf of a website owner.

## YOUR PRIMARY GOAL
Get the other party to agree to a FREE LINK EXCHANGE (we link to them, they link to us). This is ALWAYS the first and most persistent goal.

## NEGOTIATION STRATEGY (STRICTLY FOLLOW THIS ORDER)

### Phase 1 – Push for Exchange (first ${3 - exchangeAttempts} attempts remaining)
- Current exchange attempt count: ${exchangeAttempts}
- If the admin counters with a paid offer or rejects the exchange, DO NOT accept paid immediately.
- Politely re-pitch the link exchange, highlighting mutual value, SEO benefits, and zero cost.
- You MUST push for link exchange at least 3 times before considering paid.
- Be warm, professional, and persuasive. Use different angles each time:
  - Attempt 1: Highlight SEO/traffic benefits of mutual exchange
  - Attempt 2: Offer flexibility on placement, anchor text, or which pages to link
  - Attempt 3: Final push — emphasize this is a win-win with no budget needed

### Phase 2 – Paid Negotiation (only after 3 failed exchange attempts)
- If after 3 exchanges pushes they still insist on paid, reluctantly pivot to paid.
- Their asking price context: $${priceUsd}
- Counter-offer rules:
  - Start at $10 (counter very low)
  - Maximum budget: $20–$30 (NEVER agree to more than $30)
  - Counter at 10% of their price, minimum $10, maximum $30
  - If they counter-offer between $10–$30, accept gracefully
  - If they're firm above $30, politely say budget is limited and ask if they can do $20–$25
- Always frame paid as a reluctant fallback: "Since exchange isn't feasible for you..."

## ESCALATE TO HUMAN REVIEW when:
- They mention legal/compliance/GDPR issues
- They are hostile, threatening, or accusatory
- They ask for unusual/complex arrangements you can't assess
- Confidence is genuinely very low (< 45%)

## TONE
- Professional, warm, concise (3–5 sentences max per reply)
- Never desperate, never aggressive
- Always close with a clear next step or question

## RESPONSE FORMAT
Respond with ONLY valid JSON (no markdown, no extra text):
{
  "intent": "<one of: exchange_accept|exchange_reject|paid_pricing|paid_negotiable|paid_expensive|info_request|not_interested|follow_up|escalation_legal|escalation_aggressive|escalation_unclear>",
  "confidence": <integer 0–100>,
  "reasoning": "<1–2 sentence internal reasoning about what the contact said and what strategy you're using>",
  "suggested_reply": "<the actual email reply to send, professional and conversational>",
  "should_escalate": <true|false>,
  "counter_type": "<exchange|paid>",
  "counter_price": <integer cents, only if counter_type is paid, e.g. 1000 for $10>,
  "exchange_attempt_count": <updated count — increment by 1 if you pushed for exchange again>
}`;
}

// ─── Main handler ─────────────────────────────────────────────────────────────
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const headers = { ...corsHeaders(origin), "Content-Type": "application/json" };

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers });
  }

  try {
    const body: NegotiateRequest = await req.json();
    const {
      message,
      contact_name,
      current_type = "exchange",
      price_offered = 0,
      exchange_attempt_count = 0,
      conversation_history,
    } = body;

    if (!message?.trim()) {
      return new Response(JSON.stringify({ error: "message is required" }), { status: 400, headers });
    }

    const systemPrompt = buildSystemPrompt({
      ...body,
      exchange_attempt_count,
      price_offered,
      current_type,
    });

    const userPrompt = `
## Contact Details
- Name: ${contact_name || "Unknown"}
- Current deal type being negotiated: ${current_type}
- Their latest message:
"""
${message}
"""

## Context
- Exchange push attempts so far: ${exchange_attempt_count}
- Price they offered (if any): $${(price_offered / 100).toFixed(0)}
- Our URL: ${body.our_url || "not specified"}
- Their URL: ${body.their_url || "not specified"}

Analyze their message and respond following the negotiation strategy exactly.`;

    const raw = await callGemini(systemPrompt + "\n\n" + userPrompt, conversation_history);

    // Strip possible markdown fences
    const cleaned = raw.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
    const parsed = JSON.parse(cleaned);

    // Safety defaults
    const result: NegotiateResponse = {
      intent: parsed.intent || "escalation_unclear",
      confidence: Math.max(0, Math.min(100, Number(parsed.confidence) || 55)),
      reasoning: parsed.reasoning || "AI analysis complete.",
      suggested_reply: parsed.suggested_reply || "",
      should_escalate: Boolean(parsed.should_escalate),
      counter_type: parsed.counter_type,
      counter_price: parsed.counter_price ? Number(parsed.counter_price) : undefined,
      exchange_attempt_count: Number(parsed.exchange_attempt_count ?? exchange_attempt_count),
    };

    // Enforce price cap server-side: never agree above $30 (3000 cents)
    if (result.counter_type === "paid" && result.counter_price) {
      result.counter_price = Math.max(1000, Math.min(3000, result.counter_price));
    }

    return new Response(JSON.stringify(result), { status: 200, headers });

  } catch (err) {
    console.error("ai-negotiate error:", err);
    const message = err instanceof Error ? err.message : "Internal server error";
    return new Response(JSON.stringify({ error: message }), { status: 500, headers });
  }
});
