const { withRetry } = require("../config/db");

const MAX_RETURNED_ROWS = 50000;

// GET /api/missing-accession?collegeName=...&mode=fromOne|fromMin
exports.getMissingAccessionNos = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const mode = String(req.query.mode || "fromOne").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select the College Name" });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .query(`
          SELECT DISTINCT CAST(AccessionNo AS BIGINT) AS AccessionNo
          FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
            AND AccessionNo IS NOT NULL
          ORDER BY AccessionNo ASC
        `)
    );

    const existing = (result.recordset || [])
      .map((r) => Number(r.AccessionNo))
      .filter((n) => Number.isFinite(n) && n >= 1);

    if (existing.length === 0) {
      return res.json({
        success: true,
        data: [],
        maxAccessionNo: 1,
        minAccessionNo: 0,
        totalStockBooks: 0,
        totalMissing: 1,
        truncated: false,
        message: "No records found in StockRegister for this college.",
      });
    }

    const minAccessionNo = existing[0];
    const maxAccessionNo = existing[existing.length - 1];
    const startNo = mode === "fromMin" ? minAccessionNo : 1;

    const missingRows = [];
    let totalMissing = 0;
    let cursor = startNo;

    for (let i = 0; i < existing.length; i++) {
      const acc = existing[i];
      if (acc < cursor) continue;

      if (acc > cursor) {
        const gapCount = acc - cursor;
        totalMissing += gapCount;

        const remainingCap = MAX_RETURNED_ROWS - missingRows.length;
        if (remainingCap > 0) {
          const take = Math.min(gapCount, remainingCap);
          for (let g = 0; g < take; g++) {
            missingRows.push({ AccessionNo: cursor + g });
          }
        }
      }
      cursor = acc + 1;
    }

    const truncated = totalMissing > MAX_RETURNED_ROWS;

    return res.json({
      success: true,
      data: missingRows,
      maxAccessionNo,
      minAccessionNo,
      totalStockBooks: existing.length,
      totalMissing,
      truncated,
      message: totalMissing === 0 ? "No missing accession numbers found." : "",
    });
  } catch (err) {
    console.error("Error finding missing accession numbers:", err.message);
    return res.status(500).json({ success: false, message: "Server error finding missing accession numbers" });
  }
};
