const { withRetry, sql } = require("../config/db");

// GET /api/delete-stock-verification?collegeName=...&accessionNo=...&page=1&pageSize=100
exports.listStockVerificationToDelete = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const accessionNo = String(req.query.accessionNo || "").trim();
    const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
    const pageSize = Math.min(500, Math.max(1, parseInt(String(req.query.pageSize || "100"), 10) || 100));
    const offset = (page - 1) * pageSize;

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Please select Collegename" });
    }

    if (accessionNo && !/^\d+$/.test(accessionNo)) {
      return res.json({
        success: true,
        data: [],
        totalRecords: 0,
        page,
        pageSize,
        message: "Sorry! no record found",
      });
    }

    const result = await withRetry(async (pool) => {
      const tblCheck = await pool
        .request()
        .query(`SELECT OBJECT_ID('dbo.StockVerification', 'U') AS objId`);
      if (!tblCheck.recordset?.[0]?.objId) {
        return { totalRecords: 0, rows: [] };
      }

      const whereClause = accessionNo
        ? `WHERE StockVerification.CollegeName = @CollegeName AND StockVerification.AccessionNo = @AccessionNo`
        : `WHERE StockVerification.CollegeName = @CollegeName`;

      const countReq = pool.request().input("CollegeName", collegeName);
      if (accessionNo) countReq.input("AccessionNo", sql.BigInt, accessionNo);

      const countRes = await countReq.query(`
        SELECT COUNT(*) AS total
        FROM dbo.StockRegister
        INNER JOIN dbo.StockVerification
          ON StockVerification.AccessionNo = StockRegister.AccessionNo
         AND StockVerification.CollegeName = StockRegister.CollegeName
        ${whereClause}
      `);
      const totalRecords = Number(countRes.recordset?.[0]?.total || 0);

      if (totalRecords === 0) {
        return { totalRecords: 0, rows: [] };
      }

      const dataReq = pool
        .request()
        .input("CollegeName", collegeName)
        .input("Offset", sql.Int, offset)
        .input("PageSize", sql.Int, pageSize);
      if (accessionNo) dataReq.input("AccessionNo", sql.BigInt, accessionNo);

      const dataRes = await dataReq.query(`
        SELECT
          StockVerification.CollegeName,
          StockVerification.AccessionNo,
          StockRegister.Title,
          StockRegister.Author,
          StockRegister.Edition,
          StockRegister.Publisher
        FROM dbo.StockRegister
        INNER JOIN dbo.StockVerification
          ON StockVerification.AccessionNo = StockRegister.AccessionNo
         AND StockVerification.CollegeName = StockRegister.CollegeName
        ${whereClause}
        ORDER BY StockVerification.AccessionNo ASC
        OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY
      `);

      return { totalRecords, rows: dataRes.recordset || [] };
    });

    return res.json({
      success: true,
      data: result.rows,
      totalRecords: result.totalRecords,
      page,
      pageSize,
      message: result.totalRecords > 0 ? "" : "Sorry! no record found",
    });
  } catch (err) {
    console.error("Error loading stock verification for delete:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading stock verification records" });
  }
};

// POST /api/delete-stock-verification/delete
exports.deleteStockVerificationRecords = async (req, res) => {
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
        .query(`SELECT OBJECT_ID('dbo.StockVerification', 'U') AS objId`);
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
          DELETE FROM dbo.StockVerification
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
    console.error("Error deleting stock verification records:", err.message);
    return res.status(500).json({ success: false, message: "Server error deleting stock verification records" });
  }
};
