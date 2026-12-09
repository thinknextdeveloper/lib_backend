const { withRetry, sql } = require("../config/db");

function getTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

async function fetchOverdueRows(pool, collegeName) {
  const todayIso = getTodayIso();
  const result = await pool
    .request()
    .input("CollegeName", sql.VarChar, collegeName)
    .input("TodayDate", sql.Date, todayIso)
    .query(`
      SELECT
        IssueRegister.IDNo,
        Admissions.StudentName,
        Admissions.StudentMobileNo,
        IssueRegister.AccessionNo,
        IssueRegister.Title,
        IssueRegister.Author
      FROM dbo.IssueRegister AS IssueRegister
      INNER JOIN dbo.Admissions AS Admissions
        ON IssueRegister.IDNo = Admissions.IDNo
      WHERE IssueRegister.CollegeName = @CollegeName
        AND IssueRegister.LastReturnDate < CAST(@TodayDate AS DATETIME)
    `);
  return result.recordset || [];
}

// GET /api/book-over-date?collegeName=...
exports.getBookOverDate = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    const data = await withRetry(async (pool) => {
      const [rows, routesRes] = await Promise.all([
        fetchOverdueRows(pool, collegeName),
        pool.request().query(`
          SELECT DISTINCT Routes
          FROM dbo.MasterRoutes
          WHERE Routes IS NOT NULL AND LTRIM(RTRIM(Routes)) <> ''
          ORDER BY Routes ASC
        `),
      ]);

      const routes = (routesRes.recordset || [])
        .map((r) => (r.Routes != null ? String(r.Routes).trim() : ""))
        .filter(Boolean);

      return {
        collegeName,
        totalRecords: rows.length,
        rows,
        routes: rows.length > 0 ? routes : [],
      };
    });

    return res.json({
      success: true,
      data,
      message: data.rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error loading book over date records:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading overdue books" });
  }
};

async function postSmsGateway(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(url, {
      method: "POST",
      signal: controller.signal,
    });
    const text = await resp.text();
    return { ok: resp.ok, status: resp.status, body: text };
  } finally {
    clearTimeout(timer);
  }
}

// POST /api/book-over-date/send  body: { collegeName, route }
exports.sendOverdueSms = async (req, res) => {
  try {
    const collegeName = String(req.body?.collegeName || "").trim();
    const route = String(req.body?.route || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    if (!route) {
      return res
        .status(400)
        .json({ success: false, message: "Please specify Route" });
    }

    const { rows, senderName } = await withRetry(async (pool) => {
      const [overdueRows, senderRes] = await Promise.all([
        fetchOverdueRows(pool, collegeName),
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT TOP 1 SenderName
            FROM dbo.MasterSenderNames
            WHERE CollegeName = @CollegeName
          `),
      ]);

      const sender =
        senderRes.recordset?.[0]?.SenderName != null
          ? String(senderRes.recordset[0].SenderName).trim()
          : "";

      return { rows: overdueRows, senderName: sender };
    });

    if (rows.length === 0) {
      return res.json({
        success: true,
        data: { sentCount: 0, skippedCount: 0, failedCount: 0 },
        message: "No record found to send SMS.",
      });
    }

    const gatewayUrl =
      process.env.SMS_GATEWAY_URL || "http://www.bssindia.co.in/testresponse.aspx";
    const username = process.env.SMS_USERNAME || "sasiitr";
    const password = process.env.SMS_PASSWORD || "sasmohali";

    let sentCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    for (const r of rows) {
      const mobile = r.StudentMobileNo != null ? String(r.StudentMobileNo).trim() : "";
      if (!/^\d{10}$/.test(mobile)) {
        skippedCount += 1;
        continue;
      }

      const fullName = r.StudentName != null ? String(r.StudentName).trim() : "";
      const firstName = fullName ? fullName.split(/\s+/)[0] : "";
      const titleName = r.Title != null ? String(r.Title).trim() : "";
      const msgText = `Dear ${firstName}, Overdue Book in your account is ${titleName}. Kindly submit to avoid fine further.`;

      const qs = new URLSearchParams({
        user: username,
        pwd: password,
        To: `91${mobile}`,
        msg: msgText,
        sender: senderName,
        MyRoute: route,
      });

      try {
        await postSmsGateway(`${gatewayUrl}?${qs.toString()}`);
        sentCount += 1;
      } catch (smsErr) {
        console.error(`SMS failed for ${mobile}:`, smsErr.message);
        failedCount += 1;
      }
    }

    if (sentCount === 0 && failedCount > 0) {
      return res.status(502).json({
        success: false,
        message: `SMS gateway error: failed to send ${failedCount} message(s)`,
        data: { sentCount, skippedCount, failedCount },
      });
    }

    return res.json({
      success: true,
      data: { sentCount, skippedCount, failedCount },
      message: "SMS has been sent successfully",
    });
  } catch (err) {
    console.error("Error sending book over date SMS:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error sending SMS" });
  }
};
