const { withRetry, sql } = require("../config/db");

// GET /api/status-unissued-books?collegeName=...
exports.getUnissuedBooks = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", sql.VarChar, collegeName)
        .query(`
          SET NOCOUNT ON;

          SELECT
            CONVERT(varchar(20), StockRegister.DateEntry, 103) AS DateEntry,
            StockRegister.AccessionNo,
            StockRegister.Title,
            StockRegister.Author,
            StockRegister.Edition,
            StockRegister.Source,
            StockRegister.Publisher,
            StockRegister.ClassNo,
            StockRegister.BookNo
          FROM dbo.StockRegister AS StockRegister WITH (NOLOCK)
          WHERE StockRegister.CollegeName = @CollegeName
            AND NOT EXISTS (
              SELECT 1
              FROM dbo.IssueRegister AS IssueRegister WITH (NOLOCK)
              WHERE IssueRegister.CollegeName = @CollegeName
                AND IssueRegister.AccessionNo = StockRegister.AccessionNo
            )
          ORDER BY StockRegister.AccessionNo ASC;
        `)
    );

    const books = result.recordset || [];

    return res.json({
      success: true,
      data: {
        collegeName,
        totalUnissued: books.length,
        books,
      },
      message: books.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error fetching unissued books:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error fetching unissued books" });
  }
};
