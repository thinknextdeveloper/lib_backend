const { withRetry, sql } = require("../config/db");

const INT_RE = /^\d+$/;

// GET /api/print-account-report?collegeName=...&idNo=...
exports.getPrintAccountReport = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const idNo = String(req.query.idNo || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    if (!idNo || !INT_RE.test(idNo)) {
      return res.json({
        success: true,
        data: {
          collegeName,
          idNo,
          name: "",
          discipline: "",
          address1: "",
          address2: "",
          totalRecords: 0,
          rows: [],
        },
        message: "No Record Found",
      });
    }

    const data = await withRetry(async (pool) => {
      const [rowsRes, addrRes] = await Promise.all([
        pool
          .request()
          .input("CollegeName", sql.NVarChar, collegeName)
          .input("IDNo", sql.BigInt, idNo)
          .query(`
            SELECT
              WhomIssued,
              Discipline,
              Author,
              Title,
              IDNo,
              CONVERT(varchar(20), IssueDate, 103) AS IssueDate,
              AccessionNo,
              CONVERT(varchar(20), LastReturnDate, 103) AS LastReturnDate
            FROM dbo.IssueRegister
            WHERE CollegeName = @CollegeName
              AND IDNo = @IDNo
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
      const first = rows[0];

      return {
        collegeName,
        idNo,
        name: first?.WhomIssued ? String(first.WhomIssued).trim() : "",
        discipline: first?.Discipline ? String(first.Discipline).trim() : "",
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
    console.error("Error loading account report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading account report" });
  }
};
