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

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${apiKey}`,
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

    if (!response.ok || data.error) {
      const errMsg = data?.error?.message || JSON.stringify(data);
      return res.status(200).json({ reply: "خطأ من Google AI: " + errMsg });
    }

    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!reply) {
      return res.status(200).json({ reply: "لم يصل نص من الموديل." });
    }

    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(200).json({ reply: "خطأ في الخادم: " + err.message });
  }
}
