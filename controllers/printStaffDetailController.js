const { withRetry, sql } = require("../config/db");

// GET /api/print-staff-detail?collegeName=...
exports.getPrintStaffDetail = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    const data = await withRetry(async (pool) => {
      const [rowsRes, addrRes] = await Promise.all([
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT
              CollegeName,
              IDNo,
              Name,
              Designation,
              Department,
              PermanentAddress,
              ContactNo,
              MobileNo
            FROM dbo.Staff
            WHERE CollegeName = @CollegeName
            ORDER BY IDNo ASC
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
      message: data.rows.length > 0 ? "" : "No record found for Print",
    });
  } catch (err) {
    console.error("Error loading staff detail report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading staff detail report" });
  }
};
