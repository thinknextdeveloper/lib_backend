const { withRetry, sql } = require("../config/db");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const SORT_ORDER_MAP = {
  "Date Time": "TR.TransactionTime ASC",
  Transaction: "TR.TransactionName ASC",
  Item: "TR.[Type] ASC",
  "Accession No.": "TR.AccessionNo ASC",
  Title: "TR.Title ASC",
  "Person ID": "TR.ID ASC",
  "Person Name": "TR.PersonName ASC",
  "Person Type": "TR.PersonType ASC",
  "Transaction Name": "TR.TransactionName ASC, TR.AccessionNo ASC",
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

// GET /api/print-transaction-report?collegeName=...&from=YYYY-MM-DD&to=YYYY-MM-DD&sortBy=...
exports.getPrintTransactionReport = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const from = String(req.query.from || "").trim();
    const to = String(req.query.to || "").trim();
    const sortBy = String(req.query.sortBy || "").trim();

    if (!sortBy || sortBy === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select Sort By Type" });
    }

    const orderByClause = SORT_ORDER_MAP[sortBy];
    if (!orderByClause) {
      return res
        .status(400)
        .json({ success: false, message: "Select Sort By Type" });
    }

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) {
      return res
        .status(400)
        .json({ success: false, message: "Select valid From and To dates" });
    }

    const data = await withRetry(async (pool) => {
      const [rowsRes, countsRes, addrRes] = await Promise.all([
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .input("DateFrom", sql.Date, from)
          .input("DateTo", sql.Date, to)
          .query(`
            SELECT
              TR.IDNo,
              TR.TransactionName,
              TR.[Type],
              TR.AccessionNo,
              TR.Title,
              TR.PersonName,
              TR.PersonType,
              AD.ClassRollNo,
              AD.Course,
              AD.Batch
            FROM dbo.Transactions AS TR
            LEFT OUTER JOIN dbo.Admissions AS AD
              ON AD.IDNo = TR.IDNo
            WHERE TR.CollegeName = @CollegeName
              AND TR.TransactionDate >= CAST(@DateFrom AS DATETIME)
              AND TR.TransactionDate < DATEADD(day, 1, CAST(@DateTo AS DATETIME))
            ORDER BY ${orderByClause}
          `),
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .input("DateFrom", sql.Date, from)
          .input("DateTo", sql.Date, to)
          .query(`
            SELECT
              COUNT(*) AS TotalTransactions,
              ISNULL(SUM(CASE WHEN TransactionName = 'Issue' AND [Type] = 'Book' THEN 1 ELSE 0 END), 0) AS TotalBooksIssued,
              ISNULL(SUM(CASE WHEN TransactionName = 'Issue' AND [Type] = 'CD' THEN 1 ELSE 0 END), 0) AS TotalCdIssued,
              ISNULL(SUM(CASE WHEN TransactionName = 'Renew' AND [Type] = 'Book' THEN 1 ELSE 0 END), 0) AS TotalBooksRenewed,
              ISNULL(SUM(CASE WHEN TransactionName = 'Return' AND [Type] = 'Book' THEN 1 ELSE 0 END), 0) AS TotalBooksReturned,
              ISNULL(SUM(CASE WHEN TransactionName = 'Return' AND [Type] = 'CD' THEN 1 ELSE 0 END), 0) AS TotalCdReturned
            FROM dbo.Transactions
            WHERE CollegeName = @CollegeName
              AND TransactionDate >= CAST(@DateFrom AS DATETIME)
              AND TransactionDate < DATEADD(day, 1, CAST(@DateTo AS DATETIME))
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

      const rows = (rowsRes.recordset || []).map((r) => ({
        IDNo: r.IDNo != null ? String(r.IDNo).trim() : "",
        TransactionName: r.TransactionName != null ? String(r.TransactionName).trim() : "",
        Type: r.Type != null ? String(r.Type).trim() : "",
        AccessionNo: r.AccessionNo != null ? String(r.AccessionNo).trim() : "",
        Title: r.Title != null ? String(r.Title).trim() : "",
        PersonName: r.PersonName != null ? String(r.PersonName).trim() : "",
        PersonType: r.PersonType != null ? String(r.PersonType).trim() : "",
        ClassRollNo: r.ClassRollNo != null ? String(r.ClassRollNo).trim() : "",
        Course: r.Course != null ? String(r.Course).trim() : "",
        Batch: r.Batch != null ? String(r.Batch).trim() : "",
      }));

      const counts = countsRes.recordset?.[0] || {};
      const addr = addrRes.recordset?.[0];

      return {
        collegeName,
        address1: addr?.AddressLine1 ? String(addr.AddressLine1).trim() : "",
        address2: addr?.AddressLine2 ? String(addr.AddressLine2).trim() : "",
        from,
        to,
        sortBy,
        summary: {
          totalTransactions: Number(counts.TotalTransactions) || rows.length,
          totalBooksIssued: Number(counts.TotalBooksIssued) || 0,
          totalCdIssued: Number(counts.TotalCdIssued) || 0,
          totalBooksRenewed: Number(counts.TotalBooksRenewed) || 0,
          totalBooksReturned: Number(counts.TotalBooksReturned) || 0,
          totalCdReturned: Number(counts.TotalCdReturned) || 0,
        },
        rows,
      };
    });

    return res.json({
      success: true,
      data,
      message: data.rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error loading transaction report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading transaction report" });
  }
};
