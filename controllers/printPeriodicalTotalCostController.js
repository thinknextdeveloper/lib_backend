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

// GET /api/print-periodical-total-cost?collegeName=...&mode=date|month|all&from=YYYY-MM-DD&to=YYYY-MM-DD&month=1..12&year=YYYY
exports.getPeriodicalTotalCost = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const mode = String(req.query.mode || "all").trim().toLowerCase();
    const from = String(req.query.from || "").trim();
    const to = String(req.query.to || "").trim();
    const month = Number(req.query.month || 0);
    const year = Number(req.query.year || 0);

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    if (!["date", "month", "all"].includes(mode)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid report mode" });
    }

    if (mode === "date") {
      if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
        return res
          .status(400)
          .json({ success: false, message: "Select valid From and To dates" });
      }
    } else if (mode === "month") {
      if (
        !Number.isInteger(month) ||
        month < 1 ||
        month > 12 ||
        !Number.isInteger(year) ||
        year < 1900 ||
        year > 2100
      ) {
        return res
          .status(400)
          .json({ success: false, message: "Please specify month and year" });
      }
    }

    const data = await withRetry(async (pool) => {
      const request = pool.request().input("CollegeName", sql.VarChar, collegeName);
      let extraWhere = "";

      if (mode === "date") {
        request.input("DateFrom", sql.Date, from);
        request.input("DateTo", sql.Date, to);
        extraWhere = `
          AND StockMagazine.SubscriptionFrom <= CAST(@DateFrom AS DATETIME)
          AND NOT (StockMagazine.SubscriptionTo <= CAST(@DateTo AS DATETIME))
        `;
      } else if (mode === "month") {
        request.input("MonthIndex", sql.Int, month);
        request.input("YearVal", sql.Int, year);
        extraWhere = `
          AND MONTH(StockMagazine.SubscriptionFrom) = @MonthIndex
          AND YEAR(StockMagazine.SubscriptionFrom) = @YearVal
        `;
      }

      const [rowsRes, addrRes] = await Promise.all([
        request.query(`
          SELECT
            StockMagazine.Periodicity,
            StockMagazine.Title,
            StockMagazine.SubscriptionNo,
            SUM(MagazineReceive.Received) AS [Received],
            StockMagazine.PriceperCopy,
            (SUM(MagazineReceive.Received) * StockMagazine.PriceperCopy) AS Amount,
            StockMagazine.TotalAmount
          FROM dbo.StockMagazine AS StockMagazine
          LEFT JOIN dbo.MagazineReceive AS MagazineReceive
            ON StockMagazine.SerialNo = MagazineReceive.ID
           AND StockMagazine.CollegeName = MagazineReceive.CollegeName
          WHERE StockMagazine.CollegeName = @CollegeName
            ${extraWhere}
          GROUP BY
            StockMagazine.Periodicity,
            StockMagazine.Title,
            StockMagazine.PriceperCopy,
            StockMagazine.SubscriptionNo,
            StockMagazine.TotalAmount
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
      const grandAmount = rows.reduce((s, r) => s + (Number(r.Amount) || 0), 0);
      const grandPaid = rows.reduce((s, r) => s + (Number(r.TotalAmount) || 0), 0);

      return {
        collegeName,
        address1: addr?.AddressLine1 ? String(addr.AddressLine1).trim() : "",
        address2: addr?.AddressLine2 ? String(addr.AddressLine2).trim() : "",
        totalRecords: rows.length,
        grandAmount,
        grandPaid,
        rows,
      };
    });

    return res.json({
      success: true,
      data,
      message: data.rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error loading periodical total cost report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading periodical total cost report" });
  }
};
