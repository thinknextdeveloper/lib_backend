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

// GET /api/pending-fine-report?collegeName=...&betweenDates=true|false&from=YYYY-MM-DD&to=YYYY-MM-DD
exports.getPendingFineReport = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const betweenDates =
      String(req.query.betweenDates || "false").trim().toLowerCase() === "true";
    const from = String(req.query.from || "").trim();
    const to = String(req.query.to || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    if (betweenDates) {
      if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) {
        return res
          .status(400)
          .json({ success: false, message: "Select valid From and To dates" });
      }
    }

    const rows = await withRetry(async (pool) => {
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

      const result = await request.query(`
        SELECT
          CollegeName,
          IDNo,
          Name,
          AccessionNo,
          Title,
          Fine,
          Discipline,
          (
            SELECT SUM(Fine)
            FROM dbo.FineRegister
            WHERE CollegeName = @CollegeName
              AND FineStatus IS NULL
          ) AS Total_PendingFine
        FROM dbo.FineRegister
        WHERE CollegeName = @CollegeName
          AND FineStatus IS NULL
          ${dateClause}
      `);

      return result.recordset || [];
    });

    const totalPendingFine =
      rows.length > 0 ? Number(rows[0].Total_PendingFine || 0) : 0;
    const filteredFineTotal = rows.reduce(
      (sum, r) => sum + (Number(r.Fine) || 0),
      0
    );

    return res.json({
      success: true,
      data: {
        collegeName,
        dateFrom: betweenDates ? formatDdMmYyyy(from) : "All",
        dateTo: betweenDates ? formatDdMmYyyy(to) : "All",
        totalRecords: rows.length,
        totalPendingFine,
        filteredFineTotal,
        rows,
      },
      message: rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error loading pending fine report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading pending fine report" });
  }
};
