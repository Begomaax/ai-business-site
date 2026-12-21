export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "Missing GEMINI_API_KEY" });
  }

  try {
    const { message } = req.body || {};
    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `أنت موظف مبيعات وخدمة عملاء ذكي لموقع تجاري متخصص في الوساطة التجارية وتصدير الحاصلات الزراعية المصرية (فواكه وخضروات للخليج وأوروبا وشمال أفريقيا). أجب باختصار واحترافية واطلب بيانات العميل (الاسم، الدولة، المنتج، الكمية، وسيلة التواصل) عند الجدية. رسالة العميل: ${message}`
                }
              ]
            }
          ]
        })
      }
    );

    const data = await response.json();
    const reply =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ||
      "عذراً، لم أتمكن من الرد الآن.";

    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(500).json({ error: "Server error", details: err.message });
  }
}
