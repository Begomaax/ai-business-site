import crypto from "crypto";

const ADMIN_EMAILS = new Set([
  "hileharvestglobal@gmail.com",
  "mostafaelbagorey@gmail.com",
]);

const REVOKED_EMAILS = new Set([
  "begomaax@gmail.com",
]);

function signSession(payload, secret) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret) {
    return res.status(500).json({
      ok: false,
      error: "ADMIN_SESSION_SECRET is not configured",
    });
  }

  const { email, accessCode } = req.body || {};
  const normalizedEmail = String(email || "").trim().toLowerCase();

  if (
    !normalizedEmail ||
    REVOKED_EMAILS.has(normalizedEmail) ||
    !ADMIN_EMAILS.has(normalizedEmail)
  ) {
    return res.status(403).json({
      ok: false,
      authorized: false,
      error: "Unauthorized: admin access denied",
    });
  }

  const expectedCode = process.env.ADMIN_ACCESS_CODE;
  if (expectedCode && String(accessCode || "") !== expectedCode) {
    return res.status(401).json({
      ok: false,
      authorized: false,
      error: "Invalid admin access code",
    });
  }

  const expiresAt = Date.now() + 1000 * 60 * 60 * 12;
  const token = signSession(
    { email: normalizedEmail, role: "admin", exp: expiresAt },
    secret
  );

  res.setHeader(
    "Set-Cookie",
    `nhg_admin_session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200`
  );

  return res.status(200).json({
    ok: true,
    authorized: true,
    email: normalizedEmail,
    expiresAt,
  });
}
