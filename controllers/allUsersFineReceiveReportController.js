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

function formatDdMmYyyy(iso) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// GET /api/all-users-fine-receive-report?collegeName=...&betweenDates=true|false&from=YYYY-MM-DD&to=YYYY-MM-DD
exports.getAllUsersFineReceiveReport = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const betweenDates =
      String(req.query.betweenDates || "false").trim().toLowerCase() === "true";
    const from = String(req.query.from || "").trim();
    const to = String(req.query.to || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select the College Name" });
    }

    if (betweenDates) {
      if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) {
        return res
          .status(400)
          .json({ success: false, message: "Select valid From and To dates" });
      }
    }

    const data = await withRetry(async (pool) => {
      const request = pool.request().input("CollegeName", sql.VarChar, collegeName);
      let dateClause = "";

      if (betweenDates) {
        request.input("DateFrom", sql.Date, from);
        request.input("DateTo", sql.Date, to);
        dateClause = `
          AND DateOfFine >= CAST(@DateFrom AS DATETIME)
          AND DateOfFine < DATEADD(day, 1, CAST(@DateTo AS DATETIME))
        `;
      }

      const [rowsRes, addrRes] = await Promise.all([
        request.query(`
          SELECT
            Userid,
            SUM(Fine) AS Fine
          FROM dbo.FineReceived
          WHERE CollegeName = @CollegeName
            ${dateClause}
          GROUP BY UserID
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
        Userid: r.Userid != null ? String(r.Userid).trim() : "",
        Fine: Number(r.Fine) || 0,
      }));
      const addr = addrRes.recordset?.[0];
      const totalFine = rows.reduce((sum, r) => sum + r.Fine, 0);

      return {
        collegeName,
        address1: addr?.AddressLine1 ? String(addr.AddressLine1).trim() : "",
        address2: addr?.AddressLine2 ? String(addr.AddressLine2).trim() : "",
        dateFrom: betweenDates ? formatDdMmYyyy(from) : "All",
        dateTo: betweenDates ? formatDdMmYyyy(to) : "All",
        totalRecords: rows.length,
        totalFine,
        rows,
      };
    });

    return res.json({
      success: true,
      data,
      message: data.rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error loading all users fine receive report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading all users fine receive report" });
  }
};
