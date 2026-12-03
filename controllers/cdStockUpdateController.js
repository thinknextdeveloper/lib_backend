const { withRetry, sql } = require("../config/db");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const INT_RE = /^-?\d+$/;

function isValidIsoDate(val) {
  if (!DATE_RE.test(val)) return false;
  const [y, m, d] = val.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function nullableStr(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

// GET /api/cd-stock-update?collegeName=...&page=1&pageSize=100
exports.listCdStock = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
    const pageSize = Math.min(500, Math.max(1, parseInt(String(req.query.pageSize || "100"), 10) || 100));
    const offset = (page - 1) * pageSize;

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }

    const result = await withRetry(async (pool) => {
      const countRes = await pool
        .request()
        .input("CollegeName", collegeName)
        .query(`SELECT COUNT(*) AS total FROM dbo.StockCD WHERE CollegeName = @CollegeName`);
      const totalRecords = Number(countRes.recordset?.[0]?.total || 0);

      if (totalRecords === 0) {
        return { totalRecords: 0, rows: [] };
      }

      const dataRes = await pool
        .request()
        .input("CollegeName", collegeName)
        .input("Offset", sql.Int, offset)
        .input("PageSize", sql.Int, pageSize)
        .query(`
          SELECT
            CollegeName,
            CONVERT(varchar(10), [Date], 23) AS [Date],
            CONVERT(varchar(20), [Date], 103) AS DateDisplay,
            CDID,
            CDType,
            Title,
            Author,
            Publisher,
            [Month],
            [Year],
            Remarks,
            UserID
          FROM dbo.StockCD
          WHERE CollegeName = @CollegeName
          ORDER BY CDID ASC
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
      message: result.totalRecords > 0 ? "" : "_No Record Found_",
    });
  } catch (err) {
    console.error("Error listing StockCD for update:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading CD stock records" });
  }
};

// GET /api/cd-stock-update/export?collegeName=...
exports.exportCdStock = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }

    const rows = await withRetry(async (pool) => {
      const q = await pool
        .request()
        .input("CollegeName", collegeName)
        .query(`
          SELECT
            CollegeName,
            CONVERT(varchar(20), [Date], 103) AS DateDisplay,
            CDID,
            CDType,
            Title,
            Author,
            Publisher,
            [Month],
            [Year],
            Remarks,
            UserID
          FROM dbo.StockCD
          WHERE CollegeName = @CollegeName
          ORDER BY CDID ASC
        `);
      return q.recordset || [];
    });

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: "No Record to Print" });
    }

    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error("Error exporting StockCD:", err.message);
    return res.status(500).json({ success: false, message: "Server error exporting CD stock records" });
  }
};

// PUT /api/cd-stock-update
exports.updateCdStockRow = async (req, res) => {
  try {
    const b = req.body || {};
    const collegeName = String(b.collegeName || "").trim();
    const cdIdRaw = String(b.cdId ?? "").trim();
    const dateStr = nullableStr(b.date);
    const cdType = nullableStr(b.cdType);
    const title = String(b.title ?? "").trim();
    const author = String(b.author ?? "").trim();
    const publisher = nullableStr(b.publisher);
    const month = nullableStr(b.month);
    const year = nullableStr(b.year);
    const remarks = nullableStr(b.remarks);
    const userId = nullableStr(b.userId);

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (!INT_RE.test(cdIdRaw)) {
      return res.status(400).json({ success: false, message: "Invalid CD ID" });
    }
    if (!title) {
      return res.status(400).json({ success: false, message: "Enter Title" });
    }
    if (!author) {
      return res.status(400).json({ success: false, message: "Enter Author" });
    }
    if (dateStr && !isValidIsoDate(dateStr)) {
      return res.status(400).json({ success: false, message: "Invalid Date format (expected YYYY-MM-DD)" });
    }

    const updated = await withRetry(async (pool) => {
      const request = pool
        .request()
        .input("CollegeName", collegeName)
        .input("CDID", sql.Int, parseInt(cdIdRaw, 10))
        .input("CDType", cdType)
        .input("Title", title)
        .input("Author", author)
        .input("Publisher", publisher)
        .input("Month", month)
        .input("Year", year)
        .input("Remarks", remarks)
        .input("UserID", userId);

      if (dateStr) {
        request.input("Date", sql.Date, dateStr);
      } else {
        request.input("Date", sql.Date, null);
      }

      const result = await request.query(`
        UPDATE dbo.StockCD
        SET
          [Date] = @Date,
          CDType = @CDType,
          Title = @Title,
          Author = @Author,
          Publisher = @Publisher,
          [Month] = @Month,
          [Year] = @Year,
          Remarks = @Remarks,
          UserID = @UserID
        WHERE CollegeName = @CollegeName
          AND CDID = @CDID
      `);

      return result.rowsAffected?.[0] || 0;
    });

    if (updated === 0) {
      return res.status(404).json({ success: false, message: "Matching CD record not found" });
    }

    return res.json({
      success: true,
      data: { updatedRows: updated },
      message: `CD ID ${cdIdRaw} updated successfully`,
    });
  } catch (err) {
    console.error("Error updating StockCD row:", err.message);
    return res.status(500).json({ success: false, message: "Server error updating CD stock record" });
  }
};
