

const { sql, withRetry } = require("../config/db"); // same helper as stockController

// ---------- Student ----------
const BOOK_SQL = `
  SELECT CollegeName, IDNo,
         (SELECT TOP 1 CAST(ClassRollNo AS VARCHAR) FROM Admissions WHERE idno = IR.idno) AS RollNo,
         WhomIssued, Title, AccessionNo, IssueDate, LastReturnDate
  FROM IssueRegister IR
  WHERE CollegeName = @CollegeName AND Type = 'Student'
  ORDER BY IDNo ASC`;

const CD_SQL = `
  SELECT CollegeName, IDNo,
         (SELECT TOP 1 CAST(ClassRollNo AS VARCHAR) FROM Admissions WHERE idno = ICD.idno) AS RollNo,
         WhomIssued, Title, SerialNo AS AccessionNo, IssueDate, ReturnDate AS LastReturnDate
  FROM IssueRegisterCD ICD
  WHERE CollegeName = @CollegeName AND Type = 'Student'
  ORDER BY IDNo ASC`;

// ---------- Staff / Faculty ----------
const STAFF_BOOK_SQL = `
  SELECT CollegeName, IDNo, WhomIssued, Title, AccessionNo, IssueDate, LastReturnDate
  FROM IssueRegister
  WHERE CollegeName = @CollegeName AND Type = 'Staff'
  ORDER BY IDNo ASC`;

const STAFF_CD_SQL = `
  SELECT CollegeName, IDNo, WhomIssued, Title, SerialNo AS AccessionNo,
         IssueDate, ReturnDate AS LastReturnDate
  FROM IssueRegisterCD
  WHERE CollegeName = @CollegeName AND Type = 'Staff'
  ORDER BY IDNo ASC`;

// Legacy: Module1.GetCollegeAddress1 / GetCollegeAddress2.
// I can't see which table those read, so this returns blanks until you fill it in.
async function getCollegeAddress(/* pool, college */) {
  return { address1: "", address2: "" };
}

// shared by both reports
async function runIssueReport(req, res, { bookSql, cdSql }) {
  try {
    const { college, type } = req.query;
    if (!college || college === "Select")
      return res.status(400).json({ message: "Select College Name" });

    const isCD = type === "CD";
    const data = await withRetry(async (pool) => {
      const rs = await pool
        .request()
        .input("CollegeName", sql.NVarChar, college)
        .query(isCD ? cdSql : bookSql);
      const addr = await getCollegeAddress(pool, college);
      return { rows: rs.recordset, ...addr };
    });

    res.json({ college, type: isCD ? "CD" : "Book", ...data });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: e.message || "Server error" });
  }
}

exports.studentIssue = (req, res) =>
  runIssueReport(req, res, { bookSql: BOOK_SQL, cdSql: CD_SQL });

exports.staffIssue = (req, res) =>
  runIssueReport(req, res, { bookSql: STAFF_BOOK_SQL, cdSql: STAFF_CD_SQL });


// ---------- Latest Arrivals ----------
const ARRIVAL_COLS = `
  AccessionNo,
  CONVERT(varchar(10), DateEntry, 103) AS DateEntry,
  Title, Author, Publisher, Edition, Year, Price`;

exports.latestArrivals = async (req, res) => {
  try {
    const { college, mode, month, from, to } = req.query;
    if (!college || college === "Select")
      return res.status(400).json({ message: "Select College Name" });

    const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
    const byDates = mode === "dates";

    if (byDates) {
      if (!isDate(from) || !isDate(to) || from > to)
        return res.status(400).json({ message: "Select valid Dates" });
    } else {
      const m = parseInt(month, 10);
      if (!(m >= 1 && m <= 12)) return res.status(400).json({ message: "Select Month" });
    }

    const data = await withRetry(async (pool) => {
      const r = pool.request().input("CollegeName", sql.NVarChar, college);
      let where;
      if (byDates) {
        where = "CAST(DateEntry AS DATE) BETWEEN CONVERT(date, @From, 23) AND CONVERT(date, @To, 23)";
        r.input("From", sql.VarChar(10), from);
        r.input("To", sql.VarChar(10), to);
      } else {
        where = "MONTH(DateEntry) = @Month";
        r.input("Month", sql.Int, parseInt(month, 10));
      }

      const rs = await r.query(
        `SELECT ${ARRIVAL_COLS}
         FROM StockRegister
         WHERE CollegeName = @CollegeName AND ${where}
         ORDER BY StockRegister.DateEntry, AccessionNo`
      );

      const total = rs.recordset.reduce((sum, row) => sum + (parseFloat(row.Price) || 0), 0);
      const addr = await getCollegeAddress(pool, college);
      return { rows: rs.recordset, total: Math.round(total * 100) / 100, ...addr };
    });

    res.json({ college, ...data });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: e.message || "Server error" });
  }
};


// ---------- Location Report ----------
exports.locationReport = async (req, res) => {
  try {
    const { college } = req.query;
    if (!college || college === "Select")
      return res.status(400).json({ message: "Select College Name" });

    const data = await withRetry(async (pool) => {
      const rs = await pool
        .request()
        .input("CollegeName", sql.NVarChar, college)
        .query(
          `SELECT DISTINCT Location, Author, Title, Edition
           FROM StockRegister
           WHERE CollegeName = @CollegeName
           ORDER BY Location, Title`
        );
      const addr = await getCollegeAddress(pool, college);
      return { rows: rs.recordset, ...addr };
    });

    res.json({ college, ...data });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: e.message || "Server error" });
  }
};