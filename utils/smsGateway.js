// utils/smsGateway.js
// Gateway settings come from the environment, never from source code:
//   SMS_GATEWAY_URL, SMS_USER, SMS_PASSWORD
const GATEWAY_TIMEOUT_MS = 15000;

const isConfigured = () =>
  !!(process.env.SMS_GATEWAY_URL && process.env.SMS_USER && process.env.SMS_PASSWORD);

// legacy GetSenderName()
async function getSenderName(pool, college) {
  const r = await pool
    .request()
    .input("college", college)
    .query(`SELECT TOP (1) SenderName FROM dbo.MasterSenderNames WHERE CollegeName = @college`);
  return String(r.recordset[0]?.SenderName ?? "").trim();
}

// legacy SendSMS(): the gateway takes everything in the query string of a POST
async function callGateway({ mobile, message, sender, route }) {
  if (!isConfigured()) throw new Error("SMS gateway is not configured");

  const params = new URLSearchParams({
    user: process.env.SMS_USER,
    pwd: process.env.SMS_PASSWORD,
    To: `91${mobile}`,
    msg: message,
    sender,
    MyRoute: route,
  });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GATEWAY_TIMEOUT_MS);
  try {
    const resp = await fetch(`${process.env.SMS_GATEWAY_URL}?${params.toString()}`, {
      method: "POST",
      signal: ctrl.signal,
    });
    return String(await resp.text());
  } finally {
    clearTimeout(timer);
  }
}

// legacy rule: Route1 succeeds only when the gateway answers "1701..."; other routes are reported as sent
const isSent = (route, reply) => (route === "Route1" ? String(reply).slice(0, 4) === "1701" : true);

module.exports = { isConfigured, getSenderName, callGateway, isSent };