const { withRetry } = require("../config/db");

// GET /api/mag-alert?collegeName=...
exports.getMagAlerts = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.json({
        success: true,
        data: [],
        totalRecords: 0,
      });
    }

    const rows = await withRetry(async (pool) => {
      const q = await pool
        .request()
        .input("CollegeName", collegeName)
        .query(`
          SELECT
            Title,
            CONVERT(VARCHAR(20), SubscriptionFrom, 103) AS SubscriptionFrom,
            CONVERT(VARCHAR(20), SubScriptionTo, 103) AS SubScriptionTo
          FROM dbo.StockMagazine
          WHERE CollegeName = @CollegeName
            AND SubscriptionTo <= DATEADD(day, 60, GETDATE())
        `);
      return q.recordset || [];
    });

    return res.json({
      success: true,
      data: rows,
      totalRecords: rows.length,
    });
  } catch (err) {
    console.error("Error loading magazine renewal alerts:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading magazine alerts" });
  }
};
