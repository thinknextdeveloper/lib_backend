const { withRetry, sql } = require("../config/db");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(val) {
  if (!DATE_RE.test(val)) return false;
  const [y, m, d] = val.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

// GET /api/print-fine-receive-report/courses?collegeName=...
exports.getCourses = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    if (!collegeName || collegeName === "Select") {
      return res.json({ success: true, data: [] });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", sql.VarChar, collegeName)
        .query(`
          SELECT DISTINCT Course
          FROM dbo.Admissions
          WHERE CollegeName = @CollegeName
            AND Course IS NOT NULL
            AND LTRIM(RTRIM(Course)) <> ''
          ORDER BY Course ASC
        `)
    );

    const courses = (result.recordset || [])
      .map((r) => (r.Course != null ? String(r.Course).trim() : ""))
      .filter(Boolean);

    return res.json({ success: true, data: courses });
  } catch (err) {
    console.error("Error loading courses for fine receive report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading courses" });
  }
};

// GET /api/print-fine-receive-report/batches?collegeName=...&course=...
exports.getBatches = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const course = String(req.query.course || "All").trim();

    if (!collegeName || collegeName === "Select") {
      return res.json({ success: true, data: [] });
    }

    const result = await withRetry((pool) => {
      const request = pool.request().input("CollegeName", sql.VarChar, collegeName);
      let courseClause = "";
      if (course && course !== "All") {
        request.input("Course", sql.VarChar, course);
        courseClause = "AND Course = @Course";
      }

      return request.query(`
        SELECT DISTINCT CAST(Batch AS varchar(50)) AS Batch
        FROM dbo.Admissions
        WHERE CollegeName = @CollegeName
          ${courseClause}
          AND Batch IS NOT NULL
        ORDER BY Batch ASC
      `);
    });

    const batches = (result.recordset || [])
      .map((r) => (r.Batch != null ? String(r.Batch).trim() : ""))
      .filter(Boolean);

    return res.json({ success: true, data: batches });
  } catch (err) {
    console.error("Error loading batches for fine receive report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading batches" });
  }
};

// GET /api/print-fine-receive-report?collegeName=...&course=...&batch=...&betweenDates=true|false&from=YYYY-MM-DD&to=YYYY-MM-DD
exports.getPrintFineReceiveReport = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const course = String(req.query.course || "All").trim() || "All";
    const batch = String(req.query.batch || "All").trim() || "All";
    const betweenDates =
      String(req.query.betweenDates || "false").trim().toLowerCase() === "true";
    const from = String(req.query.from || "").trim();
    const to = String(req.query.to || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    if (betweenDates) {
      if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) {
        return res
          .status(400)
          .json({ success: false, message: "Select valid From and To dates" });
      }
    }

    const data = await withRetry(async (pool) => {
      const request = pool.request().input("CollegeName", sql.VarChar, collegeName);
      let extraWhere = "";

      if (course && course !== "All") {
        request.input("Course", sql.VarChar, course);
        extraWhere += " AND Admissions.Course = @Course";
      }

      if (batch && batch !== "All") {
        request.input("Batch", sql.VarChar, batch);
        extraWhere += " AND CAST(Admissions.Batch AS varchar(50)) = @Batch";
      }

      if (betweenDates) {
        request.input("DateFrom", sql.Date, from);
        request.input("DateTo", sql.Date, to);
        extraWhere += `
          AND FineReceived.DateOfFine >= CAST(@DateFrom AS DATETIME)
          AND FineReceived.DateOfFine < DATEADD(day, 1, CAST(@DateTo AS DATETIME))
        `;
      }

      const [rowsRes, addrRes] = await Promise.all([
        request.query(`
          SELECT
            FineReceived.IDNo,
            Admissions.ClassRollNo,
            Admissions.UniRollNo,
            Admissions.StudentName,
            Admissions.Course,
            Admissions.Batch,
            SUM(FineReceived.Fine) AS Fine
          FROM dbo.Admissions
          INNER JOIN dbo.FineReceived
            ON Admissions.IDNo = FineReceived.IDNo
           AND Admissions.CollegeName = FineReceived.CollegeName
          WHERE FineReceived.CollegeName = @CollegeName
            ${extraWhere}
          GROUP BY
            FineReceived.IDNo,
            Admissions.ClassRollNo,
            Admissions.UniRollNo,
            Admissions.StudentName,
            Admissions.Course,
            Admissions.Batch
          ORDER BY FineReceived.IDNo ASC
        `),
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT TOP 1 AddressLine1, AddressLine2
            FROM dbo.MasterCollege
            WHERE CollegeName = @CollegeName
          `),
      ]);

      const rows = rowsRes.recordset || [];
      const addr = addrRes.recordset?.[0];
      const totalFine = rows.reduce(
        (sum, r) => sum + (Number(r.Fine) || 0),
        0
      );

      return {
        collegeName,
        address1: addr?.AddressLine1 ? String(addr.AddressLine1).trim() : "",
        address2: addr?.AddressLine2 ? String(addr.AddressLine2).trim() : "",
        totalRecords: rows.length,
        totalFine,
        rows,
      };
    });

    return res.json({
      success: true,
      data,
      message: data.rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error loading fine receive report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading fine receive report" });
  }
};
