const { withRetry } = require("../config/db");
const { isConfigured, getSenderName, callGateway, isSent } = require("../utils/smsGateway");

const APPLICATION_NAME = "Library";
const MAX_ROWS = 2000;
const CONCURRENCY = 5; // gateway calls in flight at once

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

// legacy addRoutes()
async function getRoutes(pool) {
  const r = await pool.request().query(`
    SELECT DISTINCT Routes FROM dbo.MasterRoutes WHERE Routes IS NOT NULL ORDER BY Routes
  `);
  return r.recordset.map((x) => String(x.Routes));
}

// legacy showData(): students whose book is due back tomorrow (by the database clock)
async function fetchDue(pool, college) {
  const r = await pool
    .request()
    .input("college", college)
    .query(`
      SELECT TOP (${MAX_ROWS})
        i.IDNo, a.StudentName, a.StudentMobileNo, i.AccessionNo, i.Title, i.Author
      FROM dbo.IssueRegister i
      JOIN dbo.Admissions a ON i.IDNo = a.IDNo
      WHERE i.CollegeName = @college
        AND CAST(i.LastReturnDate AS date) = CAST(DATEADD(day, 1, GETDATE()) AS date)
      ORDER BY a.StudentName, i.AccessionNo
    `);
  const d = await pool
    .request()
    .query(`SELECT CONVERT(varchar(10), DATEADD(day, 1, GETDATE()), 103) AS d`);

  return {
    returnDate: d.recordset[0].d, // dd/mm/yyyy
    rows: r.recordset.map((x) => ({
      idNo: x.IDNo != null ? String(x.IDNo).trim() : "",
      studentName: x.StudentName ?? "",
      mobileNo: x.StudentMobileNo != null ? String(x.StudentMobileNo).trim() : "",
      accessionNo: x.AccessionNo != null ? String(x.AccessionNo) : "",
      title: x.Title ?? "",
      author: x.Author ?? "",
    })),
  };
}

// GET /api/book-reminder/init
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
      return { colleges, routes: await getRoutes(pool) };
    });
    res.json({ data });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/book-reminder/list?college=ABC
exports.list = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    if (!college) return res.status(400).json({ message: "Select College Name" });

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) return null;
      return fetchDue(pool, college);
    });
    if (!out) return res.status(403).json({ message: "College not in your rights" });
    res.json({ data: out });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/book-reminder/send   body: { college, route }
// The list is recomputed here; the browser never supplies who gets an SMS.
exports.send = async (req, res) => {
  try {
    const college = String(req.body?.college || "").trim();
    const route = String(req.body?.route || "").trim();
    if (!college) return res.status(400).json({ message: "Select College Name" });
    if (!route) return res.status(400).json({ message: "Please specify Route" });
    if (!isConfigured()) return res.status(500).json({ message: "SMS gateway is not configured" });

    const ctx = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) return { status: 403 };
      const routes = await getRoutes(pool);
      if (!routes.includes(route)) return { status: 400 };
      const sender = await getSenderName(pool, college);
      const due = await fetchDue(pool, college);
      return { status: 200, sender, ...due };
    });

    if (ctx.status === 403) return res.status(403).json({ message: "College not in your rights" });
    if (ctx.status === 400) return res.status(400).json({ message: "Please specify Route" });
    if (!ctx.rows.length) {
      return res.json({ message: "No record found to send SMS.", data: { total: 0, sent: 0, failed: 0, skipped: 0 } });
    }

    // one SMS per issued book, only to valid 10-digit mobile numbers (as in the legacy form)
    const jobs = [];
    let skipped = 0;
    for (const r of ctx.rows) {
      if (!/^\d{10}$/.test(r.mobileNo)) {
        skipped++;
        continue;
      }
      const first = r.studentName.trim().split(/\s+/)[0] || "Student";
      const title = r.title || "your book";
      jobs.push({
        mobile: r.mobileNo,
        message: `Dear ${first}, Last return date of Book ${title} is ${ctx.returnDate}. Kindly submit Book to avoid fine.`,
      });
    }

    let sent = 0;
    let failed = 0;
    for (let i = 0; i < jobs.length; i += CONCURRENCY) {
      const batch = jobs.slice(i, i + CONCURRENCY);
      const results = await Promise.allSettled(
        batch.map((j) => callGateway({ mobile: j.mobile, message: j.message, sender: ctx.sender, route }))
      );
      results.forEach((r) => {
        if (r.status === "fulfilled" && isSent(route, r.value)) sent++;
        else {
          failed++;
          console.error(
            "Reminder SMS failed:",
            r.status === "rejected" ? r.reason?.message : String(r.value).slice(0, 200)
          );
        }
      });
    }

    const message = !jobs.length
      ? "No valid mobile numbers found to send SMS."
      : failed === 0
      ? "SMS has been sent successfully"
      : `SMS sent to ${sent} of ${jobs.length}, ${failed} failed`;

    res.json({ message, data: { total: ctx.rows.length, sent, failed, skipped } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};