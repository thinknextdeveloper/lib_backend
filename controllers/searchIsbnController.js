const { withRetry } = require("../config/db");

// GET /api/search-isbn?collegeName=...&isbn=...
exports.searchByIsbn = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const isbn = String(req.query.isbn || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }

    const isbnPattern = `%${isbn}%`;

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("IsbnPattern", isbnPattern)
        .query(`
          SELECT
            Title,
            AccessionNo,
            Author,
            Publisher,
            Edition,
            ISBN,
            ClassNo,
            BookNo,
            [Year],
            Pages,
            Price,
            NetPrice,
            Location
          FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
            AND ISBN LIKE @IsbnPattern
          ORDER BY AccessionNo ASC
        `)
    );

    const rows = result.recordset || [];
    return res.json({
      success: true,
      data: rows,
      totalRecords: rows.length,
      message: rows.length > 0 ? "" : "No Records are Found",
    });
  } catch (err) {
    console.error("Error searching books by ISBN:", err.message);
    return res.status(500).json({ success: false, message: "Server error searching ISBN" });
  }
};
