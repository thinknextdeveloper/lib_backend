const { withRetry } = require("../config/db");

// GET /api/left-student/courses?collegeName=...
exports.getCourses = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    if (!collegeName || collegeName === "Select") {
      return res.json({ success: true, data: [] });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .query(`
          SELECT DISTINCT Course
          FROM (
            SELECT Course FROM dbo.Admissions
            WHERE CollegeName = @CollegeName AND Course IS NOT NULL AND LTRIM(RTRIM(Course)) <> ''
            UNION
            SELECT Course FROM dbo.CancelledAdmission
            WHERE CollegeName = @CollegeName AND Course IS NOT NULL AND LTRIM(RTRIM(Course)) <> ''
          ) AS C
          ORDER BY Course ASC
        `)
    );

    const courses = (result.recordset || [])
      .map((r) => String(r.Course || "").trim())
      .filter(Boolean);

    return res.json({ success: true, data: courses });
  } catch (err) {
    console.error("Error fetching courses for left student:", err.message);
    return res.status(500).json({ success: false, message: "Server error fetching courses" });
  }
};

// GET /api/left-student/batches?collegeName=...&course=...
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
        .input("CollegeName", collegeName)
        .input("Course", course)
        .query(`
          SELECT DISTINCT Batch
          FROM (
            SELECT Batch FROM dbo.Admissions
            WHERE CollegeName = @CollegeName AND Course = @Course AND Batch IS NOT NULL
            UNION
            SELECT Batch FROM dbo.CancelledAdmission
            WHERE CollegeName = @CollegeName AND Course = @Course AND Batch IS NOT NULL
          ) AS B
          ORDER BY Batch ASC
        `)
    );

    const batches = (result.recordset || [])
      .map((r) => (r.Batch != null ? String(r.Batch).trim() : ""))
      .filter(Boolean);

    return res.json({ success: true, data: batches });
  } catch (err) {
    console.error("Error fetching batches for left student:", err.message);
    return res.status(500).json({ success: false, message: "Server error fetching batches" });
  }
};

// GET /api/left-student/search?collegeName=...&course=...&batch=...
exports.getLeftStudents = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();
    const course = String(req.query.course || "").trim();
    const batch = String(req.query.batch || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (!course || course === "Select") {
      return res.status(400).json({ success: false, message: "Select Course" });
    }
    if (!batch || batch === "Select") {
      return res.status(400).json({ success: false, message: "Select Batch" });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", collegeName)
        .input("Course", course)
        .input("Batch", batch)
        .query(`
          SELECT
            IDNo,
            ClassRollNo,
            StudentName,
            FatherName,
            [Session],
            Batch
          FROM dbo.CancelledAdmission
          WHERE CollegeName = @CollegeName
            AND Course = @Course
            AND CAST(Batch AS VARCHAR(20)) = @Batch
          ORDER BY IDNo ASC
        `)
    );

    const rows = result.recordset || [];
    return res.json({
      success: true,
      data: rows,
      totalRecords: rows.length,
      message: rows.length > 0 ? "" : "No Record Found.",
    });
  } catch (err) {
    console.error("Error fetching left students:", err.message);
    return res.status(500).json({ success: false, message: "Server error fetching left students" });
  }
};
