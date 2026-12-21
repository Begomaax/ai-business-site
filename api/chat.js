export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(200).json({ reply: "خطأ: مفتاح GEMINI_API_KEY غير مضاف في Vercel." });
  }

  const sheetWebhookUrl = process.env.SHEETS_WEBHOOK_URL || "https://script.google.com/macros/s/AKfycbyop5WzkS2OG68Y4L8QpCuqBNkXMiPXAvYma9ES-1eQGMih8HqVEdjh656OTnSh_BR9UQ/exec";

  try {
    const { message } = req.body || {};
    if (!message) {
      return res.status(400).json({ reply: "الرسالة فارغة." });
    }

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
              contents: [
                {
                  role: "user",
                  parts: [
                    {
                      text: `أنت موظف مبيعات وخدمة عملاء ذكي لموقع تجاري متخصص في الوساطة التجارية وتصدير الحاصلات الزراعية المصرية (فواكه وخضروات للخليج وأوروبا وشمال أفريقيا). أجب باختصار واحترافية وبنفس لغة العميل (عربي أو إنجليزي)، واطلب بيانات العميل (الاسم، الدولة، المنتج، الكمية، وسيلة التواصل) عند الجدية. رسالة العميل: ${message}`
                    }
                  ]
                }
              ]
            })
          }
        );

        const data = await response.json();
        const candidateText = data?.candidates?.[0]?.content?.parts?.[0]?.text;

        if (response.ok && candidateText) {
          reply = candidateText;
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

    // إرسال السجل تلقائياً إلى Google Sheets (موظف العمليات)
    if (sheetWebhookUrl && !sheetWebhookUrl.includes("PASTE_YOUR_WEB_APP_URL_HERE")) {
      try {
        await fetch(sheetWebhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message,
            reply,
            country: "",
            product: "",
            status: "Logged from Site"
          })
        });
      } catch (sheetErr) {
        // لا نوقف رد العميل إذا تأخر الجدول
      }
    }

    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(200).json({ reply: "خطأ في الخادم: " + err.message });
  }
}
