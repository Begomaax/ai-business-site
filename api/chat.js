const rateLimitMap = new Map();
const WINDOW_MS = 60_000; // دقيقة واحدة
const MAX_REQUESTS = 15; // أقصى عدد طلبات لكل IP في الدقيقة

function isRateLimited(ip) {
  const now = Date.now();
  const entry = rateLimitMap.get(ip) || { count: 0, resetAt: now + WINDOW_MS };

  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + WINDOW_MS;
  }

  entry.count += 1;
  rateLimitMap.set(ip, entry);
  return entry.count > MAX_REQUESTS;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const ip =
    req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    "unknown";

  if (isRateLimited(ip)) {
    return res.status(429).json({
      reply: "تم تجاوز الحد المسموح من الطلبات مؤقتاً. يرجى المحاولة بعد دقيقة."
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(200).json({ reply: "خطأ: مفتاح GEMINI_API_KEY غير مضاف في Vercel." });
  }

  const sheetWebhookUrl = process.env.SHEETS_WEBHOOK_URL || "";

  try {
    const { message, history = [], lead = null } = req.body || {};
    const cleanMessage = typeof message === "string" ? message.trim().slice(0, 1200) : "";

    if (!cleanMessage) {
      return res.status(400).json({ reply: "الرسالة فارغة." });
    }

    const transcript = Array.isArray(history)
      ? history
          .slice(-6)
          .map((m) => `${m.role === "assistant" ? "الموظف" : "العميل"}: ${String(m.text || "").slice(0, 400)}`)
          .join("\n")
      : "";

    const promptText = [
      "أنت موظف مبيعات وخدمة عملاء ذكي لموقع NileHarvest Global المتخصص في الوساطة التجارية وتصدير الحاصلات الزراعية المصرية (فواكه وخضروات للخليج وأوروبا وشمال أفريقيا).",
      "أجب باختصار واحترافية وبنفس لغة العميل (عربي أو إنجليزي)، وبدون استخدام رموز Markdown مثل **.",
      "اطلب بيانات العميل (الاسم، الدولة، المنتج، الكمية، وسيلة التواصل) عند الجدية.",
      transcript ? `سياق المحادثة السابقة:\n${transcript}` : "",
      `رسالة العميل الحالية: ${cleanMessage}`
    ]
      .filter(Boolean)
      .join("\n\n");

    const models = ["gemini-3.8-flash", "gemini-2.5-flash"];
    let reply = "";

    for (const model of models) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: promptText }] }]
            })
          }
        );

        const data = await response.json();
        const candidateText = data?.candidates?.[0]?.content?.parts?.[0]?.text;

        if (response.ok && candidateText) {
          reply = candidateText.replace(/\*\*/g, "").trim();
          break;
        }

        const lastError = data?.error?.message || "";
        const isBusy =
          response.status === 429 ||
          response.status === 503 ||
          /high demand|overloaded|quota|rate/i.test(lastError);

        if (!isBusy) break;
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      }
      if (reply) break;
    }

    if (!reply) {
      reply = "الخدمة مضغوطة مؤقتاً، يرجى المحاولة بعد ثوانٍ.";
    }

    if (sheetWebhookUrl) {
      try {
        await fetch(sheetWebhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: cleanMessage,
            reply,
            country: lead?.country || "",
            product: lead?.product || "",
            qty: lead?.qty || "",
            contact: lead?.contact || "",
            status: lead ? "Quote Request" : "Logged from Site"
          })
        });
      } catch (sheetErr) {}
    }

    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(200).json({ reply: "خطأ في الخادم: " + err.message });
  }
}
