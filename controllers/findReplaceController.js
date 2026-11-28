const { withRetry, sql } = require("../config/db");

const ALLOWED_FIELDS = {
  Place: "Place",
  Publisher: "Publisher",
  Source: "Source",
  Title: "Title",
  Author: "Author",
  Category: "Category",
  ClassNo: "ClassNo",
  BookNo: "BookNo",
};

function resolveField(rawField) {
  const key = String(rawField || "").trim();
  return ALLOWED_FIELDS[key] || null;
}

// GET /api/find-replace/suggestions?collegeName=...&field=...&query=...
exports.getSuggestions = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const col = resolveField(req.query.field);
    const queryText = String(req.query.query || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.json({ success: true, data: [] });
    }
    if (!col) {
      return res.status(400).json({ success: false, message: "Invalid search field" });
    }

    // Mirrors VB.NET listtitle1():
    // Select distinct <Varsearch> from StockRegister where collegeName=@collegeName AND <Varsearch> like @Title
    const titlePattern = `%${queryText}%`;

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("collegeName", collegeName)
        .input("Title", titlePattern)
        .query(`
          SELECT DISTINCT [${col}] AS val
          FROM dbo.StockRegister
          WHERE collegeName = @collegeName
            AND [${col}] LIKE @Title
          ORDER BY [${col}] ASC
        `)
    );

    const suggestions = (result.recordset || [])
      .map((r) => (r.val != null ? String(r.val).trim() : ""))
      .filter(Boolean);

    return res.json({ success: true, data: suggestions });
  } catch (err) {
    console.error("Error fetching find-replace suggestions:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading suggestions" });
  }
};

// GET /api/find-replace/find?collegeName=...&field=...&findText=...
exports.findRecords = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const col = resolveField(req.query.field);
    const findText = String(req.query.findText ?? "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Please select CollegeName" });
    }
    if (!col) {
      return res.status(400).json({ success: false, message: "Invalid search field" });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("FindText", findText)
        .query(`
          SELECT
            AccessionNo,
            [${col}] AS FieldValue
          FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
            AND [${col}] = @FindText
          ORDER BY AccessionNo ASC
        `)
    );

    const rows = result.recordset || [];
    return res.json({
      success: true,
      data: rows,
      totalRecords: rows.length,
      message: rows.length > 0 ? "" : "Sorry! no record found",
    });
  } catch (err) {
    console.error("Error finding stock records:", err.message);
    return res.status(500).json({ success: false, message: "Server error finding records" });
  }
};

// POST /api/find-replace/replace-selected
exports.replaceSelected = async (req, res) => {
  try {
    const collegeName = String(req.body?.collegeName || "").trim();
    const col = resolveField(req.body?.field);
    const findText = String(req.body?.findText ?? "").trim();
    const replaceWith = String(req.body?.replaceWith ?? "");
    const rawAccessions = Array.isArray(req.body?.accessionNos) ? req.body.accessionNos : [];

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Please select CollegeName" });
    }
    if (!col) {
      return res.status(400).json({ success: false, message: "Invalid search field" });
    }
    if (rawAccessions.length === 0) {
      return res.status(400).json({ success: false, message: "Select at least one record" });
    }

    const accessionNos = rawAccessions
      .map((a) => String(a ?? "").trim())
      .filter((a) => /^\d+$/.test(a));

    if (accessionNos.length === 0) {
      return res.status(400).json({ success: false, message: "Invalid Accession No. selection" });
    }

    const updatedCount = await withRetry(async (pool) => {
      let totalUpdated = 0;
      const chunkSize = 500;
      for (let i = 0; i < accessionNos.length; i += chunkSize) {
        const chunk = accessionNos.slice(i, i + chunkSize);
        const request = pool
          .request()
          .input("CollegeName", collegeName)
          .input("FindText", findText)
          .input("ReplaceWith", replaceWith);

        const paramNames = chunk.map((acc, idx) => {
          const name = `acc_${idx}`;
          request.input(name, sql.BigInt, acc);
          return `@${name}`;
        });

        const resChunk = await request.query(`
          UPDATE dbo.StockRegister
          SET [${col}] = @ReplaceWith
          WHERE CollegeName = @CollegeName
            AND AccessionNo IN (${paramNames.join(",")})
            AND [${col}] = @FindText
        `);
        totalUpdated += resChunk.rowsAffected?.[0] || 0;
      }
      return totalUpdated;
    });

    return res.json({
      success: true,
      data: { updatedCount },
      message: "Successfully Updated",
    });
  } catch (err) {
    console.error("Error replacing selected records:", err.message);
    return res.status(500).json({ success: false, message: "Server error updating records" });
  }
};

// POST /api/find-replace/replace-all
exports.replaceAll = async (req, res) => {
  try {
    const collegeName = String(req.body?.collegeName || "").trim();
    const col = resolveField(req.body?.field);
    const findText = String(req.body?.findText ?? "").trim();
    const replaceWith = String(req.body?.replaceWith ?? "");

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Please select CollegeName" });
    }
    if (!col) {
      return res.status(400).json({ success: false, message: "Invalid search field" });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("FindText", findText)
        .input("ReplaceWith", replaceWith)
        .query(`
          UPDATE dbo.StockRegister
          SET [${col}] = @ReplaceWith
          WHERE CollegeName = @CollegeName
            AND [${col}] = @FindText
        `)
    );

    const updatedCount = result.rowsAffected?.[0] || 0;

    return res.json({
      success: true,
      data: { updatedCount },
      message: updatedCount > 0 ? "Successfully Updated" : "Sorry! no record found",
    });
  } catch (err) {
    console.error("Error replacing all records:", err.message);
    return res.status(500).json({ success: false, message: "Server error replacing all records" });
  }
};
