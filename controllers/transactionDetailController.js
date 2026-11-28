const { withRetry, sql } = require("../config/db");

// GET /api/transaction-detail/users?collegeName=...
exports.getUserIds = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    if (!collegeName || collegeName === "Select") {
      return res.json({ success: true, data: [] });
    }

    const loginType = String(req.user?.loginType || "").trim();
    const userName = String(req.user?.userName || "").trim();
    const isAdmin = loginType.toLowerCase() === "admin";

    const result = await withRetry((pool) => {
      const request = pool.request().input("CollegeName", collegeName);
      let query = `
        SELECT DISTINCT UserName
        FROM dbo.UserMaster
        WHERE CollegeName = @CollegeName
          AND ApplicationName = 'Library'
          AND ApplicationType = 'Windows'
      `;

      if (!isAdmin) {
        request.input("UserName", userName);
        query += ` AND UserName = @UserName`;
      }

      query += ` ORDER BY UserName ASC`;
      return request.query(query);
    });

    const userIds = (result.recordset || [])
      .map((r) => (r.UserName != null ? String(r.UserName).trim() : ""))
      .filter(Boolean);

    return res.json({ success: true, data: userIds });
  } catch (err) {
    console.error("Error fetching user IDs for transaction detail:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading User ID list" });
  }
};

// POST /api/transaction-detail/search
exports.getTransactionDetails = async (req, res) => {
  try {
    const rawUserIds = Array.isArray(req.body?.userIds) ? req.body.userIds : [];
    const cleaned = rawUserIds
      .map((id) => String(id ?? "").trim())
      .filter(Boolean);

    if (cleaned.length === 0) {
      return res.status(400).json({
        success: false,
        message: "You must select an User ID No.",
      });
    }

    const numericUserIds = Array.from(new Set(cleaned.filter((id) => /^\d+$/.test(id))));
    if (numericUserIds.length === 0) {
      return res.json({
        success: true,
        data: [],
        totalRecords: 0,
        message: "No Record found",
      });
    }

    const result = await withRetry((pool) => {
      const request = pool.request();
      const paramNames = numericUserIds.map((uid, idx) => {
        const name = `uid_${idx}`;
        request.input(name, sql.BigInt, uid);
        return `@${name}`;
      });

      return request.query(`
        SELECT
          CollegeName,
          CONVERT(varchar(20), TransactionDate, 103) AS TransactionDate,
          CONVERT(varchar, TransactionTime, 108) AS [Transaction Time],
          TransactionName,
          [Type],
          AccessionNo,
          Title,
          IDNo,
          PersonName,
          PersonType,
          RenewalDate,
          UserID,
          UserName
        FROM dbo.Transactions
        WHERE UserID IN (${paramNames.join(",")})
        ORDER BY TransactionTime ASC
      `);
    });

    const rows = result.recordset || [];
    return res.json({
      success: true,
      data: rows,
      totalRecords: rows.length,
      message: rows.length > 0 ? "" : "No Record found",
    });
  } catch (err) {
    console.error("Error fetching transaction details:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading transaction details" });
  }
};
