const { withRetry } = require("../config/db");

// GET /api/settings/fine/colleges
exports.getColleges = async (req, res) => {
  try {
    const result = await withRetry((pool) =>
      pool.request().query(`
        SELECT DISTINCT CollegeName
        FROM dbo.MasterCourse
        WHERE CollegeName IS NOT NULL
        ORDER BY CollegeName
      `)
    );
    res.json({ data: result.recordset.map((r) => r.CollegeName) });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/settings/fine?college=ABC
exports.getFine = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    if (!college) return res.status(400).json({ message: "Select College" });

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", college)
        .query(`SELECT FinePerDay FROM dbo.MasterFine WHERE CollegeName = @CollegeName`)
    );

    const row = result.recordset[0];
    res.json({
      data: { exists: !!row, finePerDay: row ? String(row.FinePerDay ?? "") : "" },
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/settings/fine   body: { college, finePerDay }
exports.saveFine = async (req, res) => {
  try {
    const college = String(req.body.college || "").trim();
    const fine = String(req.body.finePerDay ?? "").trim();

    if (!college) return res.status(400).json({ message: "Select College" });
    if (!fine) return res.status(400).json({ message: "Enter Fine" });
    if (!/^\d+$/.test(fine)) {
      return res.status(400).json({ message: "Fine must be a number" });
    }

    const result = await withRetry(async (pool) => {
      const exists = await pool
        .request()
        .input("CollegeName", college)
        .query(`SELECT 1 AS x FROM dbo.MasterFine WHERE CollegeName = @CollegeName`);

      if (exists.recordset.length) {
        await pool
          .request()
          .input("CollegeName", college)
          .input("FinePerDay", fine)
          .query(`UPDATE dbo.MasterFine SET FinePerDay = @FinePerDay WHERE CollegeName = @CollegeName`);
        return "updated";
      }

      await pool
        .request()
        .input("CollegeName", college)
        .input("FinePerDay", fine)
        .query(`INSERT INTO dbo.MasterFine (CollegeName, FinePerDay) VALUES (@CollegeName, @FinePerDay)`);
      return "added";
    });

    res.json({
      message: result === "added" ? "Added Successfully" : "Updated Successfully",
      data: { action: result },
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ message: "Server error" });
  }
};