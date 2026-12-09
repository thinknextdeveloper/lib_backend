const { withRetry, sql } = require("../config/db");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(val) {
  if (!DATE_RE.test(val)) return false;
  const [y, m, d] = val.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

// GET /api/print-mag-detail?collegeName=...&printCollegeName=...&from=YYYY-MM-DD&to=YYYY-MM-DD
exports.getPrintMagDetail = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const printCollegeName = String(req.query.printCollegeName || "").trim();
    const from = String(req.query.from || "").trim();
    const to = String(req.query.to || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    if (!printCollegeName) {
      return res
        .status(400)
        .json({ success: false, message: "Enter College Name" });
    }

    if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) {
      return res
        .status(400)
        .json({ success: false, message: "Select valid From and To dates" });
    }

    const data = await withRetry(async (pool) => {
      const [rowsRes, addrRes] = await Promise.all([
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .input("DateFrom", sql.Date, from)
          .input("DateTo", sql.Date, to)
          .query(`
            SELECT
              Periodicity,
              Title,
              Source,
              Publisher,
              CONVERT(varchar(20), SubscriptionFrom, 103) AS SubscriptionFrom,
              CONVERT(varchar(20), SubscriptionTo, 103) AS SubscriptionTo,
              SubscriptionNo,
              NumberofCopies,
              PricePerCopy
            FROM dbo.StockMagazine
            WHERE CollegeName = @CollegeName
              AND SubscriptionFrom >= CAST(@DateFrom AS DATETIME)
              AND SubscriptionTo <= CAST(@DateTo AS DATETIME)
            ORDER BY Periodicity ASC, Title ASC
          `),
        pool
          .request()
          .input("PrintCollegeName", sql.VarChar, printCollegeName)
          .query(`
            SELECT TOP 1 AddressLine1, AddressLine2
            FROM dbo.MasterCollege
            WHERE CollegeName = @PrintCollegeName
          `),
      ]);

      const rows = rowsRes.recordset || [];
      const addr = addrRes.recordset?.[0];

      return {
        collegeName,
        printCollegeName,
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
    console.error("Error loading periodical detail report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading periodical detail report" });
  }
};
