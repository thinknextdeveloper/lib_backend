const { withRetry } = require("../config/db");

const APPLICATION_NAME = "Library";
const APPLICATION_TYPE = "Windows";
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const inList = (request, values, prefix) =>
  values
    .map((v, i) => {
      request.input(`${prefix}${i}`, v);
      return `@${prefix}${i}`;
    })
    .join(",");

// ---------- shared helpers (same logic as stockCdController) ----------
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

function userRowWhere(request, user) {
  request
    .input("uName", String(user.userName || ""))
    .input("uLogin", String(user.loginType || ""))
    .input("uType", APPLICATION_TYPE)
    .input("uApp", APPLICATION_NAME);
  let where = `
    UserName = @uName AND LoginType = @uLogin
    AND ApplicationType = @uType AND ApplicationName = @uApp
  `;
  if (user.collegeName) {
    request.input("uCollege", String(user.collegeName));
    where += ` AND CollegeName = @uCollege`;
  }
  return where;
}

async function verifySignature(pool, user, signature, useRemembered) {
  const request = pool.request();
  const where = userRowWhere(request, user);
  const r = await request.query(`
    SELECT Password, RememberPSW FROM dbo.UserMaster WHERE ${where}
  `);
  if (useRemembered) {
    return r.recordset.some(
      (row) => String(row.RememberPSW ?? "").trim().toLowerCase() === "yes"
    );
  }
  return r.recordset.some((row) => String(row.Password ?? "").trim() === signature);
}

// ---------- newspaper helpers ----------
async function getNextSrNo(pool, college) {
  const r = await pool
    .request()
    .input("college", college)
    .query(`SELECT ISNULL(MAX(SerialNo), 0) AS m FROM dbo.StockNewsPaper WHERE CollegeName = @college`);
  return Number(r.recordset[0].m) + 1;
}

async function getSourceList(pool, college) {
  const r = await pool
    .request()
    .input("college", college)
    .query(`
      SELECT DISTINCT Source FROM dbo.MasterNewsPaperSource
      WHERE CollegeName = @college AND Source IS NOT NULL
      ORDER BY Source
    `);
  return r.recordset.map((x) => x.Source);
}

const pad = (n) => String(n).padStart(2, "0");
// returns "yyyymmdd" (language-safe in SQL Server). A string is used instead of a JS Date
// because mssql serialises Dates in UTC, which can move the day back by one in IST.
function parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (!isNaN(d.getTime()) && d.getMonth() === Number(m[2]) - 1) return `${m[1]}${m[2]}${m[3]}`;
  }
  const n = new Date();
  return `${n.getFullYear()}${pad(n.getMonth() + 1)}${pad(n.getDate())}`;
}

// validates + normalises the body shared by add and update
function readBody(b) {
  const college = String(b.college || "").trim();
  const title = String(b.title || "").trim();
  const remarks = String(b.remarks || "").trim();
  const source = String(b.source || "").trim();
  const publishingPlace = String(b.publishingPlace || "").trim();
  const copiesRaw = String(b.copies ?? "").trim();
  const signature = String(b.signature || "");
  const useRemembered = b.useRemembered === true;
  const srNoRaw = String(b.srNo ?? "").trim();

  if (!college) return { error: "Select College Name" };
  if (!/^\d+$/.test(srNoRaw) || Number(srNoRaw) === 0) return { error: "Invalid Sr No." };
  if (!title) return { error: "Enter Title" };
  if (!signature && !useRemembered) return { error: "Enter Signature" };
  if (!/^\d+$/.test(copiesRaw)) return { error: "Enter Copies" };

  const prices = {};
  for (const d of DAYS) {
    const v = String(b.prices?.[d] ?? "").trim() || "0"; // legacy: empty -> 0
    if (!/^\d+(\.\d{1,2})?$/.test(v)) return { error: `Enter valid price for ${d}` };
    prices[d] = Number(v);
  }

  return {
    data: {
      college,
      title,
      remarks: remarks || null,
      source: source || null,
      publishingPlace: publishingPlace || null,
      copies: Number(copiesRaw),
      signature,
      useRemembered,
      srNo: Number(srNoRaw),
      date: parseDate(b.date),
      prices,
    },
  };
}

function priceInputs(rq, prices) {
  for (const d of DAYS) rq.input(d, prices[d]);
  return rq;
}

// GET /api/stock-newspaper/init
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

      const request = pool.request();
      const where = userRowWhere(request, req.user);
      const rp = await request.query(`SELECT RememberPSW FROM dbo.UserMaster WHERE ${where}`);
      const rememberPassword = rp.recordset.some(
        (row) => String(row.RememberPSW ?? "").trim().toLowerCase() === "yes"
      );

      return { colleges, rememberPassword };
    });
    res.json({ data });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/stock-newspaper/next-sr?college=ABC   (legacy GetSrNo)
exports.getNextSr = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    if (!college) return res.status(400).json({ message: "Select College Name" });

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) return { status: 403 };
      return { status: 200, nextSr: await getNextSrNo(pool, college) };
    });
    if (out.status !== 200) return res.status(403).json({ message: "College not in your rights" });
    res.json({ data: { nextSr: out.nextSr } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/stock-newspaper/sources?college=ABC   (legacy FillSource)
exports.getSources = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    if (!college) return res.status(400).json({ message: "Select College Name" });

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) return { status: 403 };
      return { status: 200, list: await getSourceList(pool, college) };
    });
    if (out.status !== 200) return res.status(403).json({ message: "College not in your rights" });
    res.json({ data: out.list });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/stock-newspaper/sources   body: { college, source }   (legacy frmAddNewsPaperSource)
exports.addSource = async (req, res) => {
  try {
    const college = String(req.body.college || "").trim();
    const source = String(req.body.source || "").trim();
    if (!college) return res.status(400).json({ message: "Select College Name" });
    if (!source) return res.status(400).json({ message: "Enter Source" });

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) {
        return { status: 403, message: "College not in your rights" };
      }
      const ex = await pool
        .request()
        .input("college", college)
        .input("source", source)
        .query(`
          SELECT 1 AS x FROM dbo.MasterNewsPaperSource
          WHERE CollegeName = @college AND Source = @source
        `);
      if (ex.recordset.length) return { status: 400, message: "Source already exists" };

      await pool
        .request()
        .input("college", college)
        .input("source", source)
        .query(`INSERT INTO dbo.MasterNewsPaperSource (CollegeName, Source) VALUES (@college, @source)`);

      return { status: 200, list: await getSourceList(pool, college) };
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({ message: "Added Successfully", data: { source, list: out.list } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/stock-newspaper/titles?college=ABC&q=hin   (legacy listtitle)
exports.getTitles = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    const q = String(req.query.q || "").trim();
    if (!college || !q) return res.json({ data: [] });

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) return [];
      const like = `%${q.replace(/[\[\]%_]/g, (m) => `[${m}]`)}%`;
      const r = await pool
        .request()
        .input("college", college)
        .input("like", like)
        .query(`
          SELECT DISTINCT TOP (15) Title FROM dbo.StockNewsPaper
          WHERE CollegeName = @college AND Title LIKE @like
          ORDER BY Title
        `);
      return r.recordset.map((x) => x.Title);
    });
    res.json({ data: out });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

const SELECT_DETAILS = `
  SELECT TOP (1) Title, Remarks, CopiesToReceive,
    CONVERT(Varchar(20), Sunday, 0)    AS Sunday,
    CONVERT(Varchar(20), Monday, 0)    AS Monday,
    CONVERT(Varchar(20), Tuesday, 0)   AS Tuesday,
    CONVERT(Varchar(20), Wednesday, 0) AS Wednesday,
    CONVERT(Varchar(20), Thursday, 0)  AS Thursday,
    CONVERT(Varchar(20), Friday, 0)    AS Friday,
    CONVERT(Varchar(20), Saturday, 0)  AS Saturday,
    Source, PublishingPlace
  FROM dbo.StockNewsPaper
`;

function shapeRow(row) {
  const prices = {};
  for (const d of DAYS) prices[d] = row[d] != null ? String(row[d]) : "0";
  return {
    found: true,
    title: row.Title ?? "",
    remarks: row.Remarks ?? "",
    copies: row.CopiesToReceive != null ? String(row.CopiesToReceive) : "",
    source: row.Source ?? "",
    publishingPlace: row.PublishingPlace ?? "",
    prices,
  };
}

// GET /api/stock-newspaper/details?college=ABC&title=The Tribune   (legacy AutoSearchPrevioesDetail)
exports.getDetails = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    const title = String(req.query.title || "").trim();
    if (!college || !title) return res.json({ data: { found: false } });

    const row = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) return null;
      const r = await pool
        .request()
        .input("college", college)
        .input("title", title)
        .query(`${SELECT_DETAILS} WHERE CollegeName = @college AND Title = @title ORDER BY SerialNo DESC`);
      return r.recordset[0] || null;
    });

    res.json({ data: row ? shapeRow(row) : { found: false } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/stock-newspaper/by-sr?college=ABC&srNo=5   (legacy fillData, used before Update)
exports.getBySrNo = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    const srNo = String(req.query.srNo || "").trim();
    if (!college) return res.status(400).json({ message: "Select College Name" });
    if (!/^\d+$/.test(srNo)) return res.json({ data: { found: false } });

    const row = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) return null;
      const r = await pool
        .request()
        .input("college", college)
        .input("srNo", Number(srNo))
        .query(`${SELECT_DETAILS} WHERE CollegeName = @college AND SerialNo = @srNo`);
      return r.recordset[0] || null;
    });

    res.json({ data: row ? shapeRow(row) : { found: false } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/stock-newspaper
exports.addNewspaper = async (req, res) => {
  try {
    const { error, data: d } = readBody(req.body || {});
    if (error) return res.status(400).json({ message: error });

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, d.college))) {
        return { status: 403, message: "College not in your rights" };
      }
      if (!(await verifySignature(pool, req.user, d.signature, d.useRemembered))) {
        return { status: 400, message: "Signature is not Matched" };
      }

      const tx = pool.transaction();
      await tx.begin();
      try {
        // Sr No is re-taken inside the transaction so two users can't get the same number
        const m = await tx
          .request()
          .input("college", d.college)
          .query(`
            SELECT ISNULL(MAX(SerialNo), 0) AS m
            FROM dbo.StockNewsPaper WITH (UPDLOCK, HOLDLOCK)
            WHERE CollegeName = @college
          `);
        const serialNo = Number(m.recordset[0].m) + 1;

        const rq = tx
          .request()
          .input("CollegeName", d.college)
          .input("Date", d.date)
          .input("SerialNo", serialNo)
          .input("Title", d.title)
          .input("Remarks", d.remarks)
          .input("UserID", String(req.user.userName))
          .input("CopiesToReceive", d.copies)
          .input("Source", d.source)
          .input("PublishingPlace", d.publishingPlace);
        priceInputs(rq, d.prices);

        await rq.query(`
          INSERT INTO dbo.StockNewsPaper
            (CollegeName, [Date], SerialNo, Title, Remarks, UserID, CopiesToReceive,
             Sunday, Monday, Tuesday, Wednesday, Thursday, Friday, Saturday,
             Source, PublishingPlace)
          VALUES
            (@CollegeName, CAST(@Date AS datetime), @SerialNo, @Title, @Remarks, @UserID, @CopiesToReceive,
             @Sunday, @Monday, @Tuesday, @Wednesday, @Thursday, @Friday, @Saturday,
             @Source, @PublishingPlace)
        `);
        await tx.commit();
        return { status: 200, serialNo };
      } catch (e) {
        await tx.rollback();
        throw e;
      }
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({ message: "Added Successfully", data: { serialNo: out.serialNo } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/stock-newspaper/update   (legacy Button1 = Update)
exports.updateNewspaper = async (req, res) => {
  try {
    const { error, data: d } = readBody(req.body || {});
    if (error) return res.status(400).json({ message: error });

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, d.college))) {
        return { status: 403, message: "College not in your rights" };
      }
      if (!(await verifySignature(pool, req.user, d.signature, d.useRemembered))) {
        return { status: 400, message: "Signature is not Matched" };
      }

      const rq = pool
        .request()
        .input("CollegeName", d.college)
        .input("SerialNo", d.srNo)
        .input("Title", d.title)
        .input("Remarks", d.remarks)
        .input("UserID", String(req.user.userName))
        .input("CopiesToReceive", d.copies)
        .input("Source", d.source)
        .input("PublishingPlace", d.publishingPlace);
      priceInputs(rq, d.prices);

      const r = await rq.query(`
        UPDATE dbo.StockNewsPaper SET
          Title = @Title, Remarks = @Remarks, UserID = @UserID, CopiesToReceive = @CopiesToReceive,
          Sunday = @Sunday, Monday = @Monday, Tuesday = @Tuesday, Wednesday = @Wednesday,
          Thursday = @Thursday, Friday = @Friday, Saturday = @Saturday,
          Source = @Source, PublishingPlace = @PublishingPlace
        WHERE CollegeName = @CollegeName AND SerialNo = @SerialNo
      `);
      if (!r.rowsAffected[0]) return { status: 404, message: "Record not found for this Sr No." };
      return { status: 200 };
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({ message: "Update Successfully" });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};