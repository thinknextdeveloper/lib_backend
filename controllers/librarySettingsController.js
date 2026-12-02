const { withRetry } = require("../config/db");

const PERSON_TYPES = ["Student", "Staff"];

// GET /api/settings/library-settings/colleges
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

// GET /api/settings/library-settings?college=ABC&personType=Student
exports.getSetting = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    const personType = String(req.query.personType || "").trim();

    if (!college) return res.status(400).json({ message: "Select College Name." });
    if (!PERSON_TYPES.includes(personType)) {
      return res.status(400).json({ message: "Select Person Type" });
    }

    const result = await withRetry((pool) =>
      pool
        .request()
        .input("CollegeName", college)
        .input("PersonType", personType)
        .query(`
          SELECT Fine, IssueLimit, IssueCriteria, ReferenceCriteria
          FROM dbo.MasterLibSetting
          WHERE CollegeName = @CollegeName AND PersonType = @PersonType
        `)
    );

    const row = result.recordset[0];
    if (!row) return res.json({ data: { exists: false } });

    const toBool = (v) => (v === null || v === undefined ? null : !!v);

    res.json({
      data: {
        exists: true,
        fine: String(row.Fine ?? ""),
        issueLimit: String(row.IssueLimit ?? ""),
        issuePrompt: toBool(row.IssueCriteria), // true = Prompt, false = Never
        referencePrompt: toBool(row.ReferenceCriteria),
      },
    });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/settings/library-settings
// body: { college, personType, fine, issueLimit, referencePrompt, issuePrompt }
exports.saveSetting = async (req, res) => {
  try {
    const college = String(req.body.college || "").trim();
    const personType = String(req.body.personType || "").trim();
    const fine = String(req.body.fine ?? "").trim();
    const issueLimit = String(req.body.issueLimit ?? "").trim();
    const { referencePrompt, issuePrompt } = req.body;

    if (!college) return res.status(400).json({ message: "Select College Name." });
    if (!fine) return res.status(400).json({ message: "Enter Fine." });
    if (!issueLimit) {
      return res.status(400).json({ message: "Enter Issue Books Limit to Student/Staff." });
    }
    if (typeof referencePrompt !== "boolean") {
      return res.status(400).json({ message: "Choose one option from Reference Book Message" });
    }
    if (typeof issuePrompt !== "boolean") {
      return res
        .status(400)
        .json({ message: "Choose one option from Book Issue Limit Crosse Message" });
    }
    if (!PERSON_TYPES.includes(personType)) {
      return res.status(400).json({ message: "Select Person Type" });
    }
    if (!/^\d+$/.test(fine) || !/^\d+$/.test(issueLimit)) {
      return res.status(400).json({ message: "Fine and Issue Limit must be numbers" });
    }

    await withRetry(async (pool) => {
      const tx = pool.transaction();
      await tx.begin();
      try {
        await tx
          .request()
          .input("CollegeName", college)
          .input("PersonType", personType)
          .query(`
            DELETE FROM dbo.MasterLibSetting
            WHERE CollegeName = @CollegeName AND PersonType = @PersonType
          `);

        await tx
          .request()
          .input("CollegeName", college)
          .input("PersonType", personType)
          .input("Fine", fine)
          .input("IssueLimit", issueLimit)
          .input("ReferenceCriteria", referencePrompt)
          .input("IssueCriteria", issuePrompt)
          .query(`
            INSERT INTO dbo.MasterLibSetting
              (CollegeName, PersonType, Fine, IssueLimit, ReferenceCriteria, IssueCriteria)
            VALUES
              (@CollegeName, @PersonType, @Fine, @IssueLimit, @ReferenceCriteria, @IssueCriteria)
          `);
        await tx.commit();
      } catch (e) {
        await tx.rollback();
        throw e;
      }
    });

    res.json({ message: "Saved Successfully" });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};