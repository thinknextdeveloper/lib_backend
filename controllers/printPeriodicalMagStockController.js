const { withRetry, sql } = require("../config/db");

// GET /api/print-periodical-mag-stock?collegeName=...&mode=show|print
exports.getPeriodicalMagStock = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const mode = String(req.query.mode || "print").trim().toLowerCase();

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    if (!["show", "print"].includes(mode)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid mode" });
    }

    const joinType = mode === "show" ? "LEFT JOIN" : "INNER JOIN";

    const data = await withRetry(async (pool) => {
      const [rowsRes, addrRes] = await Promise.all([
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT DISTINCT
              StockMagazine.Periodicity,
              StockMagazine.Title,
              StockMagazine.Source,
              StockMagazine.Publisher,
              CONVERT(varchar(20), StockMagazine.SubscriptionFrom, 103) AS SubscriptionFrom,
              CONVERT(varchar(20), StockMagazine.SubscriptionTo, 103) AS SubscriptionTo,
              SUM(MagazineReceive.Received) AS Received
            FROM dbo.StockMagazine AS StockMagazine
            ${joinType} dbo.MagazineReceive AS MagazineReceive
              ON StockMagazine.SerialNo = MagazineReceive.ID
             AND StockMagazine.CollegeName = MagazineReceive.CollegeName
            WHERE StockMagazine.CollegeName = @CollegeName
            GROUP BY
              StockMagazine.Periodicity,
              StockMagazine.Title,
              StockMagazine.Source,
              StockMagazine.Publisher,
              StockMagazine.SubscriptionFrom,
              StockMagazine.SubscriptionTo
            ORDER BY StockMagazine.Periodicity ASC, StockMagazine.Title ASC
          `),
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT TOP 1 AddressLine1, AddressLine2
            FROM dbo.MasterCollege
            WHERE CollegeName = @CollegeName
          `),
      ]);

      const rows = rowsRes.recordset || [];
      const addr = addrRes.recordset?.[0];
      const totalReceived = rows.reduce(
        (sum, r) => sum + (Number(r.Received) || 0),
        0
      );

      return {
        collegeName,
        address1: addr?.AddressLine1 ? String(addr.AddressLine1).trim() : "",
        address2: addr?.AddressLine2 ? String(addr.AddressLine2).trim() : "",
        totalRecords: rows.length,
        totalReceived,
        rows,
      };
    });

    return res.json({
      success: true,
      data,
      message: data.rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error loading periodical mag stock:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading periodical mag stock" });
  }
};
