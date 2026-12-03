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

// GET /api/setting-stock-entry-update?collegeName=...&accessionNo=...
exports.searchStockEntry = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const accessionNo = String(req.query.accessionNo || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (!accessionNo) {
      return res.status(400).json({ success: false, message: "Enter Accession No." });
    }
    if (!BIGINT_RE.test(accessionNo)) {
      return res.json({
        success: true,
        data: [],
        message: "_No Record Found_",
      });
    }

    const rows = await withRetry(async (pool) => {
      const q = await pool
        .request()
        .input("CollegeName", collegeName)
        .input("AccessionNo", sql.BigInt, accessionNo)
        .query(`
          SELECT
            CollegeName,
            CONVERT(varchar(10), DateEntry, 23) AS DateEntry,
            CONVERT(varchar(20), DateEntry, 103) AS DateEntryDisplay,
            AccessionNo, Author, Title, Edition, Publisher, [Year], Pages, Volume, [Source],
            Price, Discount, NetPrice, [Type], Category, BillNo, BillDate, ClassNo, BookNo,
            Remarks, Location, FirstName, SirName, FirstAuthorForeName, FirstAuthorSirName,
            SecondAuthorForeName, SecondAuthorSirName, ThirdAuthorForeName, ThirdAuthorSirName,
            MoreThanThreeAuthors, SubTitle, ISBN, Place, Series, BookSize, Subject1, Subject2,
            BindingBook
          FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
            AND AccessionNo = @AccessionNo
        `);
      return q.recordset || [];
    });

    return res.json({
      success: true,
      data: rows,
      message: rows.length > 0 ? "" : "_No Record Found_",
    });
  } catch (err) {
    console.error("Error searching StockRegister entry:", err.message);
    return res.status(500).json({ success: false, message: "Server error searching stock entry" });
  }
};

// PUT /api/setting-stock-entry-update
exports.updateStockEntry = async (req, res) => {
  try {
    const b = req.body || {};
    const collegeName = String(b.collegeName || "").trim();
    const accessionNo = String(b.accessionNo ?? "").trim();
    const author = String(b.author ?? "").trim();
    const title = String(b.title ?? "").trim();
    const dateEntry = nullableStr(b.dateEntry);

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (!BIGINT_RE.test(accessionNo)) {
      return res.status(400).json({ success: false, message: "Invalid Accession No." });
    }
    if (!author) {
      return res.status(400).json({ success: false, message: "Enter Author" });
    }
    if (!title) {
      return res.status(400).json({ success: false, message: "Enter Title" });
    }
    if (dateEntry && !isValidIsoDate(dateEntry)) {
      return res.status(400).json({ success: false, message: "Invalid DateEntry format (YYYY-MM-DD)" });
    }

    const discountRes = parseNullableFloat(b.discount, "Discount");
    if (discountRes.error) {
      return res.status(400).json({ success: false, message: discountRes.error });
    }
    const netPriceRes = parseNullableFloat(b.netPrice, "Net Price");
    if (netPriceRes.error) {
      return res.status(400).json({ success: false, message: netPriceRes.error });
    }

    const updated = await withRetry(async (pool) => {
      const request = pool
        .request()
        .input("CollegeName", collegeName)
        .input("AccessionNo", sql.BigInt, accessionNo)
        .input("DateEntry", sql.Date, dateEntry || null)
        .input("Author", author)
        .input("Title", title)
        .input("Edition", nullableStr(b.edition))
        .input("Publisher", nullableStr(b.publisher))
        .input("Year", nullableStr(b.year))
        .input("Pages", nullableStr(b.pages))
        .input("Volume", nullableStr(b.volume))
        .input("Source", nullableStr(b.source))
        .input("Price", nullableStr(b.price))
        .input("Discount", sql.Float, discountRes.value)
        .input("NetPrice", sql.Float, netPriceRes.value)
        .input("Type", nullableStr(b.type))
        .input("Category", nullableStr(b.category))
        .input("BillNo", nullableStr(b.billNo))
        .input("BillDate", nullableStr(b.billDate))
        .input("ClassNo", nullableStr(b.classNo))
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
          BindingBook = @BindingBook,
          DateEntry = @DateEntry,
          Author = @Author,
          Title = @Title,
          Edition = @Edition,
          Publisher = @Publisher,
          [Year] = @Year,
          Pages = @Pages,
          Volume = @Volume,
          [Source] = @Source,
          Price = @Price,
          Discount = @Discount,
          NetPrice = @NetPrice,
          [Type] = @Type,
          Category = @Category,
          BillNo = @BillNo,
          BillDate = @BillDate,
          ClassNo = @ClassNo,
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
          Subject2 = @Subject2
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
    console.error("Error updating StockRegister entry:", err.message);
    return res.status(500).json({ success: false, message: "Server error updating stock entry" });
  }
};

// DELETE /api/setting-stock-entry-update
exports.deleteStockEntry = async (req, res) => {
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
    console.error("Error deleting StockRegister entry:", err.message);
    return res.status(500).json({ success: false, message: "Server error deleting stock entry" });
  }
};
