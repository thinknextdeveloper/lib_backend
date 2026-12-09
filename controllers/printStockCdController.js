const { withRetry, sql } = require("../config/db");

// GET /api/print-stock-cd?collegeName=...&printCollegeName=...
exports.getPrintStockCd = async (req, res) => {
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
              CollegeName,
              CONVERT(varchar(20), [Date], 103) AS [Date],
              CDID,
              CDType,
              Title,
              Author,
              Publisher,
              [Month],
              [Year],
              Remarks
            FROM dbo.StockCD
            WHERE CollegeName = @CollegeName
            ORDER BY CDID ASC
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
      message: data.rows.length > 0 ? "" : "No record found for Print",
    });
  } catch (err) {
    console.error("Error loading Stock CD report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading Stock CD report" });
  }
};
