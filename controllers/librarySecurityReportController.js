const { withRetry, sql } = require("../config/db");

const ALLOWED_STATUSES = new Set(["Received", "Refund"]);

// GET /api/library-security-report?collegeName=...&status=Received|Refund
exports.getLibrarySecurityReport = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const status = String(req.query.status || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Please select Collegename" });
    }

    if (!ALLOWED_STATUSES.has(status)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid status" });
    }

    const data = await withRetry(async (pool) => {
      const [rowsRes, addrRes] = await Promise.all([
        pool
          .request()
          .input("Status", sql.VarChar, status)
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT
              CONVERT(varchar(100), Date, 103) AS Date,
              IDNo,
              CollegeName,
              StudentName,
              Batch,
              Course,
              ClassRollNo,
              SecurityAmount,
              Status,
              UserName
            FROM dbo.LibrarySecurity
            WHERE Status = @Status
              AND CollegeName = @CollegeName
            ORDER BY Date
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
      const totalAmount = rows.reduce(
        (sum, r) => sum + (Number(r.SecurityAmount) || 0),
        0
      );

      return {
        collegeName,
        status,
        address1: addr?.AddressLine1 ? String(addr.AddressLine1).trim() : "",
        address2: addr?.AddressLine2 ? String(addr.AddressLine2).trim() : "",
        totalRecords: rows.length,
        totalAmount,
        rows,
      };
    });

    return res.json({
      success: true,
      data,
      message: data.rows.length > 0 ? "" : "No record found",
    });
  } catch (err) {
    console.error("Error loading library security report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading library security report" });
  }
};
