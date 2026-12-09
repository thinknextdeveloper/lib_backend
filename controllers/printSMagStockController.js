const { withRetry, sql } = require("../config/db");

function getCutoffDateIso(daysAhead = 40) {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysAhead);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// GET /api/print-smag-stock/periodicities?collegeName=...
exports.getPeriodicities = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    if (!collegeName || collegeName === "Select") {
      return res.json({ success: true, data: [] });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", sql.VarChar, collegeName)
        .query(`
          SELECT DISTINCT Periodicity
          FROM dbo.StockMagazine
          WHERE CollegeName = @CollegeName
            AND Periodicity IS NOT NULL
            AND LTRIM(RTRIM(Periodicity)) <> ''
          ORDER BY Periodicity ASC
        `)
    );

    const periodicities = (result.recordset || [])
      .map((r) => (r.Periodicity != null ? String(r.Periodicity).trim() : ""))
      .filter(Boolean);

    return res.json({ success: true, data: periodicities });
  } catch (err) {
    console.error("Error loading periodicities for mag stock:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading periodicities" });
  }
};

// GET /api/print-smag-stock?collegeName=...&periodicity=...&printAll=true|false
exports.getSMagStock = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const periodicity = String(req.query.periodicity || "").trim();
    const printAll =
      String(req.query.printAll || "false").trim().toLowerCase() === "true";

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    if (!printAll && !periodicity) {
      return res
        .status(400)
        .json({ success: false, message: "Select Periodicity" });
    }

    const cutoffIso = getCutoffDateIso(40);

    const data = await withRetry(async (pool) => {
      const request = pool
        .request()
        .input("CollegeName", sql.VarChar, collegeName)
        .input("CutoffDate", sql.Date, cutoffIso);

      let periodicityClause = "";
      if (!printAll && periodicity) {
        request.input("Periodicity", sql.VarChar, periodicity);
        periodicityClause = "AND StockMagazine.Periodicity = @Periodicity";
      }

      const [rowsRes, addrRes] = await Promise.all([
        request.query(`
          SELECT
            CONVERT(varchar(20), StockMagazine.Date, 103) AS DateEntry1,
            StockMagazine.SerialNo,
            StockMagazine.Title,
            StockMagazine.Source,
            StockMagazine.Publisher,
            CONVERT(varchar(20), StockMagazine.SubscriptionFrom, 103) AS SubscriptionFrom,
            CONVERT(varchar(20), StockMagazine.SubscriptionTo, 103) AS SubscriptionTo,
            CONVERT(varchar(20), StockMagazine.DateOfFirstIssue, 103) AS DateOfFirstIssue,
            StockMagazine.Periodicity,
            StockMagazine.NumberOfCopies,
            StockMagazine.NumberOfIssues,
            StockMagazine.SubscriptionNo,
            StockMagazine.TotalAmount,
            StockMagazine.PriceperCopy,
            StockMagazine.Remarks,
            StockMagazine.Category,
            StockMagazine.OrderNo,
            StockMagazine.DraftNo,
            StockMagazine.BillNo,
            CONVERT(varchar(20), MagazineReceive.ReceiveDate, 103) AS ReceiveDate,
            MagazineReceive.Title AS ReceiveTitle,
            MagazineReceive.CopiesToReceive,
            MagazineReceive.Received,
            MagazineReceive.LibUser,
            MagazineReceive.Volume,
            MagazineReceive.Number,
            MagazineReceive.Remarks AS Remarks1
          FROM dbo.StockMagazine AS StockMagazine
          LEFT JOIN dbo.MagazineReceive AS MagazineReceive
            ON StockMagazine.SerialNo = MagazineReceive.ID
           AND StockMagazine.CollegeName = MagazineReceive.CollegeName
          WHERE StockMagazine.CollegeName = @CollegeName
            AND MagazineReceive.ExpectedDate <= CAST(@CutoffDate AS DATETIME)
            ${periodicityClause}
          ORDER BY StockMagazine.SerialNo ASC, MagazineReceive.ExpectedDate ASC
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

      return {
        collegeName,
        address1: addr?.AddressLine1 ? String(addr.AddressLine1).trim() : "",
        address2: addr?.AddressLine2 ? String(addr.AddressLine2).trim() : "",
        totalRecords: rows.length,
        rows,
      };
    });

    return res.json({
      success: true,
      data,
      message: data.rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error loading mag stock report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading mag stock report" });
  }
};
