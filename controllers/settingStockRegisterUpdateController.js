const { withRetry, sql } = require("../config/db");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BIGINT_RE = /^\d+$/;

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

function parseNullableFloat(val, label) {
  if (val === null || val === undefined || String(val).trim() === "") {
    return { value: null };
  }
  const n = Number(val);
  if (!Number.isFinite(n)) {
    return { error: `${label} must be numeric` };
  }
  return { value: n };
}

function csvEscape(val) {
  if (val === null || val === undefined) return '""';
  return `"${String(val).replace(/"/g, '""')}"`;
}

// GET /api/setting-stock-register-update?collegeName=...&accessionNo=...&page=1&pageSize=50
exports.listStockRegister = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const accessionNo = String(req.query.accessionNo || "").trim();
    const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
    const pageSize = Math.min(200, Math.max(1, parseInt(String(req.query.pageSize || "50"), 10) || 50));
    const offset = (page - 1) * pageSize;

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }

    if (accessionNo && !BIGINT_RE.test(accessionNo)) {
      return res.json({
        success: true,
        data: [],
        totalRecords: 0,
        page,
        pageSize,
        message: "No Record Found",
      });
    }

    const result = await withRetry(async (pool) => {
      const whereClause = accessionNo
        ? `WHERE CollegeName = @CollegeName AND AccessionNo = @AccessionNo`
        : `WHERE CollegeName = @CollegeName`;

      const countReq = pool.request().input("CollegeName", collegeName);
      if (accessionNo) countReq.input("AccessionNo", sql.BigInt, accessionNo);

      const countRes = await countReq.query(`
        SELECT COUNT(*) AS total
        FROM dbo.StockRegister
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
          CONVERT(varchar(10), DateEntry, 23) AS DateEntry,
          AccessionNo, Title, Author, Edition, Publisher, [Year], Pages, Volume, [Source],
          Price, NetPrice, Discount, [Type], Category, BillNo, ClassNo, BillDate, BookNo,
          Remarks, Location, FirstName, SirName, FirstAuthorForeName, FirstAuthorSirName,
          SecondAuthorForeName, SecondAuthorSirName, ThirdAuthorForeName, ThirdAuthorSirName,
          MoreThanThreeAuthors, SubTitle, ISBN, Place, Series, BookSize, Subject1, Subject2,
          BindingBook
        FROM dbo.StockRegister
        ${whereClause}
        ORDER BY AccessionNo ASC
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
      message: result.totalRecords > 0 ? "" : "No Record Found",
    });
  } catch (err) {
    console.error("Error listing StockRegister for update:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading Stock Register" });
  }
};

// GET /api/setting-stock-register-update/export?collegeName=...&accessionNo=...
exports.exportStockRegister = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const accessionNo = String(req.query.accessionNo || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (accessionNo && !BIGINT_RE.test(accessionNo)) {
      return res.status(404).json({ success: false, message: "No Record to Print" });
    }

    const rows = await withRetry(async (pool) => {
      const request = pool.request().input("CollegeName", collegeName);
      let where = `WHERE CollegeName = @CollegeName`;
      if (accessionNo) {
        request.input("AccessionNo", sql.BigInt, accessionNo);
        where += ` AND AccessionNo = @AccessionNo`;
      }

      const q = await request.query(`
        SELECT
          CONVERT(varchar(20), DateEntry, 103) AS DateEntry,
          AccessionNo, Title, Author, Edition, Publisher, [Year], Pages, Volume, [Source],
          Price, NetPrice, Discount, [Type], Category, BillNo, ClassNo, BillDate, BookNo,
          Remarks, Location, FirstName, SirName, FirstAuthorForeName, FirstAuthorSirName,
          SecondAuthorForeName, SecondAuthorSirName, ThirdAuthorForeName, ThirdAuthorSirName,
          MoreThanThreeAuthors, SubTitle, ISBN, Place, Series, BookSize, Subject1, Subject2,
          BindingBook
        FROM dbo.StockRegister
        ${where}
        ORDER BY AccessionNo ASC
      `);
      return q.recordset || [];
    });

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: "No Record to Print" });
    }

    const headers = [
      "Date Entry", "Accession No.", "Title", "Author", "Edition", "Publisher",
      "Year", "Pages", "Volume", "Source", "Price", "Net Price", "Discount",
      "Type", "Category", "Bill No.", "Class No.", "Bill Date", "Book No.",
      "Remarks", "Location", "First Name", "Sir Name", "First Author ForeName",
      "First Author SirName", "Second Author ForeName", "Second Author SirName",
      "Third Author ForeName", "Third Author SirName", "More Than Three Authors",
      "Sub Title", "ISBN", "Place", "Series", "Book Size", "Subject 1",
      "Subject 2", "Binding Book",
    ];
    const keys = [
      "DateEntry", "AccessionNo", "Title", "Author", "Edition", "Publisher",
      "Year", "Pages", "Volume", "Source", "Price", "NetPrice", "Discount",
      "Type", "Category", "BillNo", "ClassNo", "BillDate", "BookNo",
      "Remarks", "Location", "FirstName", "SirName", "FirstAuthorForeName",
      "FirstAuthorSirName", "SecondAuthorForeName", "SecondAuthorSirName",
      "ThirdAuthorForeName", "ThirdAuthorSirName", "MoreThanThreeAuthors",
      "SubTitle", "ISBN", "Place", "Series", "BookSize", "Subject1",
      "Subject2", "BindingBook",
    ];

    const lines = [headers.join(",")];
    for (const r of rows) {
      lines.push(keys.map((k) => csvEscape(r[k])).join(","));
    }

    return res.json({
      success: true,
      totalRecords: rows.length,
      csv: "\uFEFF" + lines.join("\n"),
    });
  } catch (err) {
    console.error("Error exporting StockRegister:", err.message);
    return res.status(500).json({ success: false, message: "Server error exporting Stock Register" });
  }
};

// PUT /api/setting-stock-register-update
exports.updateStockRegisterRow = async (req, res) => {
  try {
    const b = req.body || {};
    const collegeName = String(b.collegeName || "").trim();
    const accessionNo = String(b.accessionNo ?? "").trim();
    const title = String(b.title ?? "").trim();
    const author = String(b.author ?? "").trim();
    const dateEntry = nullableStr(b.dateEntry);

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (!BIGINT_RE.test(accessionNo)) {
      return res.status(400).json({ success: false, message: "Invalid Accession No." });
    }
    if (!title) {
      return res.status(400).json({ success: false, message: "Enter Title" });
    }
    if (!author) {
      return res.status(400).json({ success: false, message: "Enter Author" });
    }
    if (dateEntry && !isValidIsoDate(dateEntry)) {
      return res.status(400).json({ success: false, message: "Invalid Date Entry format (YYYY-MM-DD)" });
    }

    const netPriceRes = parseNullableFloat(b.netPrice, "Net Price");
    if (netPriceRes.error) {
      return res.status(400).json({ success: false, message: netPriceRes.error });
    }
    const discountRes = parseNullableFloat(b.discount, "Discount");
    if (discountRes.error) {
      return res.status(400).json({ success: false, message: discountRes.error });
    }

    const updated = await withRetry(async (pool) => {
      const request = pool
        .request()
        .input("CollegeName", collegeName)
        .input("AccessionNo", sql.BigInt, accessionNo)
        .input("DateEntry", sql.Date, dateEntry || null)
        .input("Title", title)
        .input("Author", author)
        .input("Edition", nullableStr(b.edition))
        .input("Publisher", nullableStr(b.publisher))
        .input("Year", nullableStr(b.year))
        .input("Pages", nullableStr(b.pages))
        .input("Volume", nullableStr(b.volume))
        .input("Source", nullableStr(b.source))
        .input("Price", nullableStr(b.price))
        .input("NetPrice", sql.Float, netPriceRes.value)
        .input("Discount", sql.Float, discountRes.value)
        .input("Type", nullableStr(b.type))
        .input("Category", nullableStr(b.category))
        .input("BillNo", nullableStr(b.billNo))
        .input("ClassNo", nullableStr(b.classNo))
        .input("BillDate", nullableStr(b.billDate))
        .input("BookNo", nullableStr(b.bookNo))
        .input("Remarks", nullableStr(b.remarks))
        .input("Location", nullableStr(b.location))
        .input("FirstName", nullableStr(b.firstName))
        .input("SirName", nullableStr(b.sirName))
        .input("FirstAuthorForeName", nullableStr(b.firstAuthorForeName))
        .input("FirstAuthorSirName", nullableStr(b.firstAuthorSirName))
        .input("SecondAuthorForeName", nullableStr(b.secondAuthorForeName))
        .input("SecondAuthorSirName", nullableStr(b.secondAuthorSirName))
        .input("ThirdAuthorForeName", nullableStr(b.thirdAuthorForeName))
        .input("ThirdAuthorSirName", nullableStr(b.thirdAuthorSirName))
        .input("MoreThanThreeAuthors", nullableStr(b.moreThanThreeAuthors))
        .input("SubTitle", nullableStr(b.subTitle))
        .input("ISBN", nullableStr(b.isbn))
        .input("Place", nullableStr(b.place))
        .input("Series", nullableStr(b.series))
        .input("BookSize", nullableStr(b.bookSize))
        .input("Subject1", nullableStr(b.subject1))
        .input("Subject2", nullableStr(b.subject2))
        .input("BindingBook", nullableStr(b.bindingBook));

      const result = await request.query(`
        UPDATE dbo.StockRegister
        SET
          DateEntry = @DateEntry,
          Title = @Title,
          Author = @Author,
          Edition = @Edition,
          Publisher = @Publisher,
          [Year] = @Year,
          Pages = @Pages,
          Volume = @Volume,
          [Source] = @Source,
          Price = @Price,
          NetPrice = @NetPrice,
          Discount = @Discount,
          [Type] = @Type,
          Category = @Category,
          BillNo = @BillNo,
          ClassNo = @ClassNo,
          BillDate = @BillDate,
          BookNo = @BookNo,
          Remarks = @Remarks,
          Location = @Location,
          FirstName = @FirstName,
          SirName = @SirName,
          FirstAuthorForeName = @FirstAuthorForeName,
          FirstAuthorSirName = @FirstAuthorSirName,
          SecondAuthorForeName = @SecondAuthorForeName,
          SecondAuthorSirName = @SecondAuthorSirName,
          ThirdAuthorForeName = @ThirdAuthorForeName,
          ThirdAuthorSirName = @ThirdAuthorSirName,
          MoreThanThreeAuthors = @MoreThanThreeAuthors,
          SubTitle = @SubTitle,
          ISBN = @ISBN,
          Place = @Place,
          Series = @Series,
          BookSize = @BookSize,
          Subject1 = @Subject1,
          Subject2 = @Subject2,
          BindingBook = @BindingBook
        WHERE CollegeName = @CollegeName
          AND AccessionNo = @AccessionNo
      `);

      return result.rowsAffected?.[0] || 0;
    });

    if (updated === 0) {
      return res.status(404).json({ success: false, message: "Matching Stock Register record not found" });
    }

    return res.json({
      success: true,
      data: { updatedRows: updated },
      message: `Accession No. ${accessionNo} updated successfully`,
    });
  } catch (err) {
    console.error("Error updating StockRegister row:", err.message);
    return res.status(500).json({ success: false, message: "Server error updating Stock Register record" });
  }
};

// DELETE /api/setting-stock-register-update
exports.deleteStockRegisterRow = async (req, res) => {
  try {
    const collegeName = String(req.body?.collegeName || "").trim();
    const accessionNo = String(req.body?.accessionNo ?? "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (!BIGINT_RE.test(accessionNo)) {
      return res.status(400).json({ success: false, message: "Invalid Accession No." });
    }

    const result = await withRetry(async (pool) => {
      const issuedRes = await pool
        .request()
        .input("CollegeName", collegeName)
        .input("AccessionNo", sql.BigInt, accessionNo)
        .query(`
          SELECT TOP 1 AccessionNo
          FROM dbo.IssueRegister
          WHERE CollegeName = @CollegeName
            AND AccessionNo = @AccessionNo
        `);

      if (issuedRes.recordset?.length > 0) {
        return { issued: true, deletedRows: 0 };
      }

      const delRes = await pool
        .request()
        .input("CollegeName", collegeName)
        .input("AccessionNo", sql.BigInt, accessionNo)
        .query(`
          DELETE FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
            AND AccessionNo = @AccessionNo
        `);

      return { issued: false, deletedRows: delRes.rowsAffected?.[0] || 0 };
    });

    if (result.issued) {
      return res.status(400).json({
        success: false,
        message: "The record cannot be deleted because it is associated with another record",
      });
    }

    if (result.deletedRows === 0) {
      return res.status(404).json({ success: false, message: "Matching Stock Register record not found" });
    }

    return res.json({
      success: true,
      data: { deletedRows: result.deletedRows },
      message: `Accession No. ${accessionNo} deleted successfully`,
    });
  } catch (err) {
    console.error("Error deleting StockRegister row:", err.message);
    return res.status(500).json({ success: false, message: "Server error deleting Stock Register record" });
  }
};
