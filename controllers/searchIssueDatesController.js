const { withRetry, sql } = require("../config/db");

// GET /api/search-issue-dates?collegeName=...&fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD
exports.searchIssueDates = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const fromDate = String(req.query.fromDate || "").trim();
    const toDate = String(req.query.toDate || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (!fromDate || !toDate || isNaN(Date.parse(fromDate)) || isNaN(Date.parse(toDate))) {
      return res.status(400).json({ success: false, message: "Select valid From and To dates" });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("IssueDateFrom", sql.Date, fromDate)
        .input("IssueDateTo", sql.Date, toDate)
        .query(`
          SELECT
            CONVERT(varchar(20), IssueDate, 103) AS IssueDate,
            IDNo,
            Title,
            AccessionNo,
            WhomIssued,
            CONVERT(varchar(20), LastReturnDate, 103) AS LastDate,
            Condition,
            Discipline,
            [Type],
            Remarks
          FROM dbo.IssueRegister
          WHERE CollegeName = @CollegeName
            AND CAST(IssueDate AS DATE) >= @IssueDateFrom
            AND CAST(IssueDate AS DATE) <= @IssueDateTo
          ORDER BY IssueDate ASC
        `)
    );

    const rows = result.recordset || [];
    return res.json({
      success: true,
      data: rows,
      totalRecords: rows.length,
      message: rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error searching issue dates:", err.message);
    return res.status(500).json({ success: false, message: "Server error searching issue dates" });
  }
};
