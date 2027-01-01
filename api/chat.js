const rateMap = new Map();
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 15;

function getClientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.length > 0) {
    return xff.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

function isRateLimited(ip) {
  const now = Date.now();
  const entry = rateMap.get(ip);
  if (!entry || now - entry.start > WINDOW_MS) {
    rateMap.set(ip, { start: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_REQUESTS;
}

function sanitizeText(value, maxLen = 600) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

async function callGemini(message, history, lead) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return "تم استلام رسالتك؛ يرجى ضبط مفتاح GEMINI_API_KEY على Vercel لتفعيل الرد التلقائي.";
  }

  const contents = [];
  if (Array.isArray(history)) {
    for (const item of history.slice(-6)) {
      if (!item || !item.text) continue;
      contents.push({
        role: item.role === "assistant" ? "model" : "user",
        parts: [{ text: sanitizeText(item.text, 500) }]
      });
    }
  }

  const leadContext = lead
    ? `\nRFQ Details: Name=${sanitizeText(lead.name, 100)}, Country=${sanitizeText(lead.country, 100)}, Product=${sanitizeText(lead.product, 100)}, Qty=${sanitizeText(lead.qty, 80)}, Contact=${sanitizeText(lead.contact, 120)}`
    : "";

  contents.push({
    role: "user",
    parts: [{ text: `${sanitizeText(message, 800)}${leadContext}` }]
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text: `You are Nile Harvest Global's B2B export brokerage advisor for Egyptian agricultural produce (Citrus, Potatoes, Strawberries, Grapes, Pomegranates).
Rules:
1. Reply concisely in the user's exact language (Arabic or English).
2. Always keep answers practical, trade-focused, and clear on Incoterms (FOB / CIF), packaging, and 20ft/40ft Reefer capacity.
3. If the buyer has NOT yet provided all four items—(1) Commodity, (2) Quantity/Containers, (3) Destination Port/Country, (4) WhatsApp or Email—politely ask for the missing items in short bullet points so we can prepare a formal RFQ quote.
4. When an RFQ is submitted, confirm the key details briefly and mention direct desk contacts: Phone/WhatsApp +201118027272, Email nileharvestglobal@gmail.com, Facebook: Nile Harvest Global.`
            }]
          },
          contents
        })
      }
    );

    if (!res.ok) {
      console.error("Gemini API error status:", res.status);
      return "تم استلام طلبك. سيتواصل معك فريق التصدير لتأكيد المواصفات والأسعار.";
    }

    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return text ? text.trim() : "تم استلام طلبك بنجاح.";
  } catch (err) {
    console.error("Gemini fetch failed:", err?.name || err?.message);
    return "تم استلام طلبك؛ يرجى المحاولة مرة أخرى لتفاصيل إضافية.";
  } finally {
    clearTimeout(timer);
  }
}

async function postToSheets(payload, timeoutMs = 2500) {
  const webhookUrl = process.env.SHEETS_WEBHOOK_URL;
  if (!webhookUrl) {
    return { logged: false, reason: "missing_webhook" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "follow",
      signal: controller.signal,
      body: JSON.stringify(payload)
    });
    return { logged: res.ok, status: res.status };
  } catch (err) {
    console.error("Sheets webhook error:", err?.name || err?.message);
    return { logged: false, reason: err?.name || "error" };
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const ip = getClientIp(req);
  if (isRateLimited(ip)) {
    return res.status(429).json({ error: "Rate limit exceeded" });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: "Invalid JSON body" });
    }
  }

  const message = sanitizeText(body?.message, 800);
  if (!message) {
    return res.status(400).json({ error: "Message is required" });
  }

  const history = Array.isArray(body?.history) ? body.history.slice(-6) : [];
  const lead = body?.lead && typeof body.lead === "object"
    ? {
        name: sanitizeText(body.lead.name, 100),
        country: sanitizeText(body.lead.country, 100),
        product: sanitizeText(body.lead.product, 100),
        qty: sanitizeText(body.lead.qty, 80),
        contact: sanitizeText(body.lead.contact, 120)
      }
    : null;

  const reply = await callGemini(message, history, lead);

  const sheetPayload = {
    date: new Date().toISOString(),
    type: lead ? "RFQ" : "CHAT",
    message,
    reply,
    name: lead?.name || "",
    country: lead?.country || "",
    product: lead?.product || "",
    qty: lead?.qty || "",
    contact: lead?.contact || ""
  };

  const sheetResult = await postToSheets(sheetPayload, lead ? 3500 : 1800);

  return res.status(200).json({
    reply,
    logged: Boolean(sheetResult.logged)
  });
}
