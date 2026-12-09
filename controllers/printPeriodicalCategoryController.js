const { withRetry, sql } = require("../config/db");

// GET /api/print-periodical-category/categories?collegeName=...
exports.getCategories = async (req, res) => {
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
          SELECT DISTINCT Category
          FROM dbo.Categories
          WHERE CollegeName = @CollegeName
            AND Category IS NOT NULL
            AND LTRIM(RTRIM(Category)) <> ''
          ORDER BY Category ASC
        `)
    );

    const categories = (result.recordset || [])
      .map((r) => (r.Category != null ? String(r.Category).trim() : ""))
      .filter(Boolean);

    return res.json({ success: true, data: categories });
  } catch (err) {
    console.error("Error loading periodical categories:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading categories" });
  }
};

// GET /api/print-periodical-category?collegeName=...&category=...&printAll=true|false
exports.getPeriodicalCategoryReport = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const category = String(req.query.category || "").trim();
    const printAll =
      String(req.query.printAll || "false").trim().toLowerCase() === "true";

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    if (!printAll && !category) {
      return res
        .status(400)
        .json({ success: false, message: "Select Category" });
    }

    const data = await withRetry(async (pool) => {
      const request = pool.request().input("CollegeName", sql.VarChar, collegeName);
      let categoryClause = "";

      if (!printAll && category) {
        request.input("Category", sql.VarChar, category);
        categoryClause = "AND StockMagazine.Category = @Category";
      }

      const [rowsRes, addrRes] = await Promise.all([
        request.query(`
          SELECT
            StockMagazine.SerialNo,
            StockMagazine.Title AS ReceiveTitle,
            StockMagazine.Source,
            StockMagazine.Publisher,
            StockMagazine.Category,
            CONVERT(varchar(20), StockMagazine.SubscriptionFrom, 103) AS SubscriptionFrom,
            CONVERT(varchar(20), StockMagazine.SubscriptionTo, 103) AS SubscriptionTo,
            StockMagazine.SubscriptionNo,
            StockMagazine.Periodicity,
            StockMagazine.NumberofCopies,
            StockMagazine.NumberofIssues,
            StockMagazine.PriceperCopy,
            StockMagazine.TotalAmount,
            StockMagazine.Remarks,
            MagazineReceive.Title,
            MagazineReceive.CopiesToReceive,
            MagazineReceive.Received,
            MagazineReceive.Date
          FROM dbo.StockMagazine AS StockMagazine
          LEFT JOIN dbo.MagazineReceive AS MagazineReceive
            ON StockMagazine.SerialNo = MagazineReceive.ID
           AND StockMagazine.CollegeName = MagazineReceive.CollegeName
          WHERE StockMagazine.CollegeName = @CollegeName
            ${categoryClause}
          ORDER BY StockMagazine.Category ASC, StockMagazine.Periodicity ASC, StockMagazine.SerialNo ASC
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
      message: data.rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error loading periodical category report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading periodical category report" });
  }
};
