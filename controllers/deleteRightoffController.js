const { withRetry, sql } = require("../config/db");

// GET /api/delete-rightoff?collegeName=...&accessionNo=...
exports.listRightoffToDelete = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const accessionNo = String(req.query.accessionNo || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Please select Collegename" });
    }

    if (accessionNo && !/^\d+$/.test(accessionNo)) {
      return res.json({
        success: true,
        data: [],
        totalRecords: 0,
        message: "Sorry! no record found",
      });
    }

    const result = await withRetry(async (pool) => {
      const tblCheck = await pool
        .request()
        .query(`SELECT OBJECT_ID('dbo.Rightofbooks', 'U') AS objId`);
      if (!tblCheck.recordset?.[0]?.objId) {
        return { recordset: [] };
      }

      const request = pool.request().input("CollegeName", collegeName);
      let query = `
        SELECT
          Rightofbooks.CollegeName,
          Rightofbooks.AccessionNo,
          Rightofbooks.Title,
          StockRegister.Author,
          StockRegister.Edition,
          StockRegister.Publisher
        FROM dbo.StockRegister
        INNER JOIN dbo.Rightofbooks
          ON Rightofbooks.AccessionNo = StockRegister.AccessionNo
         AND Rightofbooks.CollegeName = StockRegister.CollegeName
        WHERE Rightofbooks.CollegeName = @CollegeName
      `;

      if (accessionNo) {
        request.input("AccessionNo", sql.BigInt, accessionNo);
        query += ` AND Rightofbooks.AccessionNo = @AccessionNo`;
      }

      query += ` ORDER BY Rightofbooks.AccessionNo ASC`;
      return request.query(query);
    });

    const rows = result.recordset || [];
    return res.json({
      success: true,
      data: rows,
      totalRecords: rows.length,
      message: rows.length > 0 ? "" : "Sorry! no record found",
    });
  } catch (err) {
    console.error("Error loading rightoff books for delete:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading write-off records" });
  }
};

// POST /api/delete-rightoff/delete
exports.deleteRightoffRecords = async (req, res) => {
  try {
    const collegeName = String(req.body?.collegeName || "").trim();
    const rawAccessions = Array.isArray(req.body?.accessionNos) ? req.body.accessionNos : [];

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Please select Collegename" });
    }

    const accessionNos = Array.from(
      new Set(
        rawAccessions
          .map((a) => String(a ?? "").trim())
          .filter((a) => /^\d+$/.test(a))
      )
    );

    if (accessionNos.length === 0) {
      return res.status(400).json({ success: false, message: "Select at least one record to delete" });
    }

    const deletedCount = await withRetry(async (pool) => {
      const tblCheck = await pool
        .request()
        .query(`SELECT OBJECT_ID('dbo.Rightofbooks', 'U') AS objId`);
      if (!tblCheck.recordset?.[0]?.objId) {
        return 0;
      }

      let totalDeleted = 0;
      const chunkSize = 500;

      for (let i = 0; i < accessionNos.length; i += chunkSize) {
        const chunk = accessionNos.slice(i, i + chunkSize);
        const delReq = pool.request().input("CollegeName", collegeName);
        const params = chunk.map((acc, idx) => {
          const name = `acc_${idx}`;
          delReq.input(name, sql.BigInt, acc);
          return `@${name}`;
        });

        const delRes = await delReq.query(`
          DELETE FROM dbo.Rightofbooks
          WHERE CollegeName = @CollegeName
            AND AccessionNo IN (${params.join(",")})
        `);
        totalDeleted += delRes.rowsAffected?.[0] || 0;
      }

      return totalDeleted;
    });

    return res.json({
      success: true,
      data: { deletedCount },
      message: "Delete Successfully",
    });
  } catch (err) {
    console.error("Error deleting rightoff records:", err.message);
    return res.status(500).json({ success: false, message: "Server error deleting write-off records" });
  }
};
