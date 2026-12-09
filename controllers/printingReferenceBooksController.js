const { withRetry, sql } = require("../config/db");

// GET /api/printing-reference-books/categories?collegeName=...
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
    console.error("Error loading categories for reference books:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading categories" });
  }
};

// GET /api/printing-reference-books?collegeName=...&category=...&printCollegeName=...
exports.getPrintingReferenceBooks = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const category = String(req.query.category || "Select").trim();
    const printCollegeName = String(req.query.printCollegeName || "").trim();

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
      const request = pool.request().input("CollegeName", sql.VarChar, collegeName);
      let categoryClause = "";

      if (category && category !== "Select") {
        request.input("Category", sql.VarChar, category);
        categoryClause = "AND Category = @Category";
      }

      const [rowsRes, addrRes] = await Promise.all([
        request.query(`
          SELECT
            AccessionNo,
            Title,
            Edition,
            Author
          FROM dbo.StockRegister
          WHERE [Type] = 'Reference'
            AND CollegeName = @CollegeName
            ${categoryClause}
          ORDER BY AccessionNo ASC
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

      return {
        collegeName,
        category,
        printCollegeName,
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
    console.error("Error loading reference books report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading reference books report" });
  }
};
