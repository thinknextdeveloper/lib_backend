const { sql, withRetry } = require("../config/db");
const { getAssignedColleges } = require("../utils/assignedColleges");

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

const isStaffId = (id) => /^\d{6}$/.test(id);
const isStudentId = (id) => /^\d{10}$/.test(id);

// legacy ShowCurSemester(college, course, batch) lives in Module1 and was not provided.
// Replace this body with that logic; until then the Semester field stays empty.
async function getCurrentSemester(pool, college, course, batch) {
  return "";
}

const toDataUrl = (buf) =>
  buf ? `data:image/jpeg;base64,${Buffer.from(buf).toString("base64")}` : null;

function checkId(idNo) {
  if (!idNo) return "Please specify ID No";
  if (!/^\d+$/.test(idNo)) return "Enter Numeric ID NO.";
  if (!isStaffId(idNo) && !isStudentId(idNo)) return "ID No does not exist";
  return null;
}

// GET /api/webcam/lookup/:idNo   (legacy DisplayStaff / Display)
exports.lookup = async (req, res) => {
  try {
    const idNo = String(req.params.idNo || "").trim();
    const bad = checkId(idNo);
    if (bad) return res.status(400).json({ message: bad });

    const out = await withRetry(async (pool) => {
      const staff = isStaffId(idNo);

      const r = await pool
        .request()
        .input("idNo", idNo)
        .query(
          staff
            ? `SELECT CollegeName, Name, FatherName, Designation, Department, Snap
               FROM dbo.Staff WHERE IDNo = @idNo`
            : `SELECT CollegeName, Batch, Course, StudentName, FatherName, Snap
               FROM dbo.Admissions WHERE IDNo = @idNo`
        );

      const row = r.recordset[0];
      if (!row) return { status: 404, message: "ID No does not exists" };

      const assigned = await getAssignedColleges(pool, req.user);
      if (!assigned.includes(row.CollegeName)) {
        return { status: 403, message: "This ID No does not belongs to your rights" };
      }

      if (staff) {
        return {
          status: 200,
          data: {
            kind: "staff",
            idNo,
            collegeName: row.CollegeName ?? "",
            name: row.Name ?? "",
            fatherName: row.FatherName ?? "",
            designation: row.Designation ?? "",
            department: row.Department ?? "",
            hasPhoto: !!row.Snap,
            photo: toDataUrl(row.Snap),
          },
        };
      }

      const semester = await getCurrentSemester(pool, row.CollegeName, row.Course, row.Batch);
      return {
        status: 200,
        data: {
          kind: "student",
          idNo,
          collegeName: row.CollegeName ?? "",
          name: row.StudentName ?? "",
          fatherName: row.FatherName ?? "",
          course: row.Course ?? "",
          batch: row.Batch != null ? String(row.Batch) : "",
          semester: semester ?? "",
          hasPhoto: !!row.Snap,
          photo: toDataUrl(row.Snap),
        },
      };
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({ data: out.data });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/webcam/photo   body: { idNo, image: "data:image/jpeg;base64,..." }
// legacy SaveImagetoDataBase()
exports.savePhoto = async (req, res) => {
  try {
    const idNo = String(req.body.idNo || "").trim();
    const image = String(req.body.image || "");

    if (!idNo) return res.status(400).json({ message: "Please give ID No. to file" });
    if (!isStaffId(idNo) && !isStudentId(idNo)) {
      return res.status(400).json({ message: "Invalid ID No. " + idNo });
    }

    const m = image.match(/^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) return res.status(400).json({ message: "No Image found to be saved for ID No." + idNo });

    const buf = Buffer.from(m[2], "base64");
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    if (!buf.length || (!isJpeg && !isPng)) {
      return res.status(400).json({ message: "Invalid image" });
    }
    if (buf.length > MAX_IMAGE_BYTES) {
      return res.status(400).json({ message: "Image is too large" });
    }

    const out = await withRetry(async (pool) => {
      const staff = isStaffId(idNo);
      const table = staff ? "dbo.Staff" : "dbo.Admissions";

      const r = await pool
        .request()
        .input("idNo", idNo)
        .query(`SELECT CollegeName FROM ${table} WHERE IDNo = @idNo`);
      const row = r.recordset[0];
      if (!row) return { status: 404, message: "Invalid ID No. " + idNo };

      const assigned = await getAssignedColleges(pool, req.user);
      if (!assigned.includes(row.CollegeName)) {
        return { status: 403, message: "This ID No does not belongs to your rights" };
      }

      await pool
        .request()
        .input("idNo", idNo)
        .input("Snap", sql.VarBinary(sql.MAX), buf)
        .query(`UPDATE ${table} SET Snap = @Snap WHERE IDNo = @idNo`);

      return { status: 200 };
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({ message: "Saved Successfully" });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/webcam/card/:idNo   (legacy Print Preview / Print, students only)
exports.getCard = async (req, res) => {
  try {
    const idNo = String(req.params.idNo || "").trim();
    if (!idNo) return res.status(400).json({ message: "Enter ID NO." });
    if (!/^\d+$/.test(idNo)) return res.status(400).json({ message: "Enter Numeric ID NO." });

    const out = await withRetry(async (pool) => {
      const r = await pool
        .request()
        .input("idNo", idNo)
        .query(`
          SELECT StudentName, IDNo, Course, Batch, StudentMobileNo, FatherName,
                 PermanentAddress, Snap, CollegeName
          FROM dbo.Admissions
          WHERE IDNo = @idNo
        `);
      const row = r.recordset[0];
      if (!row) return { status: 404, message: "No Record Found" };

      const assigned = await getAssignedColleges(pool, req.user);
      if (!assigned.includes(row.CollegeName)) {
        return { status: 403, message: "This ID No does not belongs to your rights" };
      }

      return {
        status: 200,
        data: {
          collegeName: row.CollegeName ?? "",
          // legacy hardcoded "Talwandi-sabo"; set CARD_ADDRESS in .env to change it
          address: process.env.CARD_ADDRESS || "Talwandi-sabo",
          studentName: row.StudentName ?? "",
          idNo: String(row.IDNo ?? idNo),
          course: row.Course ?? "",
          batch: row.Batch != null ? String(row.Batch) : "",
          mobile: row.StudentMobileNo != null ? String(row.StudentMobileNo) : "",
          fatherName: row.FatherName ?? "",
          permanentAddress: row.PermanentAddress ?? "",
          photo: toDataUrl(row.Snap),
        },
      };
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({ data: out.data });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};