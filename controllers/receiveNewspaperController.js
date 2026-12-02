const { withRetry } = require("../config/db");

const APPLICATION_NAME = "Library";
const MAX_RECEIVED = 100000;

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

const pad = (n) => String(n).padStart(2, "0");
const todayIso = () => {
  const n = new Date();
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
};

// "yyyy-mm-dd" -> "yyyymmdd", or null when it is not a real date.
// A string (not a JS Date) is sent to SQL so mssql's UTC conversion can't shift the day.
function toYmd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (isNaN(d.getTime()) || d.getMonth() !== Number(m[2]) - 1) return null;
  return `${m[1]}${m[2]}${m[3]}`;
}

// GET /api/receive-newspaper/init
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
      return { colleges };
    });
    res.json({ data });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/receive-newspaper/list?college=ABC&date=2026-11-27   (legacy fnShow)
// No temp tables: the grid is computed here and edited in the browser until Save.
exports.list = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    const dateIso = String(req.query.date || "").trim();
    const ymd = toYmd(dateIso);
    if (!college) return res.status(400).json({ message: "Select College Name" });
    if (!ymd) return res.status(400).json({ message: "Invalid date" });

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) return { status: 403 };

      const ex = await pool
        .request()
        .input("college", college)
        .input("d", ymd)
        .query(`
          SELECT COUNT(*) AS c FROM dbo.StockNewspapers
          WHERE CollegeName = @college AND CAST(NewsPaperDate AS date) = CAST(@d AS date)
        `);
      const alreadySaved = Number(ex.recordset[0].c) > 0;

      // saved for this date -> show saved Received values (button = Update)
      if (alreadySaved) {
        const r = await pool
          .request()
          .input("college", college)
          .input("d", ymd)
          .query(`
            SELECT n.SerialNo, n.Title, n.CopiesToReceive, r.Received
            FROM dbo.StockNewsPaper n
            JOIN dbo.StockNewspapers r
              ON r.SerialNo = n.SerialNo AND r.CollegeName = n.CollegeName
             AND CAST(r.NewsPaperDate AS date) = CAST(@d AS date)
            WHERE n.CollegeName = @college
              AND CAST(n.[Date] AS date) <= CAST(@d AS date)
              AND n.SerialNo NOT IN (
                SELECT SerialNo FROM dbo.DeadNewsPapers
                WHERE CollegeName = @college AND SerialNo IS NOT NULL
                  AND CAST([Date] AS date) < CAST(@d AS date)
              )
            ORDER BY n.SerialNo
          `);
        return {
          status: 200,
          mode: "update",
          rows: r.recordset.map((x) => ({
            serialNo: x.SerialNo,
            title: x.Title ?? "",
            copiesToReceive: Number(x.CopiesToReceive ?? 0),
            received: Number(x.Received ?? 0),
          })),
        };
      }

      // nothing saved yet -> every live newspaper; past dates start at 0, today/future at full copies
      const isPast = dateIso < todayIso();
      const r = await pool
        .request()
        .input("college", college)
        .input("d", ymd)
        .query(`
          SELECT n.SerialNo, n.Title, n.CopiesToReceive
          FROM dbo.StockNewsPaper n
          WHERE n.CollegeName = @college
            AND CAST(n.[Date] AS date) <= CAST(@d AS date)
            AND n.SerialNo NOT IN (
              SELECT SerialNo FROM dbo.DeadNewsPapers
              WHERE CollegeName = @college AND SerialNo IS NOT NULL
                AND CAST([Date] AS date) <= CAST(@d AS date)
            )
          ORDER BY n.SerialNo
        `);
      return {
        status: 200,
        mode: isPast ? "update" : "save", // legacy: past date shows "Update", otherwise "Save"
        rows: r.recordset.map((x) => ({
          serialNo: x.SerialNo,
          title: x.Title ?? "",
          copiesToReceive: Number(x.CopiesToReceive ?? 0),
          received: isPast ? 0 : Number(x.CopiesToReceive ?? 0),
        })),
      };
    });

    if (out.status !== 200) return res.status(403).json({ message: "College not in your rights" });
    res.json({ data: { mode: out.mode, rows: out.rows } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/receive-newspaper/save   body: { college, date, rows: [{ serialNo, received }] }
// legacy btnSave: delete the day's rows, then insert them again
exports.save = async (req, res) => {
  try {
    const b = req.body || {};
    const college = String(b.college || "").trim();
    const ymd = toYmd(b.date);
    const rows = Array.isArray(b.rows) ? b.rows : [];

    if (!college) return res.status(400).json({ message: "Select College Name" });
    if (!ymd) return res.status(400).json({ message: "Invalid date" });
    if (!rows.length) return res.status(400).json({ message: "Nothing to save" });

    const received = new Map();
    for (const r of rows) {
      const sr = String(r?.serialNo ?? "").trim();
      const rec = String(r?.received ?? "").trim() || "0"; // legacy: empty -> 0
      if (!/^\d+$/.test(sr)) return res.status(400).json({ message: "Invalid Serial No" });
      if (!/^\d+$/.test(rec) || Number(rec) > MAX_RECEIVED) {
        return res.status(400).json({ message: "Enter Numeric Value" });
      }
      received.set(Number(sr), Number(rec));
    }

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) {
        return { status: 403, message: "College not in your rights" };
      }

      // Title and CopiesToReceive always come from the master table, never from the browser
      const serials = [...received.keys()];
      const rq = pool.request().input("college", college);
      const inSql = inList(rq, serials, "s");
      const m = await rq.query(`
        SELECT SerialNo, Title, CopiesToReceive FROM dbo.StockNewsPaper
        WHERE CollegeName = @college AND SerialNo IN (${inSql})
      `);
      const master = new Map(m.recordset.map((x) => [Number(x.SerialNo), x]));
      for (const sr of serials) {
        if (!master.has(sr)) return { status: 400, message: `Serial No ${sr} not found` };
      }

      const tx = pool.transaction();
      await tx.begin();
      try {
        await tx
          .request()
          .input("college", college)
          .input("d", ymd)
          .query(`
            DELETE FROM dbo.StockNewspapers
            WHERE CollegeName = @college AND CAST(NewsPaperDate AS date) = CAST(@d AS date)
          `);

        for (const sr of serials) {
          const row = master.get(sr);
          await tx
            .request()
            .input("CollegeName", college)
            .input("d", ymd)
            .input("SerialNo", sr)
            .input("Title", row.Title)
            .input("Received", received.get(sr))
            .input("User", String(req.user.userName))
            .input("CopiesToReceive", row.CopiesToReceive)
            .query(`
              INSERT INTO dbo.StockNewspapers
                (CollegeName, NewsPaperDate, SerialNo, Title, Received, [User], CopiesToReceive)
              VALUES
                (@CollegeName, CAST(@d AS datetime), @SerialNo, @Title, @Received, @User, @CopiesToReceive)
            `);
        }
        await tx.commit();
        return { status: 200 };
      } catch (e) {
        await tx.rollback();
        throw e;
      }
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({ message: "Record added successfully" });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};