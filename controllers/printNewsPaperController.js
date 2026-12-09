const { withRetry, sql } = require("../config/db");

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function parseMonthIndex(monthInput) {
  const raw = String(monthInput || "").trim();
  if (!raw || raw === "Select") return 0;
  if (/^\d+$/.test(raw)) {
    const n = parseInt(raw, 10);
    return n >= 1 && n <= 12 ? n : 0;
  }
  const idx = MONTHS.findIndex((m) => m.toLowerCase() === raw.toLowerCase());
  return idx >= 0 ? idx + 1 : 0;
}

// GET /api/print-newspaper?collegeName=...&month=...&year=...
exports.getPrintNewsPaper = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const monthIndex = parseMonthIndex(req.query.month);
    const yearStr = String(req.query.year || "").trim();
    const yearNum = /^\d{4}$/.test(yearStr) ? parseInt(yearStr, 10) : 0;

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    if (!monthIndex) {
      return res
        .status(400)
        .json({ success: false, message: "Select Month" });
    }

    if (!yearNum || yearNum < 1991 || yearNum > 2100) {
      return res
        .status(400)
        .json({ success: false, message: "Select Year" });
    }

    const monthName = MONTHS[monthIndex - 1];
    const daysInMonth = new Date(yearNum, monthIndex, 0).getDate();
    const monthStartYmd = `${yearNum}${String(monthIndex).padStart(2, "0")}01`;

    const data = await withRetry(async (pool) => {
      const [papersRes, dailyRes, addrRes] = await Promise.all([
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .input("Month", sql.Int, monthIndex)
          .input("Year", sql.Int, yearNum)
          .input("MonthStart", sql.VarChar(8), monthStartYmd)
          .query(`
            SELECT DISTINCT
              snp.SerialNo,
              snp.Title,
              snp.CopiesToReceive,
              snp.Sunday,
              snp.Monday,
              snp.Tuesday,
              snp.Wednesday,
              snp.Thursday,
              snp.Friday,
              snp.Saturday
            FROM dbo.StockNewsPaper AS snp
            INNER JOIN dbo.StockNewspapers AS snps
              ON snp.CollegeName = snps.CollegeName
             AND snp.SerialNo = snps.SerialNo
            WHERE MONTH(snps.NewsPaperDate) = @Month
              AND YEAR(snps.NewsPaperDate) = @Year
              AND snps.CollegeName = @CollegeName
              AND snp.SerialNo NOT IN (
                SELECT SerialNo
                FROM dbo.DeadNewsPapers
                WHERE CollegeName = @CollegeName
                  AND SerialNo IS NOT NULL
                  AND CAST([Date] AS date) < CAST(@MonthStart AS date)
              )
            ORDER BY snp.SerialNo ASC
          `),
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .input("Month", sql.Int, monthIndex)
          .input("Year", sql.Int, yearNum)
          .query(`
            SELECT
              SerialNo,
              Title,
              DAY(NewsPaperDate) AS DayNum,
              Received
            FROM dbo.StockNewspapers
            WHERE CollegeName = @CollegeName
              AND MONTH(NewsPaperDate) = @Month
              AND YEAR(NewsPaperDate) = @Year
          `),
        pool
          .request()
          .input("CollegeName", sql.VarChar, collegeName)
          .query(`
            SELECT TOP 1 AddressLine1, AddressLine2
            FROM dbo.MasterCollege
            WHERE CollegeName = @CollegeName
          `),
      ]);

      const papers = papersRes.recordset || [];
      const dailyRows = dailyRes.recordset || [];
      const addr = addrRes.recordset?.[0];

      // Group daily entries by SerialNo (and fallback by Title if needed)
      const dailyBySerial = new Map();
      for (const d of dailyRows) {
        const sr = Number(d.SerialNo);
        const dayNum = Number(d.DayNum);
        if (!Number.isFinite(sr) || !Number.isFinite(dayNum)) continue;
        if (!dailyBySerial.has(sr)) dailyBySerial.set(sr, new Map());
        if (d.Received !== null && d.Received !== undefined) {
          dailyBySerial.get(sr).set(dayNum, Number(d.Received) || 0);
        }
      }

      let grandTotal = 0;
      let grandBill = 0;

      const rows = papers.map((p) => {
        const serialNo = Number(p.SerialNo);
        const title = p.Title != null ? String(p.Title) : "";
        const dayMap = dailyBySerial.get(serialNo) || new Map();

        const prices = {
          Sunday: Number(p.Sunday) || 0,
          Monday: Number(p.Monday) || 0,
          Tuesday: Number(p.Tuesday) || 0,
          Wednesday: Number(p.Wednesday) || 0,
          Thursday: Number(p.Thursday) || 0,
          Friday: Number(p.Friday) || 0,
          Saturday: Number(p.Saturday) || 0,
        };

        const days = {};
        let total = 0;
        let bill = 0;

        for (let day = 1; day <= daysInMonth; day++) {
          if (dayMap.has(day)) {
            const qty = dayMap.get(day);
            days[day] = qty;
            total += qty;
            if (qty !== 0) {
              const weekdayName =
                WEEKDAYS[new Date(yearNum, monthIndex - 1, day).getDay()];
              bill += (prices[weekdayName] || 0) * qty;
            }
          }
        }

        bill = Math.round(bill * 100) / 100;
        grandTotal += total;
        grandBill += bill;

        return {
          serialNo,
          title,
          copiesToReceive: Number(p.CopiesToReceive) || 0,
          days,
          total,
          bill,
        };
      });

      grandBill = Math.round(grandBill * 100) / 100;

      return {
        collegeName,
        monthIndex,
        monthName,
        year: yearNum,
        daysInMonth,
        address1: addr?.AddressLine1 ? String(addr.AddressLine1).trim() : "",
        address2: addr?.AddressLine2 ? String(addr.AddressLine2).trim() : "",
        grandTotal,
        grandBill,
        rows,
      };
    });

    return res.json({
      success: true,
      data,
      message:
        data.rows.length > 0 ? "" : "There is not any Newspaper in this Month",
    });
  } catch (err) {
    console.error("Error loading newspaper report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading newspaper report" });
  }
};
