import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

interface ScoreRequest {
  url: string;
  domain_rating?: number;
  traffic?: number;
  niche?: string;
  spam_score?: number;
  backlinks_count?: number;
}

interface ScoreResult {
  url: string;
  score: number;
  tier: 'A' | 'B' | 'C' | 'reject';
  breakdown: {
    dr_score: number;
    traffic_score: number;
    spam_penalty: number;
    backlink_score: number;
    niche_bonus: number;
  };
  reasoning: string;
  recommendation: string;
}

const PREFERRED_NICHES = ['seo', 'marketing', 'technology', 'digital marketing', 'content marketing', 'blogging', 'business', 'saas', 'web development'];

function calculateDRScore(dr: number): number {
  if (dr >= 70) return 30;
  if (dr >= 50) return 22;
  if (dr >= 30) return 15;
  if (dr >= 20) return 8;
  return 3;
}

function calculateTrafficScore(traffic: number): number {
  if (traffic >= 100000) return 25;
  if (traffic >= 50000) return 18;
  if (traffic >= 20000) return 12;
  if (traffic >= 5000) return 7;
  return 3;
}

function calculateSpamPenalty(spamScore: number): number {
  if (spamScore >= 50) return -30;
  if (spamScore >= 30) return -15;
  if (spamScore >= 20) return -8;
  if (spamScore >= 10) return -3;
  return 0;
}

function calculateBacklinkScore(count: number): number {
  if (count >= 10000) return 10;
  if (count >= 5000) return 7;
  if (count >= 1000) return 4;
  if (count >= 500) return 2;
  return 0;
}

function calculateNicheBonus(niche: string): number {
  const lower = niche.toLowerCase();
  if (PREFERRED_NICHES.some(n => lower.includes(n))) return 5;
  return 0;
}

function determineTier(score: number, spamScore: number): 'A' | 'B' | 'C' | 'reject' {
  if (spamScore >= 50) return 'reject';
  if (score >= 75) return 'A';
  if (score >= 50) return 'B';
  if (score >= 25) return 'C';
  return 'reject';
}

function generateRecommendation(tier: 'A' | 'B' | 'C' | 'reject', score: number): string {
  const recommendations: Record<string, string> = {
    A: 'High-value target. Prioritize for outreach. Accept exchange or reasonable paid deals.',
    B: 'Good value site. Worth pursuing for exchanges. Consider paid deals under $200.',
    C: 'Below average. Only pursue free exchanges. High spam or low authority limits value.',
    reject: 'Do not pursue. Site has critical quality issues (high spam, PBN indicators, or extremely low authority).',
  };
  return recommendations[tier];
}

function generateReasoning(breakdown: ScoreResult['breakdown'], dr: number, traffic: number, spamScore: number, backlinks: number, niche: string): string {
  const parts: string[] = [];

  if (dr >= 70) parts.push(`Strong domain rating of ${dr} indicates established authority`);
  else if (dr >= 50) parts.push(`Good domain rating of ${dr} shows decent authority`);
  else parts.push(`Low domain rating of ${dr} limits link value`);

  if (traffic >= 50000) parts.push(`healthy traffic of ${traffic.toLocaleString()} monthly visitors`);
  else parts.push(`limited traffic of ${traffic.toLocaleString()} monthly visitors`);

  if (spamScore >= 30) parts.push(`high spam score of ${spamScore}% is concerning`);
  else if (spamScore >= 10) parts.push(`moderate spam score of ${spamScore}% warrants monitoring`);

  if (backlinks >= 5000) parts.push(`strong backlink profile with ${backlinks.toLocaleString()} links`);
  else parts.push(`thin backlink profile with only ${backlinks.toLocaleString()} links`);

  if (breakdown.niche_bonus > 0) parts.push(`${niche} niche is highly relevant to our target audience`);

  return parts.join('. ') + '.';
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const body: ScoreRequest = await req.json();
    const { url, domain_rating = 0, traffic = 0, niche = '', spam_score = 0, backlinks_count = 0 } = body;

    if (!url) {
      return new Response(
        JSON.stringify({ error: "URL is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const drScore = calculateDRScore(domain_rating);
    const trafficScore = calculateTrafficScore(traffic);
    const spamPenalty = calculateSpamPenalty(spam_score);
    const backlinkScore = calculateBacklinkScore(backlinks_count);
    const nicheBonus = calculateNicheBonus(niche);

    const totalScore = Math.max(0, Math.min(100, drScore + trafficScore + spamPenalty + backlinkScore + nicheBonus));
    const tier = determineTier(totalScore, spam_score);
    const reasoning = generateReasoning(
      { dr_score: drScore, traffic_score: trafficScore, spam_penalty: spamPenalty, backlink_score: backlinkScore, niche_bonus: nicheBonus },
      domain_rating, traffic, spam_score, backlinks_count, niche
    );
    const recommendation = generateRecommendation(tier, totalScore);

    const result: ScoreResult = {
      url,
      score: totalScore,
      tier,
      breakdown: {
        dr_score: drScore,
        traffic_score: trafficScore,
        spam_penalty: spamPenalty,
        backlink_score: backlinkScore,
        niche_bonus: nicheBonus,
      },
      reasoning,
      recommendation,
    };

    return new Response(
      JSON.stringify(result),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: "Invalid request body" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
