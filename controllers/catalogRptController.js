const { withRetry, sql } = require("../config/db");

const s = (v) => (v === null || v === undefined ? "" : String(v));

function buildCatalogEntry(row) {
  const moreThanThree = s(row.MoreThanThreeAuthors) === "Yes";
  const fFore = s(row.FirstAuthorForeName);
  const fSir = s(row.FirstAuthorSirName);
  const sFore = s(row.SecondAuthorForeName);
  const sSir = s(row.SecondAuthorSirName);
  const tFore = s(row.ThirdAuthorForeName);
  const tSir = s(row.ThirdAuthorSirName);

  let varAuthor = "";
  if (moreThanThree) {
    varAuthor = `${fFore} ${fSir}...[et. al.]`;
  } else {
    if (fFore.trim().length > 0) varAuthor += fFore;
    if (fSir.trim().length > 0) varAuthor += ` ${fSir}`;
    if (sFore.trim().length > 0) varAuthor += `, ${sFore}`;
    if (sSir.trim().length > 0) varAuthor += ` ${sSir}`;
    if (tFore.trim().length > 0) varAuthor += `, ${tFore}`;
    if (tSir.trim().length > 0) varAuthor += ` ${tSir}`;
  }

  const firstAuthor = fSir.trim().length > 0 ? `${fSir}, ${fFore}` : fFore;

  const title = s(row.Title);
  const subTitle = s(row.SubTitle);
  const edition = s(row.Edition);
  const place = s(row.Place);
  const publisher = s(row.Publisher);
  const year = s(row.Year);
  const pages = s(row.Pages);
  const bookSize = s(row.BookSize);
  const series = s(row.Series);
  const isbn = s(row.ISBN);
  const subject1 = s(row.Subject1);
  const subject2 = s(row.Subject2);

  let fullTitle =
    `  ${title} : ${subTitle} / ${varAuthor}.--${edition} Edition .- ${place} : ${publisher}, ${year}.\n` +
    `  ${pages}p. ; ${bookSize !== "" ? bookSize : ""}`;

  if (series !== "") {
    fullTitle += `. - ${series}`;
  }
  if (isbn !== "") {
    fullTitle += `\n  ISBN ${isbn}`;
  }
  if (subject1 !== "" || subject1.trim() !== "") {
    fullTitle += `\n  1. ${subject1}`;
  }
  if (subject2 !== "" && subject2.trim() !== "") {
    fullTitle += `   2. ${subject2}`;
  }

  return {
    AccessionNo: s(row.AccessionNo),
    ClassNo: s(row.ClassNo),
    BookNo: s(row.BookNo),
    FirstAuthor: firstAuthor,
    FullTitle: fullTitle,
  };
}

// GET /api/catalog-rpt?collegeName=...
exports.getCatalogReport = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    const rawRows = await withRetry(async (pool) => {
      const result = await pool
        .request()
        .input("CollegeName", sql.VarChar, collegeName)
        .query(`
          SELECT
            AccessionNo,
            ClassNo,
            BookNo,
            MoreThanThreeAuthors,
            FirstAuthorForeName,
            FirstAuthorSirName,
            SecondAuthorForeName,
            SecondAuthorSirName,
            ThirdAuthorForeName,
            ThirdAuthorSirName,
            Title,
            SubTitle,
            Edition,
            Place,
            Publisher,
            Year,
            Pages,
            BookSize,
            Series,
            ISBN,
            Subject1,
            Subject2
          FROM dbo.StockRegister
          WHERE CollegeName = @CollegeName
          ORDER BY FirstAuthorForeName DESC
        `);
      return result.recordset || [];
    });

    if (rawRows.length === 0) {
      return res.json({
        success: true,
        data: {
          collegeName,
          totalRecords: 0,
          rows: [],
        },
        message: "No book is there in Stock Register",
      });
    }

    const rows = rawRows.map(buildCatalogEntry);
    // Mirror: select * from TempCatalogue ORDER BY FirstAuthor desc
    rows.sort((a, b) => {
      const fa = a.FirstAuthor.toLowerCase();
      const fb = b.FirstAuthor.toLowerCase();
      if (fb > fa) return 1;
      if (fb < fa) return -1;
      return 0;
    });

    return res.json({
      success: true,
      data: {
        collegeName,
        totalRecords: rows.length,
        rows,
      },
      message: "",
    });
  } catch (err) {
    console.error("Error loading catalog report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading catalog report" });
  }
};
