const { withRetry } = require("../config/db");

const APPLICATION_NAME = "Library";
const APPLICATION_TYPE = "Windows";
const CD_TYPES = ["Book CD", "Magazine CD", "Miscellaneous CD"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MAX_QUANTITY = 1000;

const inList = (request, values, prefix) =>
  values
    .map((v, i) => {
      request.input(`${prefix}${i}`, v);
      return `@${prefix}${i}`;
    })
    .join(",");

// colleges the logged-in user has rights to (legacy FillCollege restriction)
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

// the logged-in user's own Library login row(s), from the JWT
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

// legacy Module1.checksignature(): signature = the user's login password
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

async function getNextCdId(pool, college) {
  const r = await pool
    .request()
    .input("college", college)
    .query(`SELECT ISNULL(MAX(CDID), 0) AS m FROM dbo.StockCD WHERE CollegeName = @college`);
  return Number(r.recordset[0].m) + 1;
}

async function getPublisherList(pool, college) {
  const r = await pool
    .request()
    .input("college", college)
    .query(`
      SELECT DISTINCT Publisher FROM dbo.Publishers
      WHERE CollegeName = @college AND Publisher IS NOT NULL
      ORDER BY Publisher
    `);
  return r.recordset.map((x) => x.Publisher);
}

// GET /api/stock-cd/init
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

// GET /api/stock-cd/next-id?college=ABC
exports.getNextId = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    if (!college) return res.status(400).json({ message: "Select College Name" });

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) return { status: 403 };
      return { status: 200, nextId: await getNextCdId(pool, college) };
    });
    if (out.status !== 200) return res.status(403).json({ message: "College not in your rights" });
    res.json({ data: { nextId: out.nextId } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/stock-cd/publishers?college=ABC
exports.getPublishers = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    if (!college) return res.status(400).json({ message: "Select College Name" });

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) return { status: 403 };
      return { status: 200, list: await getPublisherList(pool, college) };
    });
    if (out.status !== 200) return res.status(403).json({ message: "College not in your rights" });
    res.json({ data: out.list });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/stock-cd/publishers   body: { college, publisher }
exports.addPublisher = async (req, res) => {
  try {
    const college = String(req.body.college || "").trim();
    const publisher = String(req.body.publisher || "").trim();
    if (!college) return res.status(400).json({ message: "Select College Name" });
    if (!publisher) return res.status(400).json({ message: "Enter Publisher" });

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) {
        return { status: 403, message: "College not in your rights" };
      }
      const ex = await pool
        .request()
        .input("college", college)
        .input("publisher", publisher)
        .query(`
          SELECT 1 AS x FROM dbo.Publishers
          WHERE CollegeName = @college AND Publisher = @publisher
        `);
      if (ex.recordset.length) return { status: 400, message: "Publisher already exists" };

      await pool
        .request()
        .input("college", college)
        .input("publisher", publisher)
        .query(`INSERT INTO dbo.Publishers (CollegeName, Publisher) VALUES (@college, @publisher)`);

      return { status: 200, list: await getPublisherList(pool, college) };
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({ message: "Added Successfully", data: { publisher, list: out.list } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/stock-cd/titles?college=ABC&type=Book CD&q=intro
exports.getTitles = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    const type = String(req.query.type || "").trim();
    const q = String(req.query.q || "").trim();
    if (!college || !q || !CD_TYPES.includes(type)) return res.json({ data: [] });

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) return [];
      const like = `%${q.replace(/[\[\]%_]/g, (m) => `[${m}]`)}%`;
      const r = await pool
        .request()
        .input("college", college)
        .input("type", type)
        .input("like", like)
        .query(`
          SELECT DISTINCT TOP (15) Title FROM dbo.StockCD
          WHERE CollegeName = @college AND CDType = @type AND Title LIKE @like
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

// GET /api/stock-cd/details?college=ABC&title=Some Title   (legacy AutoSearchPrevioesDetail)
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
        .query(`
          SELECT TOP (1) Author, Publisher, [Month] AS Month, [Year] AS Year, Remarks
          FROM dbo.StockCD
          WHERE CollegeName = @college AND Title = @title
          ORDER BY CDID DESC
        `);
      return r.recordset[0] || null;
    });

    if (!row) return res.json({ data: { found: false } });
    res.json({
      data: {
        found: true,
        author: row.Author ?? "",
        publisher: row.Publisher ?? "",
        month: row.Month ?? "",
        year: row.Year != null ? String(row.Year) : "",
        remarks: row.Remarks ?? "",
      },
    });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/stock-cd
exports.addStock = async (req, res) => {
  try {
    const b = req.body || {};
    const college = String(b.college || "").trim();
    const type = String(b.type || "").trim();
    const title = String(b.title || "").trim();
    const volumeNo = String(b.volumeNo || "").trim();
    const remarks = String(b.remarks || "").trim();
    const quantityRaw = String(b.quantity ?? "").trim();
    const signature = String(b.signature || "");
    const useRemembered = b.useRemembered === true;

    const isBook = type === "Book CD";
    const isMag = type === "Magazine CD";

    // only the fields the CD type uses are kept (legacy: disabled fields saved as NULL)
    const author = isBook ? String(b.author || "").trim() : "";
    const publisher = isBook ? String(b.publisher || "").trim() : "";
    const month = isMag ? String(b.month || "").trim() : "";
    const year = isMag ? String(b.year || "").trim() : "";

    if (!college) return res.status(400).json({ message: "Select College" });
    if (!CD_TYPES.includes(type)) return res.status(400).json({ message: "Select CD Type" });
    if (!title) return res.status(400).json({ message: "Enter Title" });
    if (isBook && !author) return res.status(400).json({ message: "Enter Author" });
    if (isBook && !publisher) return res.status(400).json({ message: "Select Publisher" });
    if (isMag && !month) return res.status(400).json({ message: "Select Month" });
    if (isMag && !MONTHS.includes(month)) return res.status(400).json({ message: "Select Month" });
    if (isMag && !year) return res.status(400).json({ message: "Enter Year" });
    if (isMag && !/^\d{1,4}$/.test(year)) return res.status(400).json({ message: "Enter valid Year" });
    if (!signature && !useRemembered) return res.status(400).json({ message: "Enter Signature" });
    if (!/^\d+$/.test(quantityRaw) || Number(quantityRaw) === 0) {
      return res.status(400).json({ message: "Enter Quantity" });
    }
    const quantity = Number(quantityRaw);
    if (quantity > MAX_QUANTITY) {
      return res.status(400).json({ message: `Quantity cannot be more than ${MAX_QUANTITY}` });
    }

    const out = await withRetry(async (pool) => {
      if (!(await hasCollegeAccess(pool, req.user, college))) {
        return { status: 403, message: "College not in your rights" };
      }
      if (!(await verifySignature(pool, req.user, signature, useRemembered))) {
        return { status: 400, message: "Signature doesn't Match" };
      }

      const tx = pool.transaction();
      await tx.begin();
      try {
        // legacy GetIDNo(): Max(CDID)+1 per college, taken once here and counted up per CD
        const m = await tx
          .request()
          .input("college", college)
          .query(`
            SELECT ISNULL(MAX(CDID), 0) AS m
            FROM dbo.StockCD WITH (UPDLOCK, HOLDLOCK)
            WHERE CollegeName = @college
          `);
        const firstId = Number(m.recordset[0].m) + 1;
        const today = new Date();

        for (let i = 0; i < quantity; i++) {
          await tx
            .request()
            .input("CollegeName", college)
            .input("Date", today)
            .input("CDID", firstId + i)
            .input("CDType", type)
            .input("Title", title)
            .input("Author", author || null)
            .input("Publisher", publisher || null)
            .input("Month", month || null)
            .input("Year", year || null)
            .input("Remarks", remarks || null)
            .input("UserID", String(req.user.userName))
            .input("VolumeNo", volumeNo || null)
            .query(`
              INSERT INTO dbo.StockCD
                (CollegeName, [Date], CDID, CDType, Title, Author, Publisher,
                 [Month], [Year], Remarks, UserID, VolumeNo)
              VALUES
                (@CollegeName, @Date, @CDID, @CDType, @Title, @Author, @Publisher,
                 @Month, @Year, @Remarks, @UserID, @VolumeNo)
            `);
        }
        await tx.commit();
        return { status: 200, firstId, lastId: firstId + quantity - 1 };
      } catch (e) {
        await tx.rollback();
        throw e;
      }
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({
      message: "Added Successfully",
      data: { firstId: out.firstId, lastId: out.lastId },
    });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};