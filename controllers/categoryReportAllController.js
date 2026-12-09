const { withRetry, sql } = require("../config/db");

// GET /api/category-report-all?collegeName=...
exports.getCategoryReportAll = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    const data = await withRetry(async (pool) => {
      const [rowsRes, addrRes] = await Promise.all([
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT
              sr.Category,
              COUNT(sr.Title) AS No_of_Books,
              (
                SELECT COUNT(sm.NumberofCopies)
                FROM dbo.StockMagazine sm
                WHERE sm.CollegeName = @CollegeName
                  AND sm.CollegeName = sr.CollegeName
                  AND sm.Category = sr.Category
              ) AS No_of_Magazines,
              (
                SELECT COUNT(sm.Journals)
                FROM dbo.StockMagazine sm
                WHERE sm.CollegeName = @CollegeName
                  AND sm.CollegeName = sr.CollegeName
                  AND sm.Category = sr.Category
                  AND sm.Journals = 'national'
              ) AS NationalJournals,
              (
                SELECT COUNT(sm.Journals)
                FROM dbo.StockMagazine sm
                WHERE sm.CollegeName = @CollegeName
                  AND sm.CollegeName = sr.CollegeName
                  AND sm.Category = sr.Category
                  AND sm.Journals = 'International'
              ) AS InternationalJournals
            FROM dbo.StockRegister sr
            WHERE sr.CollegeName = @CollegeName
            GROUP BY sr.Category, sr.CollegeName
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

      return {
        collegeName,
        address1: addr?.AddressLine1 ? String(addr.AddressLine1).trim() : "",
        address2: addr?.AddressLine2 ? String(addr.AddressLine2).trim() : "",
        totalRecords: rows.length,
        rows,
      };
    });

    return res.json({
      success: true,
      data,
      message: data.rows.length > 0 ? "" : "No Record Found !",
    });
  } catch (err) {
    console.error("Error loading category report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading category report" });
  }
};
