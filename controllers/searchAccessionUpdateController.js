const { withRetry, sql } = require("../config/db");

// GET /api/search-accession/lookups?collegeName=...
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
          .query(`SELECT DISTINCT Publisher FROM dbo.Publishers WHERE CollegeName = @CollegeName AND Publisher IS NOT NULL ORDER BY Publisher ASC`),
        pool
          .request()
          .input("CollegeName", collegeName)
          .query(`SELECT DISTINCT Category FROM dbo.Categories WHERE CollegeName = @CollegeName AND Category IS NOT NULL ORDER BY Category ASC`),
        pool
          .request()
          .input("CollegeName", collegeName)
          .query(`SELECT DISTINCT Source FROM dbo.SourceBooks WHERE CollegeName = @CollegeName AND Source IS NOT NULL ORDER BY Source ASC`),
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
    console.error("Error loading lookups for search accession:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading dropdown lookups" });
  }
};

// GET /api/search-accession?collegeName=...&accessionNo=...
exports.searchByAccessionNo = async (req, res) => {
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
          SELECT TOP 1 *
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
        let classRollNo = "";
        let uniRollNo = "";
        let snapBase64 = null;

        if (issueRow.IDNo != null && String(issueRow.IDNo).trim() !== "") {
          const admRes = await pool
            .request()
            .input("IDNo", sql.BigInt, String(issueRow.IDNo).trim())
            .query(`SELECT TOP 1 UniRollNo, ClassRollNo FROM dbo.Admissions WHERE IDNo = @IDNo`);

          if (admRes.recordset?.[0]) {
            classRollNo = admRes.recordset[0].ClassRollNo != null ? String(admRes.recordset[0].ClassRollNo) : "";
            uniRollNo = admRes.recordset[0].UniRollNo != null ? String(admRes.recordset[0].UniRollNo) : "";
          }

          const snapRes = await pool
            .request()
            .input("IDNo", sql.BigInt, String(issueRow.IDNo).trim())
            .input("CollegeName", collegeName)
            .query(`SELECT TOP 1 Snap FROM dbo.Admissions WHERE IDNo = @IDNo AND CollegeName = @CollegeName`);

          const snapBuf = snapRes.recordset?.[0]?.Snap;
          if (snapBuf && Buffer.isBuffer(snapBuf) && snapBuf.length > 0) {
            snapBase64 = `data:image/jpeg;base64,${snapBuf.toString("base64")}`;
          }
        }

        issue = {
          IssueDate: issueRow.IssueDate || "",
          WhomIssued: issueRow.WhomIssued || "",
          IDNo: issueRow.IDNo != null ? String(issueRow.IDNo) : "",
          ClassRollNo: classRollNo,
          UniRollNo: uniRollNo,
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
    console.error("Error searching accession number:", err.message);
    return res.status(500).json({ success: false, message: "Server error searching accession number" });
  }
};

// PUT /api/search-accession/book
exports.updateStockBook = async (req, res) => {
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

    const quoteChecks = [
      [b.title, " ' is not allowed in Title "],
      [b.forename1, " ' is not allowed in Author Forename "],
      [b.forename2, " ' is not allowed in Author Forename "],
      [b.forename3, " ' is not allowed in Author Forename "],
      [b.sirname1, " ' is not allowed in Author Surname "],
      [b.sirname2, " ' is not allowed in Author Surname "],
      [b.sirname3, " ' is not allowed in Author Surname "],
      [b.edition, "Invalid Edition"],
      [b.location, "Invalid Location"],
      [b.subtitle, "Invalid Subtitle"],
      [b.subject1, "Invalid Subject1"],
      [b.subject2, "Invalid Subject2"],
      [b.remarks, "Invalid Remarks"],
      [b.series, "Invalid Series"],
    ];

    for (const [val, errMsg] of quoteChecks) {
      if (String(val || "").includes("'")) {
        return res.status(400).json({ success: false, message: errMsg.trim() });
      }
    }

    const nullableStr = (v) => {
      const s = v != null ? String(v) : "";
      return s !== "" ? s : null;
    };

    const moreThanThree = b.moreThanThreeAuthors ? "True" : "False";
    const authorVal = String(b.author || "") === "" ? "None" : String(b.author);
    const publisherVal = b.publisher && b.publisher !== "Select" ? String(b.publisher) : null;
    const typeVal = b.type && b.type !== "Select" ? String(b.type) : null;
    const categoryVal = b.category && b.category !== "Select" ? String(b.category) : "None";
    const sourceVal = b.source && b.source !== "Select" ? String(b.source) : null;

    const priceStr = nullableStr(b.price);
    const discountNum =
      b.discount !== "" && b.discount != null && !isNaN(Number(b.discount))
        ? Number(b.discount)
        : null;
    const netPriceNum =
      priceStr !== null && b.netPrice !== "" && b.netPrice != null && !isNaN(Number(b.netPrice))
        ? Number(b.netPrice)
        : null;

    await withRetry((pool) =>
      pool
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
        `)
    );

    return res.json({ success: true, message: "Updated Successfully" });
  } catch (err) {
    console.error("Error updating stock register book:", err.message);
    return res.status(500).json({ success: false, message: "Server error updating stock book" });
  }
};

// PUT /api/search-accession/issue-remarks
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

    await withRetry((pool) =>
      pool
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
        `)
    );

    return res.json({ success: true, message: "Issue Detail Update Successfully" });
  } catch (err) {
    console.error("Error updating issue detail remarks:", err.message);
    return res.status(500).json({ success: false, message: "Server error updating issue detail" });
  }
};
