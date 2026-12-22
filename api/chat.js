const rateLimitMap = new Map();
const WINDOW_MS = 60_000;
const MAX_REQ_PER_MIN = 15;

function getClientIp(req) {
  const xff = req.headers?.["x-forwarded-for"];
  if (typeof xff === "string" && xff.length > 0) {
    return xff.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

function isRateLimited(ip) {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);
  if (!entry || now - entry.windowStart > WINDOW_MS) {
    rateLimitMap.set(ip, { windowStart: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_REQ_PER_MIN;
}

function sanitizeText(val, maxLen = 500) {
  if (typeof val !== "string") return "";
  return val.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, maxLen);
}

async function fetchWithTimeout(url, options, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function postToSheets(payload) {
  const url = process.env.SHEETS_WEBHOOK_URL;
  if (!url) return;

  try {
    await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      },
      4000
    );
  } catch {
    // تجاهل أخطاء المهلة أو الشبكة حتى لا تعطل استجابة العميل
  }
}

async function generateGeminiReply(message, history, isRfq) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return isRfq
      ? "تم استلام طلب عرض السعر وسيتواصل معك فريق التصدير قريباً."
      : "أهلاً بك في NileHarvest Global. يرجى تحديد المحصول والكمية وميناء الوصول.";
  }

  const contents = [];
  if (Array.isArray(history)) {
    for (const item of history.slice(-6)) {
      if (!item || typeof item.text !== "string") continue;
      contents.push({
        role: item.role === "assistant" ? "model" : "user",
        parts: [{ text: sanitizeText(item.text, 600) }]
      });
    }
  }
  contents.push({ role: "user", parts: [{ text: message }] });

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const systemInstruction =
    "You are the bilingual (AR/EN) export advisor for NileHarvest Global, an Egyptian agricultural brokerage. " +
    "Reply concisely in the user's language with practical FOB/CIF guidance and packing/shipping clarifications.";

  const response = await fetchWithTimeout(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          maxOutputTokens: isRfq ? 180 : 320,
          temperature: 0.4
        }
      })
    },
    8000
  );

  if (!response.ok) {
    throw new Error(`Gemini HTTP ${response.status}`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  return text
    ? text.trim()
    : isRfq
      ? "تم استلام طلب عرض السعر وسيقوم فريق التصدير بمراجعته."
      : "يرجى تزويدي بتفاصيل المحصول والكمية وميناء الوصول.";
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const ip = getClientIp(req);
  if (isRateLimited(ip)) {
    return res.status(429).json({ error: "Rate limit exceeded (15 req/min)" });
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const message = sanitizeText(body.message, 1000);
  if (!message) {
    return res.status(400).json({ error: "Message is required" });
  }

  const lead = body.lead && typeof body.lead === "object" ? body.lead : null;
  const isRfq = Boolean(lead);

  const country = sanitizeText(lead?.country, 120);
  const product = sanitizeText(lead?.product, 160);
  const qty = sanitizeText(lead?.qty, 80);
  const contact = sanitizeText(lead?.contact, 160);
  const name = sanitizeText(lead?.name, 140);

  let reply;
  try {
    reply = await generateGeminiReply(message, body.history, isRfq);
  } catch {
    reply = isRfq
      ? "تم تسجيل طلب عرض السعر مبدئياً وسيتواصل معك فريق التصدير قريباً."
      : "نواجه ضغطاً مؤقتاً؛ يمكنك إرسال تفاصيل المحصول والكمية وميناء الوصول في نموذج RFQ.";
  }

  const sheetPayload = {
    Date: new Date().toISOString(),
    Message: name ? `${name} — ${message}` : message,
    "AI Reply": reply,
    Country: country,
    Product: product,
    Qty: qty,
    Contact: contact,
    Status: isRfq ? "Quote Request" : "Chat Inquiry"
  };

  // إرسال غير حاجز بدون الاعتماد على حزمة خارجية قد تكسر البناء
  void postToSheets(sheetPayload);

  return res.status(200).json({ reply, logged: true });
}
