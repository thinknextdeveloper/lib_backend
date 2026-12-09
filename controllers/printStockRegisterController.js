const { withRetry, sql } = require("../config/db");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const ORDER_BY_MAP = {
  Select: "StockRegister.DateEntry ASC, StockRegister.AccessionNo ASC",
  DateEntry: "StockRegister.DateEntry ASC, StockRegister.AccessionNo ASC",
  AccessionNo: "StockRegister.AccessionNo ASC",
  Title: "StockRegister.Title ASC, StockRegister.AccessionNo ASC",
  Author: "StockRegister.Author ASC, StockRegister.AccessionNo ASC",
  Publisher: "StockRegister.Publisher ASC, StockRegister.AccessionNo ASC",
  ClassNo: "StockRegister.ClassNo ASC, StockRegister.AccessionNo ASC",
  Price: "TRY_CAST(StockRegister.Price AS float) ASC, StockRegister.AccessionNo ASC",
};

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

// GET /api/print-stock-register?collegeName=...&printCollegeName=...&printAll=true|false&from=...&to=...&orderBy=...
exports.getPrintStockRegister = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const printCollegeName = String(req.query.printCollegeName || "").trim();
    const printAll =
      String(req.query.printAll || "false").trim().toLowerCase() === "true";
    const from = String(req.query.from || "").trim();
    const to = String(req.query.to || "").trim();
    const orderByKey = String(req.query.orderBy || "Select").trim();

    if (!printCollegeName) {
      return res
        .status(400)
        .json({ success: false, message: "Enter College Name" });
    }

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select CollegeName" });
    }

    if (!printAll) {
      if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) {
        return res
          .status(400)
          .json({ success: false, message: "Select valid From and To dates" });
      }
    }

    const orderByClause =
      ORDER_BY_MAP[orderByKey] || ORDER_BY_MAP.Select;

    const data = await withRetry(async (pool) => {
      const request = pool.request().input("CollegeName", sql.VarChar, collegeName);
      let dateClause = "";

      if (!printAll) {
        request.input("DateFrom", sql.Date, from);
        request.input("DateTo", sql.Date, to);
        dateClause = `
          AND DateEntry >= CAST(@DateFrom AS DATETIME)
          AND DateEntry < DATEADD(day, 1, CAST(@DateTo AS DATETIME))
        `;
      }

      const [rowsRes, addrRes] = await Promise.all([
        request.query(`
          SELECT
            CONVERT(varchar(20), DateEntry, 103) AS DateEntry,
            AccessionNo,
            Title,
            Author,
            Edition,
            Publisher,
            Source,
            BookNo,
            ClassNo,
            Price,
            NetPrice,
            BillNo,
            REPLACE(BillDate, '12:00AM', '') AS BillDate
          FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
            ${dateClause}
          ORDER BY ${orderByClause}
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

      let totalPrice = 0;
      let totalNetPrice = 0;
      for (const r of rows) {
        totalPrice += parseFloat(r.Price) || 0;
        totalNetPrice += parseFloat(r.NetPrice) || 0;
      }

      return {
        collegeName,
        printCollegeName,
        address1: addr?.AddressLine1 ? String(addr.AddressLine1).trim() : "",
        address2: addr?.AddressLine2 ? String(addr.AddressLine2).trim() : "",
        totalRecords: rows.length,
        totalPrice: Math.round(totalPrice * 100) / 100,
        totalNetPrice: Math.round(totalNetPrice * 100) / 100,
        rows,
      };
    });

    return res.json({
      success: true,
      data,
      message: data.rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error loading stock register report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading stock register report" });
  }
};
