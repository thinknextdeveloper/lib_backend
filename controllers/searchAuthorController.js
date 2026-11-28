const { withRetry } = require("../config/db");

// GET /api/search-author/suggestions?collegeName=...&query=...
exports.getAuthorSuggestions = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const queryText = String(req.query.query || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.json({ success: true, data: [] });
    }

    const authorPattern = `%${queryText}%`;

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("Author", authorPattern)
        .query(`
          SELECT DISTINCT Author
          FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
            AND Author LIKE @Author
          ORDER BY Author ASC
        `)
    );

    const authors = (result.recordset || [])
      .map((r) => (r.Author != null ? String(r.Author).trim() : ""))
      .filter(Boolean);

    return res.json({ success: true, data: authors });
  } catch (err) {
    console.error("Error loading author suggestions:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading author suggestions" });
  }
};

// GET /api/search-author?collegeName=...&author=...
exports.searchByAuthor = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const author = String(req.query.author || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }

    const authorPattern = `%${author}%`;

    const issuedResult = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("Author", authorPattern)
        .query(`
          SELECT
            Author,
            AccessionNo,
            Title,
            IDNo,
            WhomIssued,
            CONVERT(varchar(20), IssueDate, 111) AS IssueDate,
            CONVERT(varchar(20), LastReturnDate, 111) AS LastReturnDate,
            [Type]
          FROM dbo.IssueRegister
          WHERE CollegeName = @CollegeName
            AND Author LIKE @Author
          ORDER BY IssueDate DESC
        `)
    );

    const unissuedResult = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("Author", authorPattern)
        .query(`
          SELECT
            Author,
            AccessionNo,
            Title,
            Location,
            Edition
          FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
            AND AccessionNo NOT IN (
              SELECT AccessionNo
              FROM dbo.IssueRegister
              WHERE CollegeName = @CollegeName
                AND Author LIKE @Author
            )
            AND Author LIKE @Author
          ORDER BY AccessionNo ASC
        `)
    );

    const issuedBooks = issuedResult.recordset || [];
    const unissuedBooks = unissuedResult.recordset || [];

    const studentCount = issuedBooks.filter(
      (b) => String(b.Type || "").trim().toLowerCase() === "student"
    ).length;
    const staffCount = issuedBooks.filter(
      (b) => String(b.Type || "").trim().toLowerCase() === "staff"
    ).length;

    const hasRecords = issuedBooks.length > 0 || unissuedBooks.length > 0;

    return res.json({
      success: true,
      data: {
        issuedBooks,
        unissuedBooks,
        totalIssued: issuedBooks.length,
        totalUnissued: unissuedBooks.length,
        studentCount,
        staffCount,
      },
      message: hasRecords ? "" : "_No Record Found_",
    });
  } catch (err) {
    console.error("Error searching books by author:", err.message);
    return res.status(500).json({ success: false, message: "Server error searching author books" });
  }
};
