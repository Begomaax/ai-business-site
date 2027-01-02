import crypto from "crypto";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const webhookUrl = process.env.RFQ_WEBHOOK_URL;
  if (!webhookUrl) {
    return res.status(500).json({
      ok: false,
      error: "RFQ_WEBHOOK_URL is not configured",
    });
  }

  const { company, email, product, incoterms, notes } = req.body || {};
  if (!company || !email || !product || !incoterms) {
    return res.status(400).json({
      ok: false,
      error: "Missing required RFQ fields",
    });
  }

  const payload = {
    company: String(company).trim(),
    email: String(email).trim(),
    product: String(product).trim(),
    incoterms: String(incoterms).trim(),
    notes: String(notes || "").trim(),
    secret: process.env.RFQ_WEBHOOK_SECRET || "",
    requestId: crypto.randomUUID(),
  };

  try {
    const upstream = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const text = await upstream.text();
    let data = {};
    try {
      data = JSON.parse(text);
    } catch {
      data = { ok: upstream.ok };
    }

    if (!upstream.ok || data.ok === false) {
      return res.status(502).json({
        ok: false,
        error: data.error || "Failed to forward RFQ to webhook",
      });
    }

    return res.status(200).json({ ok: true, message: "RFQ submitted" });
  } catch {
    return res.status(502).json({
      ok: false,
      error: "Webhook request failed",
    });
  }
}
```[cite: 6]
