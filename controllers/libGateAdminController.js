const { withRetry } = require("../config/db");

const APPLICATION_NAME = "Library";
const MAX_ROWS = 500;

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

// "yyyy-mm-dd" -> "yyyymmdd" (language-safe in SQL Server), or null if not a real date.
// A string is sent instead of a JS Date because mssql serialises Dates in UTC (can shift the day in IST).
function toYmd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (isNaN(d.getTime()) || d.getMonth() !== Number(m[2]) - 1) return null;
  return `${m[1]}${m[2]}${m[3]}`;
}

// photo from Admissions (10-digit ID) or Staff (6-digit ID), as in legacy showimage()
async function getPhoto(pool, idNo) {
  const id = String(idNo ?? "").trim();
  let table;
  if (id.length === 10) table = "Admissions";
  else if (id.length === 6) table = "Staff";
  else return null;

  const r = await pool
    .request()
    .input("id", id)
    .query(`SELECT TOP (1) Snap FROM dbo.${table} WHERE IDNo = @id`);
  const buf = r.recordset[0]?.Snap;
  if (!buf || !buf.length) return null;

  let mime = "image/jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50) mime = "image/png";
  else if (buf[0] === 0x47 && buf[1] === 0x49) mime = "image/gif";
  else if (buf[0] === 0x42 && buf[1] === 0x4d) mime = "image/bmp";
  return `data:${mime};base64,${Buffer.from(buf).toString("base64")}`;
}

// today's gate entries (legacy getdetail) or a date-range search (legacy SearchDetail)
async function queryEntries(pool, assigned, opts = {}) {
  if (!assigned.length) return [];
  const rq = pool.request();
  const inSql = inList(rq, assigned, "c");
  let where = `CollegeName IN (${inSql})`;

  if (opts.today) {
    where += ` AND CAST(DateEntry AS date) = CAST(GETDATE() AS date)`;
  } else {
    rq.input("f", opts.fromYmd).input("t", opts.toYmd);
    where += ` AND CAST(DateEntry AS date) >= CAST(@f AS date)
               AND CAST(DateEntry AS date) <= CAST(@t AS date)`;
  }
  if (opts.idNo) {
    rq.input("idNo", opts.idNo);
    where += ` AND IDNo = @idNo`;
  }
  if (opts.accessionNo) {
    rq.input("accNo", opts.accessionNo);
    where += ` AND AccessionNo = @accNo`;
  }

  const r = await rq.query(`
    SELECT TOP (${MAX_ROWS})
      CONVERT(varchar(20), DateEntry, 103)       AS DateEntry,
      CONVERT(varchar(20), TransactionTime, 108) AS [Time],
      IDNo, PersonName, AccessionNo, Purpose, GateEntry
    FROM dbo.LibGateEntries
    WHERE ${where}
    ORDER BY TransactionTime DESC
  `);

  return r.recordset.map((x) => ({
    dateEntry: x.DateEntry ?? "",
    time: x.Time ?? "",
    idNo: x.IDNo != null ? String(x.IDNo) : "",
    personName: x.PersonName ?? "",
    accessionNo: x.AccessionNo != null ? String(x.AccessionNo) : "",
    purpose: x.Purpose ?? "",
    gateEntry: x.GateEntry ?? "",
  }));
}

// POST /api/lib-gate-admin/scan   body: { accessionNo }
// legacy FillAccessionDetail + FillIssueDetail + SaveData in one call
exports.scan = async (req, res) => {
  try {
    const acc = String(req.body?.accessionNo ?? "").trim();
    if (!acc) return res.status(400).json({ message: "Enter Accession No." });
    if (!/^\d{1,18}$/.test(acc)) return res.status(400).json({ message: "Invalid Accession No." });

    const data = await withRetry(async (pool) => {
      const assigned = await getAssignedColleges(pool, req.user);
      if (!assigned.length) return { found: false };

      const rq = pool.request().input("acc", acc);
      const inSql = inList(rq, assigned, "c");
      const b = await rq.query(`
        SELECT TOP (1) AccessionNo, CollegeName, Title, Author, Category, Location
        FROM dbo.StockRegister
        WHERE AccessionNo = @acc AND CollegeName IN (${inSql})
      `);
      const row = b.recordset[0];
      if (!row) return { found: false };

      const book = {
        college: row.CollegeName ?? "",
        accessionNo: String(row.AccessionNo ?? acc),
        title: row.Title ?? "",
        author: row.Author ?? "",
        category: row.Category ?? "",
        location: row.Location ?? "",
      };

      const iss = await pool
        .request()
        .input("acc", acc)
        .input("college", row.CollegeName)
        .query(`
          SELECT TOP (1)
            CONVERT(varchar(20), IssueDate, 103)      AS IssueDate,
            WhomIssued, IDNo, Discipline,
            CONVERT(varchar(20), LastReturnDate, 103) AS LastReturnDate
          FROM dbo.IssueRegister
          WHERE AccessionNo = @acc AND CollegeName = @college
        `);
      const i = iss.recordset[0];

      // not issued: nothing is logged (legacy just beeped and showed the status)
      if (!i) return { found: true, issued: false, book };

      const issue = {
        idNo: i.IDNo != null ? String(i.IDNo).trim() : "",
        name: i.WhomIssued ?? "",
        course: i.Discipline ?? "",
        issueDate: i.IssueDate ?? "",
        lastReturnDate: i.LastReturnDate ?? "",
      };

      let photo = null;
      try {
        photo = await getPhoto(pool, issue.idNo);
      } catch (e) {
        console.error("photo load failed:", e.message);
      }

      // issued: log the gate entry (legacy SaveData: Purpose = Issue, GateEntry = IN)
      await pool
        .request()
        .input("college", row.CollegeName)
        .input("idNo", issue.idNo)
        .input("name", issue.name)
        .input("acc", book.accessionNo)
        .query(`
          INSERT INTO dbo.LibGateEntries
            (CollegeName, DateEntry, TransactionTime, IDNo, PersonName, AccessionNo, Purpose, GateEntry)
          VALUES
            (@college, CAST(CAST(GETDATE() AS date) AS datetime), GETDATE(), @idNo, @name, @acc, 'Issue', 'IN')
        `);

      const entries = await queryEntries(pool, assigned, { today: true });
      return { found: true, issued: true, saved: true, book, issue, photo, entries };
    });

    res.json({ data });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/lib-gate-admin/search?from=2026-12-01&to=2026-12-02&idNo=&accessionNo=
exports.search = async (req, res) => {
  try {
    const fromYmd = toYmd(req.query.from);
    const toYmdVal = toYmd(req.query.to);
    const idNo = String(req.query.idNo || "").trim();
    const accessionNo = String(req.query.accessionNo || "").trim();

    if (!fromYmd || !toYmdVal) return res.status(400).json({ message: "Invalid date" });
    if (fromYmd > toYmdVal) return res.status(400).json({ message: "From date cannot be after To date" });
    if (idNo && !/^\d{1,18}$/.test(idNo)) return res.status(400).json({ message: "Invalid ID No." });
    if (accessionNo && !/^\d{1,18}$/.test(accessionNo)) {
      return res.status(400).json({ message: "Invalid Accession No." });
    }

    const data = await withRetry(async (pool) => {
      const assigned = await getAssignedColleges(pool, req.user);
      return queryEntries(pool, assigned, {
        fromYmd,
        toYmd: toYmdVal,
        idNo: idNo || null,
        accessionNo: accessionNo || null,
      });
    });

    res.json({ data });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};