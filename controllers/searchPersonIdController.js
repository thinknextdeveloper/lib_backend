const { withRetry, sql } = require("../config/db");

function parseLooseDate(val) {
  if (!val) return null;
  if (val instanceof Date && !isNaN(val.getTime())) return val;
  const s = String(val).trim();
  const ddmmyyyy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddmmyyyy) {
    const d = new Date(Number(ddmmyyyy[3]), Number(ddmmyyyy[2]) - 1, Number(ddmmyyyy[1]));
    return isNaN(d.getTime()) ? null : d;
  }
  const parsed = new Date(s);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function formatDdMmYyyy(val) {
  if (!val) return "";
  const d = parseLooseDate(val);
  if (!d) return String(val);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

async function fetchPersonHistory(pool, resolvedIdNo) {
  const [booksRes, cdsRes, fineRes] = await Promise.all([
    pool
      .request()
      .input("IDNo", sql.BigInt, resolvedIdNo)
      .query(`
        SELECT
          AccessionNo,
          Title,
          Author,
          CONVERT(varchar(20), IssueDate, 103) AS IssueDate,
          CONVERT(varchar(20), LastReturnDate, 103) AS LastReturnDate,
          LastReturnDate AS LastReturnDateRaw,
          Condition,
          Remarks
        FROM dbo.IssueRegister
        WHERE IDNo = @IDNo
      `),
    pool
      .request()
      .input("IDNo", sql.BigInt, resolvedIdNo)
      .query(`
        SELECT
          SerialNo,
          Title,
          IssueType,
          IssueDate,
          MagazineID,
          Remarks
        FROM dbo.IssueRegisterCD
        WHERE IDNo = @IDNo
      `),
    pool
      .request()
      .input("IDNo", sql.BigInt, resolvedIdNo)
      .query(`
        SELECT
          AccessionNo,
          Title,
          Author,
          CONVERT(varchar(20), DateOfIssue, 103) AS DateOfIssue,
          CONVERT(varchar(20), LastReturnDate, 103) AS LastReturnDate,
          CONVERT(varchar(20), DateOfFine, 103) AS DateOfFine,
          Fine,
          FineStatus
        FROM dbo.FineRegister
        WHERE IDNo = @IDNo
      `),
  ]);

  const now = new Date();

  const booksIssued = (booksRes.recordset || []).map((b) => {
    const due = parseLooseDate(b.LastReturnDateRaw || b.LastReturnDate);
    return {
      AccessionNo: b.AccessionNo,
      Title: b.Title,
      Author: b.Author,
      IssueDate: b.IssueDate,
      LastReturnDate: b.LastReturnDate,
      Condition: b.Condition,
      Remarks: b.Remarks,
      isOverdue: due ? now > due : false,
    };
  });

  const cdsIssued = (cdsRes.recordset || []).map((c) => {
    const issueDt = parseLooseDate(c.IssueDate);
    return {
      SerialNo: c.SerialNo,
      Title: c.Title,
      IssueType: c.IssueType,
      IssueDate: formatDdMmYyyy(c.IssueDate),
      MagazineID: c.MagazineID,
      Remarks: c.Remarks,
      isOverdue: issueDt ? now > issueDt : false,
    };
  });

  const fineDetail = fineRes.recordset || [];
  const totalFine = fineDetail.reduce((sum, f) => sum + (Number(f.Fine) || 0), 0);

  return { booksIssued, cdsIssued, fineDetail, totalFine };
}

// GET /api/search-person-id?personId=...&searchBy=id|univ&cancelled=false|true
exports.searchPersonId = async (req, res) => {
  try {
    const rawInput = String(req.query.personId || "").trim();
    const searchBy = String(req.query.searchBy || "id").trim().toLowerCase();
    const cancelled = String(req.query.cancelled || "false").trim().toLowerCase() === "true";

    if (!rawInput) {
      return res.status(400).json({ success: false, message: "Enter Person ID" });
    }

    if (!/^\d+$/.test(rawInput) && searchBy === "id") {
      return res.json({ success: true, data: null, message: "Invalid ID No." });
    }

    const result = await withRetry(async (pool) => {
      // Cancelled Admission mode (btnCancelAdm_Click)
      if (cancelled) {
        let targetId = rawInput;
        if (searchBy === "univ") {
          const admLookup = await pool
            .request()
            .input("UniRollNo", rawInput)
            .query(`SELECT TOP 1 IDNo FROM dbo.CancelledAdmission WHERE UniRollNo = @UniRollNo`);
          targetId = admLookup.recordset?.[0]?.IDNo ? String(admLookup.recordset[0].IDNo) : "";
        }
        if (!targetId || !/^\d+$/.test(targetId)) {
          return null;
        }

        const caRes = await pool
          .request()
          .input("IDNo", sql.BigInt, targetId)
          .query(`
            SELECT TOP 1 StudentName, Course, Snap, Batch, CollegeName, ClassRollNo
            FROM dbo.CancelledAdmission
            WHERE IDNo = @IDNo
          `);

        const row = caRes.recordset?.[0];
        if (!row) return null;

        const snap =
          row.Snap && Buffer.isBuffer(row.Snap) && row.Snap.length > 0
            ? `data:image/jpeg;base64,${row.Snap.toString("base64")}`
            : null;
        const history = await fetchPersonHistory(pool, targetId);

        return {
          personType: "student",
          isCancelled: true,
          showFine: true,
          collegeName: row.CollegeName || "",
          name: row.StudentName || "",
          batchOrDept: row.Batch != null ? String(row.Batch) : "",
          courseOrDesig: row.Course || "",
          rollOrId: row.ClassRollNo != null ? String(row.ClassRollNo) : "",
          snap,
          ...history,
        };
      }

      // Staff / Left Staff (length === 6)
      if (rawInput.length === 6 && /^\d+$/.test(rawInput)) {
        const staffRes = await pool
          .request()
          .input("IDNo", sql.BigInt, rawInput)
          .query(`
            SELECT TOP 1 Name, Designation, Snap, Department, CollegeName, IDNo
            FROM dbo.Staff
            WHERE IDNo = @IDNo
          `);

        let staffRow = staffRes.recordset?.[0] || null;
        let isLeftStaff = false;

        if (!staffRow) {
          const leftRes = await pool
            .request()
            .input("IDNo", sql.BigInt, rawInput)
            .query(`
              SELECT TOP 1 Name, Designation, Snap, Department, CollegeName, IDNo
              FROM dbo.EmployeeLeft
              WHERE IDNo = @IDNo
            `);
          staffRow = leftRes.recordset?.[0] || null;
          isLeftStaff = Boolean(staffRow);
        }

        if (!staffRow) return null;

        const snap =
          staffRow.Snap && Buffer.isBuffer(staffRow.Snap) && staffRow.Snap.length > 0
            ? `data:image/jpeg;base64,${staffRow.Snap.toString("base64")}`
            : null;
        const history = await fetchPersonHistory(pool, rawInput);

        return {
          personType: "staff",
          isLeftStaff,
          showFine: false,
          collegeName: staffRow.CollegeName || "",
          name: staffRow.Name || "",
          batchOrDept: staffRow.Department || "",
          courseOrDesig: staffRow.Designation || "",
          rollOrId: staffRow.IDNo != null ? String(staffRow.IDNo) : "",
          snap,
          ...history,
        };
      }

      // Student (Admissions)
      let targetId = rawInput;
      if (searchBy === "univ") {
        const uniRes = await pool
          .request()
          .input("UniRollNo", rawInput)
          .query(`SELECT TOP 1 IDNo FROM dbo.Admissions WHERE UniRollNo = @UniRollNo`);
        targetId = uniRes.recordset?.[0]?.IDNo ? String(uniRes.recordset[0].IDNo) : "";
      }

      if (!targetId || !/^\d+$/.test(targetId)) {
        return null;
      }

      const stuRes = await pool
        .request()
        .input("IDNo", sql.BigInt, targetId)
        .query(`
          SELECT TOP 1 StudentName, Course, Snap, Batch, CollegeName, ClassRollNo
          FROM dbo.Admissions
          WHERE IDNo = @IDNo
        `);

      const stuRow = stuRes.recordset?.[0];
      if (!stuRow) return null;

      const snap =
        stuRow.Snap && Buffer.isBuffer(stuRow.Snap) && stuRow.Snap.length > 0
          ? `data:image/jpeg;base64,${stuRow.Snap.toString("base64")}`
          : null;
      const history = await fetchPersonHistory(pool, targetId);

      return {
        personType: "student",
        isCancelled: false,
        showFine: true,
        collegeName: stuRow.CollegeName || "",
        name: stuRow.StudentName || "",
        batchOrDept: stuRow.Batch != null ? String(stuRow.Batch) : "",
        courseOrDesig: stuRow.Course || "",
        rollOrId: stuRow.ClassRollNo != null ? String(stuRow.ClassRollNo) : "",
        snap,
        ...history,
      };
    });

    if (!result) {
      return res.json({ success: true, data: null, message: "Invalid ID No." });
    }

    return res.json({ success: true, data: result, message: "" });
  } catch (err) {
    console.error("Error searching Person ID:", err.message);
    return res.status(500).json({ success: false, message: "Server error searching Person ID" });
  }
};
