const { sql, withRetry } = require("../config/db");

// GET /api/settings/location?college=...
exports.locationDetails = async (req, res) => {
  try {
    const { college } = req.query;
    if (!college || college === "Select")
      return res.status(400).json({ message: "Select College Name" });

    const rows = await withRetry(async (pool) => {
      const rs = await pool
        .request()
        .input("CollegeName", sql.NVarChar, college)
        .query(
          `SELECT Location, Title, Author, Edition
           FROM StockRegister
           WHERE CollegeName = @CollegeName
           ORDER BY Location`
        );
      return rs.recordset;
    });

    res.json({ rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: e.message || "Server error" });
  }
};