const { withRetry, sql } = require("../config/db");

// GET /api/print-fine-report?collegeName=...&idNo=...&printCollegeName=...
exports.getPrintFineReport = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const idNo = String(req.query.idNo || "").trim();
    const printCollegeName = String(req.query.printCollegeName || "").trim();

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

    if (!idNo) {
      return res
        .status(400)
        .json({ success: false, message: "Enter IDNo." });
    }

    if (!/^\d{1,18}$/.test(idNo)) {
      return res
        .status(400)
        .json({ success: false, message: "Enter valid numeric IDNo." });
    }

    const data = await withRetry(async (pool) => {
      const [rowsRes, personRes, addrRes] = await Promise.all([
        pool
          .request()
          .input("IDNo", sql.BigInt, idNo)
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT
              Title,
              Author,
              AccessionNo,
              CONVERT(varchar(20), DateOfIssue, 103) AS DateOfIssue,
              CONVERT(varchar(20), LastReturnDate, 103) AS LastReturnDate,
              CONVERT(varchar(20), DateOfFine, 103) AS DateOfFine,
              Fine
            FROM dbo.FineRegister
            WHERE IDNo = @IDNo
              AND CollegeName = @CollegeName
            ORDER BY DateOfFine ASC
          `),
        pool
          .request()
          .input("IDNo", sql.BigInt, idNo)
          .query(`
            SELECT TOP 1 Name, IDNo
            FROM dbo.FineRegister
            WHERE IDNo = @IDNo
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
      const person = personRes.recordset?.[0];
      const addr = addrRes.recordset?.[0];
      const totalFine = rows.reduce(
        (sum, r) => sum + (Number(r.Fine) || 0),
        0
      );

      return {
        collegeName,
        printCollegeName,
        idNo,
        name: person?.Name != null ? String(person.Name).trim() : "",
        address1: addr?.AddressLine1 ? String(addr.AddressLine1).trim() : "",
        address2: addr?.AddressLine2 ? String(addr.AddressLine2).trim() : "",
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
    console.error("Error loading fine report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading fine report" });
  }
};
