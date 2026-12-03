const { withRetry, sql } = require("../config/db");

const BIGINT_RE = /^\d+$/;

function nullableStr(val) {
  if (val === null || val === undefined) return null;
  const s = String(val);
  return s !== "" ? s : null;
}

function parseNullableInt(val, label) {
  if (val === null || val === undefined || String(val).trim() === "") {
    return { value: null };
  }
  const s = String(val).trim();
  if (!/^-?\d+$/.test(s)) {
    return { error: `${label} must be numeric` };
  }
  return { value: parseInt(s, 10) };
}

function csvEscape(val) {
  if (val === null || val === undefined) return '""';
  return `"${String(val).replace(/"/g, '""')}"`;
}

// GET /api/setting-student?collegeName=...&page=1&pageSize=100
exports.listStudents = async (req, res) => {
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
        .query(`SELECT COUNT(*) AS total FROM dbo.Admissions WHERE CollegeName = @CollegeName`);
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
            IDNo,
            ClassRollNo,
            UniRollNo,
            StudentName,
            Course,
            Batch,
            FatherName,
            PermanentAddress,
            PhoneNo,
            StudentMobileNo,
            FatherMobileNo,
            EmailID AS EMailID
          FROM dbo.Admissions
          WHERE CollegeName = @CollegeName
          ORDER BY IDNo ASC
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
    console.error("Error listing Admissions students:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading students" });
  }
};

// GET /api/setting-student/export?collegeName=...
exports.exportStudents = async (req, res) => {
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
            CollegeName, IDNo, ClassRollNo, UniRollNo, StudentName,
            Course, Batch, FatherName, PermanentAddress,
            PhoneNo, StudentMobileNo, FatherMobileNo, EmailID AS EMailID
          FROM dbo.Admissions
          WHERE CollegeName = @CollegeName
          ORDER BY IDNo ASC
        `);
      return q.recordset || [];
    });

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: "No Record to Print" });
    }

    const headers = [
      "College Name", "ID No.", "Class Roll No.", "University Roll No.", "StudentName",
      "Course", "Batch", "Father Name", "Permanent Address", "Phone No.",
      "Student Mobile No.", "Father Mobile No.", "E-Mail ID",
    ];
    const keys = [
      "CollegeName", "IDNo", "ClassRollNo", "UniRollNo", "StudentName",
      "Course", "Batch", "FatherName", "PermanentAddress", "PhoneNo",
      "StudentMobileNo", "FatherMobileNo", "EMailID",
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
    console.error("Error exporting students:", err.message);
    return res.status(500).json({ success: false, message: "Server error exporting students" });
  }
};

// POST /api/setting-student
exports.addStudent = async (req, res) => {
  try {
    const b = req.body || {};
    const collegeName = String(b.collegeName ?? "").trim();
    const idNo = String(b.idNo ?? "").trim();
    const studentName = String(b.studentName ?? "").trim();
    const batchRaw = String(b.batch ?? "").trim();
    const course = String(b.course ?? "").trim();
    const fatherName = String(b.fatherName ?? "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (!idNo || !BIGINT_RE.test(idNo)) {
      return res.status(400).json({ success: false, message: "Enter IDNo" });
    }
    if (!studentName) {
      return res.status(400).json({ success: false, message: "Enter StudentName" });
    }
    if (!batchRaw) {
      return res.status(400).json({ success: false, message: "Enter Batch" });
    }
    const batchRes = parseNullableInt(batchRaw, "Batch");
    if (batchRes.error) {
      return res.status(400).json({ success: false, message: batchRes.error });
    }
    if (!course) {
      return res.status(400).json({ success: false, message: "Enter Course" });
    }
    if (!fatherName) {
      return res.status(400).json({ success: false, message: "Enter Father Name" });
    }

    const result = await withRetry(async (pool) => {
      const existsRes = await pool
        .request()
        .input("CollegeName", collegeName)
        .input("IDNo", sql.BigInt, idNo)
        .query(`
          SELECT TOP 1 IDNo
          FROM dbo.Admissions
          WHERE CollegeName = @CollegeName
            AND IDNo = @IDNo
        `);

      if (existsRes.recordset?.length > 0) {
        return { duplicate: true };
      }

      const tx = new sql.Transaction(pool);
      await tx.begin();
      try {
        await new sql.Request(tx)
          .input("CollegeName", collegeName)
          .input("IDNo", sql.BigInt, idNo)
          .input("ClassRollNo", nullableStr(b.classRollNo))
          .input("UniRollNo", nullableStr(b.uniRollNo))
          .input("StudentName", studentName)
          .input("Course", course)
          .input("Batch", sql.Int, batchRes.value)
          .input("FatherName", fatherName)
          .input("PermanentAddress", nullableStr(b.permanentAddress))
          .input("PhoneNo", nullableStr(b.phoneNo))
          .input("StudentMobileNo", nullableStr(b.studentMobileNo))
          .input("FatherMobileNo", nullableStr(b.fatherMobileNo))
          .input("EMailID", nullableStr(b.emailId))
          .query(`
            INSERT INTO dbo.Admissions
              (CollegeName, IDNo, ClassRollNo, UniRollNo, StudentName, Course, Batch, FatherName, PermanentAddress, PhoneNo, StudentMobileNo, FatherMobileNo, EMailID)
            VALUES
              (@CollegeName, @IDNo, @ClassRollNo, @UniRollNo, @StudentName, @Course, @Batch, @FatherName, @PermanentAddress, @PhoneNo, @StudentMobileNo, @FatherMobileNo, @EMailID)
          `);
        await tx.commit();
        return { duplicate: false };
      } catch (innerErr) {
        await tx.rollback();
        throw innerErr;
      }
    });

    if (result.duplicate) {
      return res.status(409).json({
        success: false,
        message: `Student with ID No. ${idNo} already exists for this college`,
      });
    }

    return res.status(201).json({
      success: true,
      message: "Added Successfully",
    });
  } catch (err) {
    console.error("Error adding student:", err.message);
    return res.status(500).json({ success: false, message: "Server error adding student" });
  }
};

// PUT /api/setting-student
exports.updateStudentRow = async (req, res) => {
  try {
    const b = req.body || {};
    const origCollegeName = b.origCollegeName != null ? String(b.origCollegeName) : "";
    const origIdNo = String(b.origIdNo ?? "").trim();
    const idNo = String(b.idNo ?? "").trim();
    const studentName = String(b.studentName ?? "").trim();

    if (!origCollegeName.trim() || !BIGINT_RE.test(origIdNo)) {
      return res.status(400).json({ success: false, message: "Original student key is required" });
    }
    if (!idNo || !BIGINT_RE.test(idNo)) {
      return res.status(400).json({ success: false, message: "Enter ID" });
    }
    if (!studentName) {
      return res.status(400).json({ success: false, message: "Specify Student Name" });
    }

    const batchRes = parseNullableInt(b.batch, "Batch");
    if (batchRes.error) {
      return res.status(400).json({ success: false, message: batchRes.error });
    }

    const updated = await withRetry(async (pool) => {
      const result = await pool
        .request()
        .input("OrigCollegeName", origCollegeName)
        .input("OrigIDNo", sql.BigInt, origIdNo)
        .input("IDNo", sql.BigInt, idNo)
        .input("ClassRollNo", nullableStr(b.classRollNo))
        .input("UniRollNo", nullableStr(b.uniRollNo))
        .input("StudentName", studentName)
        .input("Course", nullableStr(b.course))
        .input("Batch", sql.Int, batchRes.value)
        .input("FatherName", nullableStr(b.fatherName))
        .input("PermanentAddress", nullableStr(b.permanentAddress))
        .input("PhoneNo", nullableStr(b.phoneNo))
        .input("StudentMobileNo", nullableStr(b.studentMobileNo))
        .input("FatherMobileNo", nullableStr(b.fatherMobileNo))
        .input("EMailID", nullableStr(b.emailId))
        .query(`
          UPDATE dbo.Admissions
          SET
            IDNo = @IDNo,
            ClassRollNo = @ClassRollNo,
            UniRollNo = @UniRollNo,
            StudentName = @StudentName,
            Course = @Course,
            Batch = @Batch,
            FatherName = @FatherName,
            PermanentAddress = @PermanentAddress,
            PhoneNo = @PhoneNo,
            StudentMobileNo = @StudentMobileNo,
            FatherMobileNo = @FatherMobileNo,
            EMailID = @EMailID
          WHERE CollegeName = @OrigCollegeName
            AND IDNo = @OrigIDNo
        `);
      return result.rowsAffected?.[0] || 0;
    });

    if (updated === 0) {
      return res.status(404).json({ success: false, message: "Matching student record not found" });
    }

    return res.json({
      success: true,
      data: { updatedRows: updated },
      message: `Student "${studentName}" (ID ${idNo}) updated successfully`,
    });
  } catch (err) {
    console.error("Error updating student:", err.message);
    return res.status(500).json({ success: false, message: "Server error updating student" });
  }
};
