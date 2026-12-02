const { withRetry } = require("../config/db");

const PERSON_TYPES = ["Student", "Staff"];

// GET /api/settings/issue-limit/colleges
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
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/settings/issue-limit?college=ABC&personType=Student
exports.getIssueLimit = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    const personType = String(req.query.personType || "").trim();

    if (!college) return res.status(400).json({ message: "Select College" });
    if (!PERSON_TYPES.includes(personType)) {
      return res.status(400).json({ message: "Select Person Type" });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", college)
        .input("PersonType", personType)
        .query(`
          SELECT IssueLimit
          FROM dbo.MasterIssueLimit
          WHERE CollegeName = @CollegeName AND PersonType = @PersonType
        `)
    );

    const row = result.recordset[0];
    res.json({
      data: { exists: !!row, issueLimit: row ? String(row.IssueLimit ?? "") : "" },
    });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/settings/issue-limit   body: { college, personType, issueLimit }
exports.saveIssueLimit = async (req, res) => {
  try {
    const college = String(req.body.college || "").trim();
    const personType = String(req.body.personType || "").trim();
    const limit = String(req.body.issueLimit ?? "").trim();

    if (!college) return res.status(400).json({ message: "Select College" });
    if (!PERSON_TYPES.includes(personType)) {
      return res.status(400).json({ message: "Select Person Type" });
    }
    if (!limit) return res.status(400).json({ message: "Enter Issue Limit" });
    if (!/^\d+$/.test(limit)) {
      return res.status(400).json({ message: "Issue Limit must be a number" });
    }

    const action = await withRetry(async (pool) => {
      const exists = await pool
        .request()
        .input("CollegeName", college)
        .input("PersonType", personType)
        .query(`
          SELECT 1 AS x FROM dbo.MasterIssueLimit
          WHERE CollegeName = @CollegeName AND PersonType = @PersonType
        `);

      if (exists.recordset.length) {
        await pool
          .request()
          .input("CollegeName", college)
          .input("PersonType", personType)
          .input("IssueLimit", limit)
          .query(`
            UPDATE dbo.MasterIssueLimit
            SET IssueLimit = @IssueLimit
            WHERE CollegeName = @CollegeName AND PersonType = @PersonType
          `);
        return "updated";
      }

      await pool
        .request()
        .input("CollegeName", college)
        .input("PersonType", personType)
        .input("IssueLimit", limit)
        .query(`
          INSERT INTO dbo.MasterIssueLimit (CollegeName, PersonType, IssueLimit)
          VALUES (@CollegeName, @PersonType, @IssueLimit)
        `);
      return "added";
    });

    res.json({
      message: action === "added" ? "Added Successfully" : "Updated Successfully",
      data: { action },
    });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};