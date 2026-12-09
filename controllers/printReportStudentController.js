const { withRetry, sql } = require("../config/db");

// GET /api/print-report-student/courses?collegeName=...
exports.getCourses = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    if (!collegeName || collegeName === "Select") {
      return res.json({ success: true, data: [] });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", sql.VarChar, collegeName)
        .query(`
          SELECT DISTINCT Course
          FROM dbo.MasterCourse
          WHERE CollegeName = @CollegeName
            AND Course IS NOT NULL
            AND LTRIM(RTRIM(Course)) <> ''
          ORDER BY Course ASC
        `)
    );

    const courses = (result.recordset || [])
      .map((r) => (r.Course != null ? String(r.Course).trim() : ""))
      .filter(Boolean);

    return res.json({ success: true, data: courses });
  } catch (err) {
    console.error("Error loading courses for student report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading courses" });
  }
};

// GET /api/print-report-student/batches?collegeName=...&course=...
exports.getBatches = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const course = String(req.query.course || "").trim();

    if (!collegeName || collegeName === "Select" || !course || course === "Select") {
      return res.json({ success: true, data: [] });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", sql.VarChar, collegeName)
        .input("Course", sql.VarChar, course)
        .query(`
          SELECT DISTINCT Batch
          FROM dbo.MasterCourse
          WHERE CollegeName = @CollegeName
            AND Course = @Course
            AND Batch IS NOT NULL
          ORDER BY Batch ASC
        `)
    );

    const batches = (result.recordset || [])
      .map((r) => (r.Batch != null ? String(r.Batch).trim() : ""))
      .filter(Boolean);

    return res.json({ success: true, data: batches });
  } catch (err) {
    console.error("Error loading batches for student report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading batches" });
  }
};

// GET /api/print-report-student?collegeName=...&course=...&batch=...
exports.getPrintReportStudent = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const course = String(req.query.course || "Select").trim() || "Select";
    const batch = String(req.query.batch || "Select").trim() || "Select";

    if (!collegeName || collegeName === "Select") {
      return res
        .status(400)
        .json({ success: false, message: "Select College Name" });
    }

    const data = await withRetry(async (pool) => {
      const request = pool.request().input("CollegeName", sql.VarChar, collegeName);
      const conditions = ["Admissions.CollegeName = @CollegeName"];

      if (course !== "Select") {
        request.input("Course", sql.VarChar, course);
        conditions.push("Admissions.Course = @Course");

        if (batch !== "Select") {
          request.input("Batch", sql.VarChar, batch);
          conditions.push("LTRIM(RTRIM(CAST(Admissions.Batch AS VARCHAR(50)))) = @Batch");
        }
      }

      const [rowsRes, addrRes] = await Promise.all([
        request.query(`
          SELECT
            Admissions.CollegeName,
            Admissions.IDNo,
            Admissions.StudentName,
            Admissions.Course,
            Admissions.Batch,
            Admissions.FatherName,
            Admissions.PermanentAddress,
            Admissions.PhoneNo,
            Admissions.StudentMobileNo,
            Admissions.FatherMobileNo,
            Admissions.MotherMobileNo
          FROM dbo.Admissions AS Admissions
          WHERE ${conditions.join(" AND ")}
          ORDER BY Admissions.IDNo ASC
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

      const rows = rowsRes.recordset || [];
      const addr = addrRes.recordset?.[0];

      return {
        collegeName,
        course,
        batch,
        address1: addr?.AddressLine1 ? String(addr.AddressLine1).trim() : "",
        address2: addr?.AddressLine2 ? String(addr.AddressLine2).trim() : "",
        totalRecords: rows.length,
        rows,
      };
    });

    return res.json({
      success: true,
      data,
      message: data.rows.length > 0 ? "" : "No record found for Print.",
    });
  } catch (err) {
    console.error("Error loading student detail report:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Server error loading student detail report" });
  }
};
