const { withRetry, sql } = require("../config/db");

// GET /api/search-detail-person-id?collegeName=...&personId=...
exports.searchDetailByPersonId = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const personId = String(req.query.personId || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Enter the collegename" });
    }
    if (!personId) {
      return res.status(400).json({ success: false, message: "Enter the Person ID" });
    }

    if (!/^\d+$/.test(personId)) {
      return res.json({
        success: true,
        data: [],
        totalRecords: 0,
        message: "No Records are Found",
      });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("ID", sql.BigInt, personId)
        .input("CollegeName", collegeName)
        .query(`
          SELECT
            CONVERT(varchar(20), TransactionDate, 103) AS TransactionDate,
            CONVERT(varchar, TransactionTime, 108) AS TransactionTime,
            TransactionName,
            [Type],
            AccessionNo,
            Title,
            IDNo,
            PersonName,
            PersonType,
            RenewalDate
          FROM dbo.Transactions
          WHERE IDNo = @ID
            AND CollegeName = @CollegeName
          ORDER BY dbo.Transactions.TransactionDate DESC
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
    console.error("Error searching detail by Person ID:", err.message);
    return res.status(500).json({ success: false, message: "Server error searching Person ID" });
  }
};
