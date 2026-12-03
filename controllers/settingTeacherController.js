const { withRetry, sql } = require("../config/db");

const BIGINT_RE = /^\d+$/;

function nullableStr(val) {
  if (val === null || val === undefined) return null;
  const s = String(val);
  return s !== "" ? s : null;
}

// GET /api/setting-teacher?collegeName=...
exports.listTeachers = async (req, res) => {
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
            IDNo,
            Name,
            Designation,
            FatherName,
            PermanentAddress,
            ContactNo,
            MobileNo,
            EmailID AS EMailID
          FROM dbo.Staff
          WHERE CollegeName = @CollegeName
          ORDER BY IDNo ASC
        `);
      return q.recordset || [];
    });

    return res.json({
      success: true,
      data: rows,
      totalRecords: rows.length,
      message: rows.length > 0 ? "" : "_No Record Found_",
    });
  } catch (err) {
    console.error("Error listing Staff teachers:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading teachers" });
  }
};

// POST /api/setting-teacher
exports.addTeacher = async (req, res) => {
  try {
    const b = req.body || {};
    const collegeName = String(b.collegeName ?? "").trim();
    const idNo = String(b.idNo ?? "").trim();
    const name = String(b.name ?? "").trim();
    const designation = String(b.designation ?? "").trim();
    const mobileNo = String(b.mobileNo ?? "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Enter CollegeName" });
    }
    if (!idNo || !BIGINT_RE.test(idNo)) {
      return res.status(400).json({ success: false, message: "Enter numeric ID No." });
    }
    if (!name) {
      return res.status(400).json({ success: false, message: "Enter Teacher Name" });
    }
    if (!designation) {
      return res.status(400).json({ success: false, message: "Enter Designation" });
    }
    if (!mobileNo) {
      return res.status(400).json({ success: false, message: "Enter Mobile No" });
    }

    const result = await withRetry(async (pool) => {
      const existsRes = await pool
        .request()
        .input("CollegeName", collegeName)
        .input("IDNo", sql.BigInt, idNo)
        .query(`
          SELECT TOP 1 IDNo
          FROM dbo.Staff
          WHERE CollegeName = @CollegeName
            AND IDNo = @IDNo
        `);

      if (existsRes.recordset?.length > 0) {
        return { duplicate: true };
      }

      await pool
        .request()
        .input("CollegeName", collegeName)
        .input("IDNo", sql.BigInt, idNo)
        .input("Name", name)
        .input("Designation", designation)
        .input("FatherName", nullableStr(b.fatherName))
        .input("PermanentAddress", nullableStr(b.permanentAddress))
        .input("ContactNo", nullableStr(b.contactNo))
        .input("MobileNo", mobileNo)
        .input("EMailID", nullableStr(b.emailId))
        .query(`
          INSERT INTO dbo.Staff
            (CollegeName, IDNo, Name, Designation, FatherName, PermanentAddress, ContactNo, MobileNo, EMailID)
          VALUES
            (@CollegeName, @IDNo, @Name, @Designation, @FatherName, @PermanentAddress, @ContactNo, @MobileNo, @EMailID)
        `);
      return { duplicate: false };
    });

    if (result.duplicate) {
      return res.status(409).json({
        success: false,
        message: `Teacher with ID No. ${idNo} already exists for this college`,
      });
    }

    return res.status(201).json({
      success: true,
      message: "Records Added Successfully",
    });
  } catch (err) {
    console.error("Error adding teacher:", err.message);
    return res.status(500).json({ success: false, message: "Server error adding teacher" });
  }
};

// PUT /api/setting-teacher
exports.updateTeacherRow = async (req, res) => {
  try {
    const b = req.body || {};
    const origCollegeName = b.origCollegeName != null ? String(b.origCollegeName) : "";
    const origIdNo = String(b.origIdNo ?? "").trim();
    const collegeName = String(b.collegeName ?? "").trim();
    const idNo = String(b.idNo ?? "").trim();
    const name = String(b.name ?? "").trim();

    if (!origCollegeName.trim() || !BIGINT_RE.test(origIdNo)) {
      return res.status(400).json({ success: false, message: "Original teacher key is required" });
    }
    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (!idNo || !BIGINT_RE.test(idNo)) {
      return res.status(400).json({ success: false, message: "Enter ID" });
    }
    if (!name) {
      return res.status(400).json({ success: false, message: "Specify Teacher Name" });
    }

    const updated = await withRetry(async (pool) => {
      const result = await pool
        .request()
        .input("OrigCollegeName", origCollegeName)
        .input("OrigIDNo", sql.BigInt, origIdNo)
        .input("CollegeName", collegeName)
        .input("IDNo", sql.BigInt, idNo)
        .input("Name", name)
        .input("Designation", nullableStr(b.designation))
        .input("FatherName", nullableStr(b.fatherName))
        .input("PermanentAddress", nullableStr(b.permanentAddress))
        .input("ContactNo", nullableStr(b.contactNo))
        .input("MobileNo", nullableStr(b.mobileNo))
        .input("EMailID", nullableStr(b.emailId))
        .query(`
          UPDATE dbo.Staff
          SET
            CollegeName = @CollegeName,
            IDNo = @IDNo,
            Name = @Name,
            Designation = @Designation,
            FatherName = @FatherName,
            PermanentAddress = @PermanentAddress,
            ContactNo = @ContactNo,
            MobileNo = @MobileNo,
            EMailID = @EMailID
          WHERE CollegeName = @OrigCollegeName
            AND IDNo = @OrigIDNo
        `);
      return result.rowsAffected?.[0] || 0;
    });

    if (updated === 0) {
      return res.status(404).json({ success: false, message: "Matching teacher record not found" });
    }

    return res.json({
      success: true,
      data: { updatedRows: updated },
      message: `Teacher "${name}" (ID ${idNo}) updated successfully`,
    });
  } catch (err) {
    console.error("Error updating teacher:", err.message);
    return res.status(500).json({ success: false, message: "Server error updating teacher" });
  }
};
