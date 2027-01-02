import crypto from "crypto";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const webhookUrl = process.env.CAREERS_WEBHOOK_URL || process.env.RFQ_WEBHOOK_URL;
  if (!webhookUrl) {
    return res.status(503).json({
      ok: false,
      error: "CAREERS_WEBHOOK_URL is not configured",
    });
  }

  const { fullName, email, phone, department, experience, portfolioOrCv, coverNote } = req.body || {};
  if (!fullName || !email || !phone || !department || !experience) {
    return res.status(400).json({
      ok: false,
      error: "Missing required employment fields",
    });
  }

  const payload = {
    type: "employment",
    fullName: String(fullName).trim(),
    email: String(email).trim(),
    phone: String(phone).trim(),
    department: String(department).trim(),
    experience: String(experience).trim(),
    portfolioOrCv: String(portfolioOrCv || "").trim(),
    coverNote: String(coverNote || "").trim(),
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
        error: data.error || "Failed to forward employment request",
      });
    }

    return res.status(200).json({ ok: true, message: "Employment request submitted" });
  } catch {
    return res.status(502).json({
      ok: false,
      error: "Webhook request failed",
    });
  }
}
