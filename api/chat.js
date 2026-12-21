export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(200).json({ reply: "خطأ: مفتاح GEMINI_API_KEY غير مضاف في Vercel." });
  }

  try {
    const { message } = req.body || {};
    if (!message) {
      return res.status(400).json({ reply: "الرسالة فارغة." });
    }

    const models = ["gemini-3.8-flash", "gemini-2.5-flash"];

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
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;

        if (response.ok && reply) {
          return res.status(200).json({ reply });
        }

        const lastError = data?.error?.message || "";
        const isBusy =
          response.status === 429 ||
          response.status === 503 ||
          /high demand|overloaded|quota|rate/i.test(lastError);

        if (!isBusy) break;
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      }
    }

    return res.status(200).json({
      reply: "الخدمة مضغوطة مؤقتاً، يرجى المحاولة بعد ثوانٍ."
    });
  } catch (err) {
    return res.status(200).json({ reply: "خطأ في الخادم: " + err.message });
  }
}
