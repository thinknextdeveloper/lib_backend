const { withRetry } = require("../config/db");

// GET /api/search-publisher/suggestions?collegeName=...&query=...
exports.getPublisherSuggestions = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const queryText = String(req.query.query || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.json({ success: true, data: [] });
    }

    const publisherPattern = `%${queryText}%`;

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("Publisher", publisherPattern)
        .query(`
          SELECT DISTINCT Publisher
          FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
            AND Publisher LIKE @Publisher
          ORDER BY Publisher ASC
        `)
    );

    const publishers = (result.recordset || [])
      .map((r) => (r.Publisher != null ? String(r.Publisher).trim() : ""))
      .filter(Boolean);

    return res.json({ success: true, data: publishers });
  } catch (err) {
    console.error("Error loading publisher suggestions:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading publisher suggestions" });
  }
};

// GET /api/search-publisher?collegeName=...&publisher=...
exports.searchByPublisher = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const publisher = String(req.query.publisher || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }

    const publisherPattern = `%${publisher}%`;

    const issuedResult = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("Publisher", publisherPattern)
        .query(`
          SELECT
            StockRegister.Publisher,
            StockRegister.Title,
            IssueRegister.AccessionNo,
            IssueRegister.IDNo,
            IssueRegister.WhomIssued,
            CONVERT(varchar(20), IssueRegister.IssueDate, 111) AS IssueDate,
            CONVERT(varchar(20), IssueRegister.LastReturnDate, 111) AS LastDate
          FROM dbo.StockRegister
          INNER JOIN dbo.IssueRegister
            ON StockRegister.AccessionNo = IssueRegister.AccessionNo
          WHERE StockRegister.CollegeName = @CollegeName
            AND StockRegister.Publisher LIKE @Publisher
          ORDER BY IssueRegister.IssueDate DESC
        `)
    );

    const unissuedResult = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("Publisher", publisherPattern)
        .query(`
          SELECT
            StockRegister.Title,
            StockRegister.AccessionNo,
            StockRegister.Publisher,
            StockRegister.Author,
            StockRegister.Location,
            StockRegister.Edition
          FROM dbo.StockRegister
          WHERE StockRegister.AccessionNo NOT IN (
            SELECT IssueRegister.AccessionNo
            FROM dbo.IssueRegister
            WHERE CollegeName = @CollegeName
          )
            AND StockRegister.CollegeName = @CollegeName
            AND StockRegister.Publisher LIKE @Publisher
          ORDER BY StockRegister.AccessionNo ASC
        `)
    );

    const issuedBooks = issuedResult.recordset || [];
    const unissuedBooks = unissuedResult.recordset || [];
    const hasRecords = issuedBooks.length > 0 || unissuedBooks.length > 0;

    return res.json({
      success: true,
      data: {
        issuedBooks,
        unissuedBooks,
        totalIssued: issuedBooks.length,
        totalUnissued: unissuedBooks.length,
      },
      message: hasRecords ? "" : "_No Record Found_",
    });
  } catch (err) {
    console.error("Error searching books by publisher:", err.message);
    return res.status(500).json({ success: false, message: "Server error searching publisher books" });
  }
};
