const { withRetry } = require("../config/db");

const APPLICATION_NAME = "Library";
const ROUTES = ["Route1", "Route2"];
const MAX_MESSAGE_LENGTH = 1000;
const GATEWAY_TIMEOUT_MS = 15000;

const inList = (request, values, prefix) =>
  values
    .map((v, i) => {
      request.input(`${prefix}${i}`, v);
      return `@${prefix}${i}`;
    })
    .join(",");

async function getAssignedColleges(pool, user) {
  const r = await pool
    .request()
    .input("userName", String(user.userName))
    .input("app", APPLICATION_NAME)
    .query(`
      SELECT DISTINCT CollegeName
      FROM dbo.UserMaster
      WHERE UserName = @userName AND ApplicationName = @app AND CollegeName IS NOT NULL
    `);
  const list = r.recordset.map((x) => x.CollegeName);
  return list.length ? list : user.collegeName ? [user.collegeName] : [];
}

async function hasCollegeAccess(pool, user, college) {
  const assigned = await getAssignedColleges(pool, user);
  return assigned.includes(college);
}

// legacy GetSenderName()
async function getSenderName(pool, college) {
  const r = await pool
    .request()
    .input("college", college)
    .query(`SELECT TOP (1) SenderName FROM dbo.MasterSenderNames WHERE CollegeName = @college`);
  return String(r.recordset[0]?.SenderName ?? "").trim();
}

// legacy SendSMS(): the gateway takes everything in the query string of a POST.
// Credentials come from the environment (SMS_GATEWAY_URL, SMS_USER, SMS_PASSWORD), not from code.
async function callGateway({ mobile, message, sender, route }) {
  const base = process.env.SMS_GATEWAY_URL;
  const user = process.env.SMS_USER;
  const pwd = process.env.SMS_PASSWORD;
  if (!base || !user || !pwd) throw new Error("SMS gateway is not configured");

  const params = new URLSearchParams({
    user,
    pwd,
    To: `91${mobile}`,
    msg: message,
    sender,
    MyRoute: route,
  });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GATEWAY_TIMEOUT_MS);
  try {
    const resp = await fetch(`${base}?${params.toString()}`, { method: "POST", signal: ctrl.signal });
    return String(await resp.text());
  } finally {
    clearTimeout(timer);
  }
}

// GET /api/send-sms/init
exports.init = async (req, res) => {
  try {
    const data = await withRetry(async (pool) => {
      const assigned = await getAssignedColleges(pool, req.user);
      let colleges = [];
      if (assigned.length) {
        const rq = pool.request();
        const inSql = inList(rq, assigned, "c");
        const r = await rq.query(`
          SELECT DISTINCT CollegeName FROM dbo.MasterCourse
          WHERE CollegeName IN (${inSql}) ORDER BY CollegeName
        `);
        colleges = r.recordset.map((x) => x.CollegeName).filter(Boolean);
      }
      return { colleges, routes: ROUTES };
    });
    res.json({ data });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/send-sms/send   body: { college, mobile, message, route }
exports.send = async (req, res) => {
  try {
    const b = req.body || {};
    const college = String(b.college || "").trim();
    const mobile = String(b.mobile || "").trim();
    const message = String(b.message ?? "");
    const route = String(b.route || "").trim();

    if (!college) return res.status(400).json({ message: "Select College Name" });
    if (!/^\d{10}$/.test(mobile)) return res.status(400).json({ message: "Enter valid 10 digit Mobile No." });
    if (!message.trim()) return res.status(400).json({ message: "Please write some messsage to send" });
    if (message.length > MAX_MESSAGE_LENGTH) {
      return res.status(400).json({ message: `Message cannot be more than ${MAX_MESSAGE_LENGTH} characters` });
    }
    if (!route) return res.status(400).json({ message: "Select Route value" });
    if (!ROUTES.includes(route)) return res.status(400).json({ message: "Select Route value" });

    const sender = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) return null;
      return getSenderName(pool, college);
    });
    if (sender === null) return res.status(403).json({ message: "College not in your rights" });

    let reply;
    try {
      reply = await callGateway({ mobile, message, sender, route });
    } catch (e) {
      console.error("SMS gateway error:", e.message);
      const msg = e.message === "SMS gateway is not configured" ? e.message : "Message could not be Sent Successfully";
      return res.status(e.message === "SMS gateway is not configured" ? 500 : 502).json({ message: msg });
    }

    // legacy: Route1 succeeds only when the gateway answers "1701..."; Route2 is always reported as sent
    const ok = route === "Route1" ? reply.slice(0, 4) === "1701" : true;
    if (!ok) {
      console.error("SMS gateway rejected message:", reply.slice(0, 200));
      return res.status(502).json({ message: "Message could not be Sent Successfully" });
    }

    res.json({ message: "Message has been sent Successfully" });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};