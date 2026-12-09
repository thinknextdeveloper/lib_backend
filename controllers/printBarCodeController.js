const { withRetry, sql } = require("../config/db");

const INT_RE = /^\d+$/;

// POST /api/print-barcode
// body: { collegeName, printCollegeName, between, fromAcc, toAcc, accessionList }
exports.getBarcodes = async (req, res) => {
  try {
    const collegeName = String(req.body?.collegeName || "").trim();
    const printCollegeName = String(req.body?.printCollegeName ?? "").trim();
    const between = Boolean(req.body?.between);
    const fromAcc = String(req.body?.fromAcc || "").trim();
    const toAcc = String(req.body?.toAcc || "").trim();
    const rawList = Array.isArray(req.body?.accessionList) ? req.body.accessionList : [];

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    const cleanedList = Array.from(
      new Set(rawList.map((v) => String(v ?? "").trim()).filter(Boolean))
    );

    if (cleanedList.length > 0) {
      const invalid = cleanedList.find((v) => !INT_RE.test(v));
      if (invalid) {
        return res
          .status(400)
          .json({ success: false, message: `Invalid Accession No: ${invalid}` });
      }
    } else if (between) {
      if (!fromAcc) {
        return res
          .status(400)
          .json({ success: false, message: "please enter AssessionNo from" });
      }
      if (!toAcc) {
        return res
          .status(400)
          .json({ success: false, message: "please enter AssessionNo to" });
      }
      if (!INT_RE.test(fromAcc) || !INT_RE.test(toAcc)) {
        return res
          .status(400)
          .json({ success: false, message: "Accession No must be numeric" });
      }
    }

    const rows = await withRetry(async (pool) => {
      const request = pool
        .request()
        .input("PrintCollegeName", sql.NVarChar, printCollegeName)
        .input("CollegeName", sql.VarChar, collegeName);

      let extraWhere = "";
      if (cleanedList.length > 0) {
        const params = cleanedList.map((acc, i) => {
          const name = `acc_${i}`;
          request.input(name, sql.BigInt, acc);
          return `@${name}`;
        });
        extraWhere = `AND AccessionNo IN (${params.join(",")})`;
      } else if (between) {
        request.input("FromAcc", sql.BigInt, fromAcc);
        request.input("ToAcc", sql.BigInt, toAcc);
        extraWhere = `AND AccessionNo BETWEEN @FromAcc AND @ToAcc`;
      }

      const result = await request.query(`
        SELECT
          @PrintCollegeName AS CollegeName,
          AccessionNo,
          '*' + CAST(AccessionNo AS varchar(20)) + '*' AS BarCode
        FROM dbo.StockRegister
        WHERE Title <> ''
          AND Author <> ''
          AND CollegeName = @CollegeName
          ${extraWhere}
        GROUP BY CollegeName, AccessionNo
        ORDER BY AccessionNo ASC
      `);

      return result.recordset || [];
    });

    return res.json({
      success: true,
      data: {
        collegeName,
        printCollegeName,
        totalRecords: rows.length,
        rows,
      },
      message: rows.length > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error loading barcode data:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading barcodes" });
  }
};
