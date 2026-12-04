const DEFAULT_ORIGINS = ["https://jakritkimson-ship-it.github.io", "http://localhost:5500", "http://127.0.0.1:5500"];
const EXTRA_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") || "").split(",").map(x => x.trim()).filter(Boolean);
const ALLOWED_ORIGINS = new Set([...DEFAULT_ORIGINS, ...EXTRA_ORIGINS]);

function corsHeaders(origin: string | null) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
function reply(origin: string | null, body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json; charset=utf-8" }
  });
}
function numberInRange(value: unknown, allowNegative = false) {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("invalid summary");
  if ((!allowNegative && value < 0) || Math.abs(value) > 1_000_000_000_000) throw new Error("invalid summary");
  return Math.round(value * 100) / 100;
}
function cleanLabel(value: unknown) {
  if (typeof value !== "string") throw new Error("invalid summary");
  const label = value.trim().slice(0, 60);
  if (!label) throw new Error("invalid summary");
  return label;
}
function cleanMonth(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new Error("invalid summary");
  return value;
}
function cleanSummary(input: any) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("invalid summary");
  const month = cleanMonth(input.month);
  if (!Array.isArray(input.categories) || input.categories.length > 20) throw new Error("invalid summary");
  if (!Array.isArray(input.budgets) || input.budgets.length > 50) throw new Error("invalid summary");
  if (!Array.isArray(input.trend) || input.trend.length > 6) throw new Error("invalid summary");
  const categories = input.categories.map((item: any) => ({
    category: cleanLabel(item?.category),
    amount: numberInRange(item?.amount),
    budget: numberInRange(item?.budget)
  }));
  const budgets = input.budgets.map((item: any) => ({
    category: cleanLabel(item?.category),
    amount: numberInRange(item?.amount)
  }));
  const trend = input.trend.map((item: any) => ({
    month: cleanMonth(item?.month),
    income: numberInRange(item?.income),
    expense: numberInRange(item?.expense)
  }));
  return {
    month,
    income: numberInRange(input.income),
    expense: numberInRange(input.expense),
    net: numberInRange(input.net, true),
    categories,
    budgets,
    trend
  };
}
function getPublishableKey() {
  const legacy = Deno.env.get("SUPABASE_ANON_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
    return keys.default || "";
  } catch {
    return "";
  }
}
function extractOpenAIText(payload: any) {
  if (!Array.isArray(payload?.output)) return "";
  return payload.output
    .flatMap((item: any) => Array.isArray(item?.content) ? item.content : [])
    .filter((item: any) => item?.type === "output_text" && typeof item.text === "string")
    .map((item: any) => item.text)
    .join("\n")
    .trim();
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply(null, { error: "origin_not_allowed" }, 403);
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (request.method !== "POST") return reply(origin, { error: "method_not_allowed" }, 405);

  try {
    const contentLength = Number(request.headers.get("content-length") || "0");
    if (contentLength > 16_000) return reply(origin, { error: "request_too_large" }, 413);
    const rawBody = await request.text();
    if (rawBody.length > 16_000) return reply(origin, { error: "request_too_large" }, 413);
    const body = JSON.parse(rawBody);
    const provider = body?.provider;
    if (provider !== "openai" && provider !== "gemini") return reply(origin, { error: "invalid_provider" }, 400);
    const summary = cleanSummary(body?.summary);

    const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
    const publishableKey = getPublishableKey();
    const authHeader = request.headers.get("authorization") || "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!supabaseUrl || !publishableKey || !match) return reply(origin, { error: "unauthorized" }, 401);
    const accessToken = match[1];

    const authResponse = await fetch(supabaseUrl + "/auth/v1/user", {
      headers: { "apikey": publishableKey, "Authorization": "Bearer " + accessToken }
    });
    if (!authResponse.ok) return reply(origin, { error: "unauthorized" }, 401);
    const user = await authResponse.json();
    const email = String(user?.email || "").trim().toLowerCase();
    const allowedEmails = (Deno.env.get("AI_ALLOWED_EMAILS") || "")
      .split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (!email || !allowedEmails.includes(email)) return reply(origin, { error: "not_allowed" }, 403);

    const apiKey = Deno.env.get(provider === "openai" ? "OPENAI_API_KEY" : "GEMINI_API_KEY") || "";
    if (!apiKey) return reply(origin, { error: "provider_not_configured" }, 503);
    const model = Deno.env.get(provider === "openai" ? "OPENAI_MODEL" : "GEMINI_MODEL") ||
      (provider === "openai" ? "gpt-6.2-sol" : "gemini-3.8-flash");
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(model)) return reply(origin, { error: "invalid_model" }, 500);

    const quotaResponse = await fetch(supabaseUrl + "/rest/v1/rpc/consume_finance_ai_quota", {
      method: "POST",
      headers: {
        "apikey": publishableKey,
        "Authorization": "Bearer " + accessToken,
        "Content-Type": "application/json"
      },
      body: "{}"
    });
    if (!quotaResponse.ok) return reply(origin, { error: "quota_check_failed" }, 500);
    const hasQuota = await quotaResponse.json();
    if (hasQuota !== true) return reply(origin, { error: "daily_limit_reached" }, 429);

    const instructions = "คุณเป็นผู้ช่วยวิเคราะห์งบการเงินส่วนบุคคล ตอบเป็นภาษาไทย อ่านง่ายและสั้น กระชับ ใช้ตัวเลขจากข้อมูลเท่านั้น ชี้แนวโน้มที่เห็นจริง เสนอ 2-3 วิธีจัดงบที่ทำได้ ไม่ตัดสินผู้ใช้ และไม่ให้คำแนะนำลงทุน ภาษี หรือสินเชื่อ หากข้อมูลไม่พอให้บอกตรง ๆ";
    const prompt = "วิเคราะห์ข้อมูลสรุปรายรับรายจ่ายต่อไปนี้ ให้สรุปภาพรวม จุดสังเกต และแนวทางปรับงบที่ทำได้:\n" + JSON.stringify(summary);
    let analysis = "";

    if (provider === "openai") {
      const response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { "Authorization": "Bearer " + apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          instructions,
          input: prompt,
          max_output_tokens: 900,
          store: false
        })
      });
      if (!response.ok) return reply(origin, { error: "ai_provider_failed" }, 502);
      analysis = extractOpenAIText(await response.json());
    } else {
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
        method: "POST",
        headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: instructions }] },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: 900, temperature: 0.3 }
        })
      });
      if (!response.ok) return reply(origin, { error: "ai_provider_failed" }, 502);
      const payload = await response.json();
      analysis = (payload?.candidates?.[0]?.content?.parts || [])
        .map((part: any) => typeof part?.text === "string" ? part.text : "")
        .filter(Boolean)
        .join("\n")
        .trim();
    }

    if (!analysis) return reply(origin, { error: "empty_ai_response" }, 502);
    return reply(origin, { analysis: analysis.slice(0, 6000) });
  } catch (error) {
    if (error instanceof SyntaxError) return reply(origin, { error: "invalid_json" }, 400);
    const message = error instanceof Error ? error.message : "";`n    if (message.startsWith("invalid summary")) return reply(origin, { error: "invalid_summary" }, 400);
    return reply(origin, { error: "analysis_failed" }, 500);
  }
});
