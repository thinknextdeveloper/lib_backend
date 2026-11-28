const { withRetry } = require("../config/db");

// GET /api/search-cd?cdNo=...&collegeName=...
exports.searchCdById = async (req, res) => {
  try {
    const cdNo = String(req.query.cdNo || "").trim();
    const collegeName = String(req.query.collegeName || "").trim();

    if (!cdNo) {
      return res.status(400).json({ success: false, message: "Enter CD No." });
    }

    const colCheck = await withRetry((pool) =>
      pool.request().query(`SELECT COL_LENGTH('dbo.stockCD', 'VolumeNo') AS len`)
    );
    const hasVolumeNo = Boolean(colCheck.recordset?.[0]?.len);
    const volumeSelect = hasVolumeNo ? "VolumeNo," : "NULL AS VolumeNo,";

    const filterByCollege = Boolean(collegeName && collegeName !== "Select");

    const result = await withRetry((pool) => {
      const request = pool.request().input("CDID", cdNo);
      let sql = `
        SELECT
          CollegeName,
          CONVERT(varchar(20), [Date], 111) AS [Date],
          CDID,
          CDType,
          Title,
          ${volumeSelect}
          Author,
          Publisher,
          [Month],
          [Year],
          Remarks,
          UserID
        FROM dbo.stockCD
        WHERE LTRIM(RTRIM(CAST(CDID AS VARCHAR(50)))) = @CDID
      `;

      if (filterByCollege) {
        request.input("CollegeName", collegeName);
        sql += ` AND CollegeName = @CollegeName`;
      }

      return request.query(sql);
    });

    const rows = result.recordset || [];
    return res.json({
      success: true,
      data: rows,
      totalRecords: rows.length,
      message: rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error searching CD by ID:", err.message);
    return res.status(500).json({ success: false, message: "Server error searching CD details" });
  }
};
