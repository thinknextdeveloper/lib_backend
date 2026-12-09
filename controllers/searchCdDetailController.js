const { withRetry, sql } = require("../config/db");

// GET /api/search-cd-detail/lookups?collegeName=...
exports.getLookups = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    if (!collegeName || collegeName === "Select") {
      return res.json({
        success: true,
        data: { publishers: [], titles: [], authors: [] },
      });
    }

    const result = await withRetry(async (pool) => {
      const [pubRes, titleRes, authorRes] = await Promise.all([
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT DISTINCT Publisher
            FROM dbo.Publishers WITH (NOLOCK)
            WHERE CollegeName = @CollegeName
              AND Publisher IS NOT NULL
              AND LTRIM(RTRIM(Publisher)) <> ''
            ORDER BY Publisher ASC
          `),
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT DISTINCT Title
            FROM dbo.StockRegister WITH (NOLOCK)
            WHERE CollegeName = @CollegeName
              AND Title IS NOT NULL
              AND LTRIM(RTRIM(Title)) <> ''
            ORDER BY Title ASC
          `),
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT DISTINCT Author
            FROM dbo.StockRegister WITH (NOLOCK)
            WHERE CollegeName = @CollegeName
              AND Author IS NOT NULL
              AND LTRIM(RTRIM(Author)) <> ''
            ORDER BY Author ASC
          `),
      ]);

      return {
        publishers: (pubRes.recordset || [])
          .map((r) => (r.Publisher != null ? String(r.Publisher).trim() : ""))
          .filter(Boolean),
        titles: (titleRes.recordset || [])
          .map((r) => (r.Title != null ? String(r.Title).trim() : ""))
          .filter(Boolean),
        authors: (authorRes.recordset || [])
          .map((r) => (r.Author != null ? String(r.Author).trim() : ""))
          .filter(Boolean),
      };
    });

    return res.json({ success: true, data: result });
  } catch (err) {
    console.error("Error loading search CD detail lookups:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading lookups" });
  }
};

// GET /api/search-cd-detail?collegeName=...&publisher=...&month=...&year=...&title=...&author=...
exports.searchCdDetail = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const publisher = String(req.query.publisher || "").trim();
    const month = String(req.query.month || "").trim();
    const year = String(req.query.year || "").trim();
    const title = String(req.query.title || "").trim();
    const author = String(req.query.author || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name." });
    }

    const rows = await withRetry(async (pool) => {
      const colCheck = await pool
        .request()
        .query(`SELECT COL_LENGTH('dbo.stockCD', 'VolumeNo') AS len`);
      const hasVolumeNo = Boolean(colCheck.recordset?.[0]?.len);
      const volumeSelect = hasVolumeNo ? "VolumeNo," : "NULL AS VolumeNo,";

      const request = pool.request().input("CollegeName", sql.VarChar, collegeName);
      const clauses = ["CollegeName = @CollegeName"];

      if (title) {
        request.input("Title", sql.NVarChar, `%${title}%`);
        clauses.push("Title LIKE @Title");
      }
      if (publisher && publisher !== "Select") {
        request.input("Publisher", sql.NVarChar, `%${publisher}%`);
        clauses.push("Publisher LIKE @Publisher");
      }
      if (month && month !== "Select") {
        request.input("Month", sql.NVarChar, `%${month}%`);
        clauses.push("[Month] LIKE @Month");
      }
      if (year) {
        request.input("Year", sql.NVarChar, `%${year}%`);
        clauses.push("[Year] LIKE @Year");
      }
      if (author) {
        request.input("Author", sql.NVarChar, `%${author}%`);
        clauses.push("Author LIKE @Author");
      }

      const result = await request.query(`
        SELECT
          CollegeName,
          CONVERT(varchar(20), [Date], 103) AS [Date],
          CDID,
          CDType,
          Title,
          ${volumeSelect}
          Author,
          Publisher,
          [Month],
          [Year],
          Remarks,
          UserID
        FROM dbo.stockCD WITH (NOLOCK)
        WHERE ${clauses.join(" AND ")}
        ORDER BY CDID ASC
      `);

      return result.recordset || [];
    });

    return res.json({
      success: true,
      data: rows,
      totalRecords: rows.length,
      message: rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error searching CD detail:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error searching CD details" });
  }
};
