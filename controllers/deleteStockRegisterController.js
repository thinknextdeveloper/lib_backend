const { withRetry, sql } = require("../config/db");

// GET /api/delete-stock-register?collegeName=...&accessionNo=...
exports.listStockToDelete = async (req, res) => {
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

    const result = await withRetry((pool) => {
      const request = pool.request().input("CollegeName", collegeName);
      let query = `
        SELECT
          CollegeName,
          AccessionNo,
          Title,
          Author,
          Edition,
          Publisher
        FROM dbo.StockRegister
        WHERE CollegeName = @CollegeName
      `;

      if (accessionNo) {
        request.input("AccessionNo", sql.BigInt, accessionNo);
        query += ` AND AccessionNo = @AccessionNo`;
      }

      query += ` ORDER BY AccessionNo ASC`;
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
    console.error("Error loading stock register for delete:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading stock register" });
  }
};

// POST /api/delete-stock-register/delete
exports.deleteStockRecords = async (req, res) => {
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

    const result = await withRetry(async (pool) => {
      const chunkSize = 500;

      // 1. Check IssueRegister before deleting (mirrors CheckIssueRegister)
      for (let i = 0; i < accessionNos.length; i += chunkSize) {
        const chunk = accessionNos.slice(i, i + chunkSize);
        const checkReq = pool.request().input("CollegeName", collegeName);
        const params = chunk.map((acc, idx) => {
          const name = `acc_${idx}`;
          checkReq.input(name, sql.BigInt, acc);
          return `@${name}`;
        });

        const issuedRes = await checkReq.query(`
          SELECT TOP 1 AccessionNo
          FROM dbo.IssueRegister
          WHERE CollegeName = @CollegeName
            AND AccessionNo IN (${params.join(",")})
        `);

        if (issuedRes.recordset?.length > 0) {
          return {
            blockedAccessionNo: String(issuedRes.recordset[0].AccessionNo),
            deletedCount: 0,
          };
        }
      }

      // 2. Delete from StockRegister (mirrors DeleteStockRegister)
      let deletedCount = 0;
      for (let i = 0; i < accessionNos.length; i += chunkSize) {
        const chunk = accessionNos.slice(i, i + chunkSize);
        const delReq = pool.request().input("CollegeName", collegeName);
        const params = chunk.map((acc, idx) => {
          const name = `acc_${idx}`;
          delReq.input(name, sql.BigInt, acc);
          return `@${name}`;
        });

        const delRes = await delReq.query(`
          DELETE FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
            AND AccessionNo IN (${params.join(",")})
        `);
        deletedCount += delRes.rowsAffected?.[0] || 0;
      }

      return { blockedAccessionNo: null, deletedCount };
    });

    if (result.blockedAccessionNo) {
      return res.status(400).json({
        success: false,
        message: `Acessionno issued (${result.blockedAccessionNo})`,
      });
    }

    return res.json({
      success: true,
      data: { deletedCount: result.deletedCount },
      message: "Delete Successfully",
    });
  } catch (err) {
    console.error("Error deleting stock register records:", err.message);
    return res.status(500).json({ success: false, message: "Server error deleting stock records" });
  }
};
