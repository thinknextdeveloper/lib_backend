const { withRetry, sql } = require("../config/db");

const QUOTE_VALIDATIONS = [
  ["title", "' is not allowed in Title"],
  ["forename1", "' is not allowed in Author Forename"],
  ["forename2", "' is not allowed in Author Forename"],
  ["forename3", "' is not allowed in Author Forename"],
  ["sirname1", "' is not allowed in Author Surname"],
  ["sirname2", "' is not allowed in Author Surname"],
  ["sirname3", "' is not allowed in Author Surname"],
  ["edition", "Invalid Edition"],
  ["location", "Invalid Location"],
  ["subtitle", "Invalid Subtitle"],
  ["subject1", "Invalid Subject1"],
  ["subject2", "Invalid Subject2"],
  ["remarks", "Invalid Remarks"],
  ["series", "Invalid Series"],
];

function nullableStr(v) {
  if (v === null || v === undefined) return null;
  const s = String(v);
  return s !== "" ? s : null;
}

// GET /api/setting-accession-update/lookups?collegeName=...
exports.getLookups = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    if (!collegeName || collegeName === "Select") {
      return res.json({
        success: true,
        data: { publishers: [], categories: [], sources: [], types: ["General", "Reference"] },
      });
    }

    const data = await withRetry(async (pool) => {
      const [pubRes, catRes, srcRes] = await Promise.all([
        pool
          .request()
          .input("CollegeName", collegeName)
          .query(
            `SELECT DISTINCT Publisher FROM dbo.Publishers WHERE CollegeName = @CollegeName AND Publisher IS NOT NULL ORDER BY Publisher ASC`
          ),
        pool
          .request()
          .input("CollegeName", collegeName)
          .query(
            `SELECT DISTINCT Category FROM dbo.Categories WHERE CollegeName = @CollegeName AND Category IS NOT NULL ORDER BY Category ASC`
          ),
        pool
          .request()
          .input("CollegeName", collegeName)
          .query(
            `SELECT DISTINCT Source FROM dbo.SourceBooks WHERE CollegeName = @CollegeName AND Source IS NOT NULL ORDER BY Source ASC`
          ),
      ]);

      return {
        publishers: (pubRes.recordset || []).map((r) => String(r.Publisher).trim()).filter(Boolean),
        categories: (catRes.recordset || []).map((r) => String(r.Category).trim()).filter(Boolean),
        sources: (srcRes.recordset || []).map((r) => String(r.Source).trim()).filter(Boolean),
        types: ["General", "Reference"],
      };
    });

    return res.json({ success: true, data });
  } catch (err) {
    console.error("Error loading lookups for setting accession update:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading lookups" });
  }
};

// GET /api/setting-accession-update?collegeName=...&accessionNo=...
exports.searchAccession = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const accessionNo = String(req.query.accessionNo || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (!accessionNo) {
      return res.status(400).json({ success: false, message: "Enter Accession No." });
    }
    if (!/^\d+$/.test(accessionNo)) {
      return res.json({
        success: true,
        data: { book: null, issue: null, isIssued: false },
        message: "_No Record Found_",
      });
    }

    const result = await withRetry(async (pool) => {
      const bookRes = await pool
        .request()
        .input("CollegeName", collegeName)
        .input("AccessionNo", sql.BigInt, accessionNo)
        .query(`
          SELECT TOP 1
            CollegeName, AccessionNo, BindingBook, Title,
            FirstAuthorForeName, FirstAuthorSirName,
            SecondAuthorForeName, SecondAuthorSirName,
            ThirdAuthorForeName, ThirdAuthorSirName,
            MoreThanThreeAuthors, Author,
            Edition, Price, Discount, NetPrice, [Year], Pages,
            BillNo, BillDate, Location, ClassNo, BookNo,
            SubTitle, ISBN, Place, BookSize, Series,
            Subject1, Subject2, Remarks,
            Publisher, [Type], Category, [Source]
          FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
            AND AccessionNo = @AccessionNo
        `);

      const book = bookRes.recordset?.[0] || null;

      const issueRes = await pool
        .request()
        .input("CollegeName", collegeName)
        .input("AccessionNo", sql.BigInt, accessionNo)
        .query(`
          SELECT TOP 1
            CONVERT(varchar(20), IssueRegister.IssueDate, 103) AS IssueDate,
            IssueRegister.AccessionNo,
            IssueRegister.IDNo,
            IssueRegister.WhomIssued,
            IssueRegister.Discipline,
            CONVERT(varchar(20), IssueRegister.LastReturnDate, 103) AS LastReturnDate,
            IssueRegister.Condition,
            IssueRegister.Remarks
          FROM dbo.IssueRegister
          INNER JOIN dbo.StockRegister
            ON StockRegister.CollegeName = IssueRegister.CollegeName
           AND IssueRegister.AccessionNo = StockRegister.AccessionNo
          WHERE IssueRegister.AccessionNo = @AccessionNo
            AND StockRegister.CollegeName = @CollegeName
        `);

      const issueRow = issueRes.recordset?.[0] || null;
      let issue = null;

      if (issueRow) {
        let snapBase64 = null;
        const idStr = issueRow.IDNo != null ? String(issueRow.IDNo).trim() : "";

        if (/^\d+$/.test(idStr)) {
          const snapRes = await pool
            .request()
            .input("IDNo", sql.BigInt, idStr)
            .input("CollegeName", collegeName)
            .query(
              `SELECT TOP 1 Snap FROM dbo.Admissions WHERE IDNo = @IDNo AND CollegeName = @CollegeName`
            );

          const snapBuf = snapRes.recordset?.[0]?.Snap;
          if (snapBuf && Buffer.isBuffer(snapBuf) && snapBuf.length > 0) {
            snapBase64 = `data:image/jpeg;base64,${snapBuf.toString("base64")}`;
          }
        }

        issue = {
          IssueDate: issueRow.IssueDate || "",
          WhomIssued: issueRow.WhomIssued || "",
          IDNo: idStr,
          Discipline: issueRow.Discipline || "",
          LastReturnDate: issueRow.LastReturnDate || "",
          Remarks: issueRow.Remarks || "",
          Snap: snapBase64,
        };
      }

      return { book, issue, isIssued: Boolean(issue) };
    });

    return res.json({
      success: true,
      data: result,
      message: result.book ? "" : "_No Record Found_",
    });
  } catch (err) {
    console.error("Error searching accession update:", err.message);
    return res.status(500).json({ success: false, message: "Server error searching accession number" });
  }
};

// PUT /api/setting-accession-update/book
exports.updateBook = async (req, res) => {
  try {
    const b = req.body || {};
    const collegeName = String(b.collegeName || "").trim();
    const accessionNo = String(b.accessionNo || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (!accessionNo || !/^\d+$/.test(accessionNo)) {
      return res.status(400).json({ success: false, message: "Enter Accession No." });
    }

    for (const [field, errMsg] of QUOTE_VALIDATIONS) {
      if (String(b[field] || "").includes("'")) {
        return res.status(400).json({ success: false, message: errMsg });
      }
    }

    const moreThanThree = b.moreThanThreeAuthors ? "True" : "False";
    const authorVal = String(b.author || "") === "" ? "None" : String(b.author);
    const publisherVal = b.publisher && b.publisher !== "Select" ? String(b.publisher) : null;
    const typeVal = b.type && b.type !== "Select" ? String(b.type) : null;
    const categoryVal = b.category && b.category !== "Select" ? String(b.category) : "None";
    const sourceVal = b.source && b.source !== "Select" ? String(b.source) : null;

    const priceStr = nullableStr(b.price);
    const discountNum =
      b.discount !== "" && b.discount !== null && b.discount !== undefined && !isNaN(Number(b.discount))
        ? Number(b.discount)
        : null;
    const netPriceNum =
      priceStr !== null &&
      b.netPrice !== "" &&
      b.netPrice !== null &&
      b.netPrice !== undefined &&
      !isNaN(Number(b.netPrice))
        ? Number(b.netPrice)
        : null;

    const updated = await withRetry(async (pool) => {
      const result = await pool
        .request()
        .input("BindingBook", String(b.bindingBook ?? ""))
        .input("CollegeName", collegeName)
        .input("AccessionNo", sql.BigInt, accessionNo)
        .input("Title", String(b.title ?? ""))
        .input("FirstAuthorForeName", nullableStr(b.forename1))
        .input("FirstAuthorSirName", nullableStr(b.sirname1))
        .input("SecondAuthorForeName", nullableStr(b.forename2))
        .input("SecondAuthorSirName", nullableStr(b.sirname2))
        .input("ThirdAuthorForeName", nullableStr(b.forename3))
        .input("ThirdAuthorSirName", nullableStr(b.sirname3))
        .input("MoreThanThreeAuthors", moreThanThree)
        .input("Author", authorVal)
        .input("Publisher", publisherVal)
        .input("Edition", nullableStr(b.edition))
        .input("Price", priceStr)
        .input("Discount", sql.Float, discountNum)
        .input("NetPrice", sql.Float, netPriceNum)
        .input("Type", typeVal)
        .input("Category", categoryVal)
        .input("Source", sourceVal)
        .input("Year", nullableStr(b.year))
        .input("Pages", nullableStr(b.pages))
        .input("BillNo", nullableStr(b.billNo))
        .input("BillDate", nullableStr(b.billDate))
        .input("Location", nullableStr(b.location))
        .input("ClassNo", nullableStr(b.classNo))
        .input("BookNo", nullableStr(b.bookNo))
        .input("SubTitle", nullableStr(b.subtitle))
        .input("ISBN", nullableStr(b.isbn))
        .input("Place", nullableStr(b.place))
        .input("BookSize", nullableStr(b.bookSize))
        .input("Series", nullableStr(b.series))
        .input("Subject1", nullableStr(b.subject1))
        .input("Subject2", nullableStr(b.subject2))
        .input("Remarks", nullableStr(b.remarks))
        .query(`
          UPDATE dbo.StockRegister
          SET
            BindingBook = @BindingBook,
            Title = @Title,
            Author = @Author,
            FirstAuthorForeName = @FirstAuthorForeName,
            FirstAuthorSirName = @FirstAuthorSirName,
            SecondAuthorForeName = @SecondAuthorForeName,
            SecondAuthorSirName = @SecondAuthorSirName,
            ThirdAuthorForeName = @ThirdAuthorForeName,
            ThirdAuthorSirName = @ThirdAuthorSirName,
            MoreThanThreeAuthors = @MoreThanThreeAuthors,
            Publisher = @Publisher,
            Edition = @Edition,
            Price = @Price,
            Discount = @Discount,
            NetPrice = @NetPrice,
            [Type] = @Type,
            Category = @Category,
            Source = @Source,
            [Year] = @Year,
            Pages = @Pages,
            BillNo = @BillNo,
            BillDate = @BillDate,
            Location = @Location,
            ClassNo = @ClassNo,
            BookNo = @BookNo,
            SubTitle = @SubTitle,
            ISBN = @ISBN,
            Place = @Place,
            BookSize = @BookSize,
            Series = @Series,
            Subject1 = @Subject1,
            Subject2 = @Subject2,
            Remarks = @Remarks
          WHERE CollegeName = @CollegeName
            AND AccessionNo = @AccessionNo
        `);
      return result.rowsAffected?.[0] || 0;
    });

    if (updated === 0) {
      return res.status(404).json({ success: false, message: "No matching StockRegister record found" });
    }

    return res.json({ success: true, message: "Updated Successfully" });
  } catch (err) {
    console.error("Error updating accession book:", err.message);
    return res.status(500).json({ success: false, message: "Server error updating stock book" });
  }
};

// PUT /api/setting-accession-update/issue-remarks
exports.updateIssueRemarks = async (req, res) => {
  try {
    const collegeName = String(req.body?.collegeName || "").trim();
    const accessionNo = String(req.body?.accessionNo || "").trim();
    const idNo = String(req.body?.idNo || "").trim();
    const remarks = String(req.body?.remarks ?? "");

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (!accessionNo || !/^\d+$/.test(accessionNo)) {
      return res.status(400).json({ success: false, message: "Enter Accession No" });
    }
    if (!idNo || !/^\d+$/.test(idNo)) {
      return res.status(400).json({ success: false, message: "Zero ID No. Length is not allowed." });
    }

    const updated = await withRetry(async (pool) => {
      const result = await pool
        .request()
        .input("Remarks", remarks)
        .input("CollegeName", collegeName)
        .input("AccessionNo", sql.BigInt, accessionNo)
        .input("IDNo", sql.BigInt, idNo)
        .query(`
          UPDATE dbo.IssueRegister
          SET Remarks = @Remarks
          WHERE CollegeName = @CollegeName
            AND AccessionNo = @AccessionNo
            AND IDNo = @IDNo
        `);
      return result.rowsAffected?.[0] || 0;
    });

    if (updated === 0) {
      return res.status(404).json({ success: false, message: "Issue record not found" });
    }

    return res.json({ success: true, message: "Issue Detail Update Successfully" });
  } catch (err) {
    console.error("Error updating accession issue remarks:", err.message);
    return res.status(500).json({ success: false, message: "Server error updating issue detail" });
  }
};
