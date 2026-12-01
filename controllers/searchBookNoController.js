const { withRetry } = require("../config/db");

// GET /api/search-book-no?collegeName=...&bookNo=...
exports.searchByBookNo = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const bookNo = String(req.query.bookNo || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }

    const bookPattern = `%${bookNo}%`;

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("BookNo", bookPattern)
        .query(`
          SELECT
            Title,
            AccessionNo,
            Author,
            Publisher,
            Edition,
            BookNo,
            [Year],
            Pages,
            Price,
            NetPrice,
            Location
          FROM dbo.StockRegister
          WHERE BookNo LIKE @BookNo
        `)
    );

    const rows = result.recordset || [];
    return res.json({
      success: true,
      data: rows,
      totalRecords: rows.length,
      message: rows.length > 0 ? "" : "_No Record Found_",
    });
  } catch (err) {
    console.error("Error searching books by Book No.:", err.message);
    return res.status(500).json({ success: false, message: "Server error searching Book No." });
  }
};
