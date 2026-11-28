const { withRetry } = require("../config/db");

// GET /api/search-title/suggestions?collegeName=...&query=...
exports.getTitleSuggestions = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const queryText = String(req.query.query || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.json({ success: true, data: [] });
    }

    const titlePattern = `%${queryText}%`;

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("Title", titlePattern)
        .query(`
          SELECT DISTINCT Title
          FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
            AND Title LIKE @Title
          ORDER BY Title ASC
        `)
    );

    const titles = (result.recordset || [])
      .map((r) => (r.Title != null ? String(r.Title).trim() : ""))
      .filter(Boolean);

    return res.json({ success: true, data: titles });
  } catch (err) {
    console.error("Error loading title suggestions:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading title suggestions" });
  }
};

// GET /api/search-title?collegeName=...&title=...
exports.searchByTitle = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const title = String(req.query.title || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }

    const titlePattern = `%${title}%`;

    const issuedResult = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("Title", titlePattern)
        .query(`
          SELECT
            Title,
            AccessionNo,
            Author,
            IDNo,
            WhomIssued,
            CONVERT(varchar(20), LastReturnDate, 111) AS LastReturnDate,
            [Type]
          FROM dbo.IssueRegister
          WHERE CollegeName = @CollegeName
            AND Title LIKE @Title
          ORDER BY IssueDate DESC
        `)
    );

    const unissuedResult = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("Title", titlePattern)
        .query(`
          SELECT
            Title,
            AccessionNo,
            Author,
            Edition,
            Location
          FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
            AND AccessionNo NOT IN (
              SELECT AccessionNo
              FROM dbo.IssueRegister
              WHERE CollegeName = @CollegeName
                AND Title LIKE @Title
            )
            AND Title LIKE @Title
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
    console.error("Error searching books by title:", err.message);
    return res.status(500).json({ success: false, message: "Server error searching title books" });
  }
};
