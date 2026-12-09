const { withRetry, sql } = require("../config/db");

// GET /api/print-binding-books?collegeName=...&printCollegeName=...
exports.getPrintBindingBooks = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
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
      const [rowsRes, addrRes] = await Promise.all([
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT
              AccessionNo,
              Author,
              Title,
              Edition,
              COUNT(AccessionNo) AS Quantity
            FROM dbo.BindingBooks
            WHERE CollegeName = @CollegeName
            GROUP BY AccessionNo, Title, Author, Edition
            ORDER BY AccessionNo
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
      message: data.rows.length > 0 ? "" : "no record found to print",
    });
  } catch (err) {
    console.error("Error loading binding books report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading binding books report" });
  }
};
