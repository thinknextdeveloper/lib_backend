const { withRetry, sql } = require("../config/db");

// GET /api/print-category-report/categories?collegeName=...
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
          FROM dbo.StockRegister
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
    console.error("Error loading categories:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading categories" });
  }
};

// GET /api/print-category-report?collegeName=...&category=...&printCollegeName=...
exports.getCategoryReport = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const category = String(req.query.category || "").trim();
    const printCollegeName = String(req.query.printCollegeName || "").trim();

    if (!category || category === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select Category" });
    }

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    if (!printCollegeName) {
      return res
        .status(400)
        .json({ success: false, message: "Enter College Name" });
    }

    const data = await withRetry(async (pool) => {
      const [rowsRes, addrRes] = await Promise.all([
        pool
          .request()
          .input("Category", sql.VarChar, category)
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT Title, Author, COUNT(*) AS Quantity
            FROM dbo.StockRegister
            WHERE Title <> ''
              AND Author <> ''
              AND Category = @Category
              AND CollegeName = @CollegeName
            GROUP BY Author, Title
            ORDER BY Title
          `),
        pool
          .request()
          .input("PrintCollegeName", sql.VarChar, printCollegeName)
          .query(`
            SELECT TOP 1 AddressLine1, AddressLine2
            FROM dbo.MasterCollege
            WHERE CollegeName = @PrintCollegeName
          `),
      ]);

      const rows = rowsRes.recordset || [];
      const addr = addrRes.recordset?.[0];
      const totalQuantity = rows.reduce(
        (sum, r) => sum + (Number(r.Quantity) || 0),
        0
      );

      return {
        collegeName,
        category,
        printCollegeName,
        address1: addr?.AddressLine1 ? String(addr.AddressLine1).trim() : "",
        address2: addr?.AddressLine2 ? String(addr.AddressLine2).trim() : "",
        totalRecords: rows.length,
        totalQuantity,
        rows,
      };
    });

    return res.json({
      success: true,
      data,
      message: data.rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error loading category report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading category report" });
  }
};
