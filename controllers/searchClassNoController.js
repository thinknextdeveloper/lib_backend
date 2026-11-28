const { withRetry } = require("../config/db");

// GET /api/search-class-no?collegeName=...&classNo=...
exports.searchByClassNo = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const classNo = String(req.query.classNo || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }

    const classPattern = `%${classNo}%`;

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("ClassNo", classPattern)
        .query(`
          SELECT
            Title,
            AccessionNo,
            Author,
            Publisher,
            Edition,
            ClassNo,
            BookNo,
            [Year],
            Pages,
            Price,
            NetPrice,
            Location
          FROM dbo.StockRegister
          WHERE ClassNo LIKE @ClassNo
        `)
    );

    const rows = result.recordset || [];
    return res.json({
      success: true,
      data: rows,
      totalRecords: rows.length,
      message: rows.length > 0 ? "" : "_No Record Found_",
    });
  } catch (err) {
    console.error("Error searching books by Class No.:", err.message);
    return res.status(500).json({ success: false, message: "Server error searching Class No." });
  }
};
