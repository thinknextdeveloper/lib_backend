const { withRetry, sql } = require("../config/db");

const INT_RE = /^\d+$/;

// GET /api/locked?page=1&pageSize=100
exports.listLockedAccounts = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
    const pageSize = Math.min(500, Math.max(1, parseInt(String(req.query.pageSize || "100"), 10) || 100));
    const offset = (page - 1) * pageSize;

    const result = await withRetry(async (pool) => {
      const countRes = await pool.request().query(`
        SELECT COUNT(*) AS total
        FROM dbo.LockAccount
        WHERE Locked = 'Yes'
          AND ApplicationType = 'Window'
          AND ApplicationName = 'Library'
      `);
      const totalRecords = Number(countRes.recordset?.[0]?.total || 0);

      if (totalRecords === 0) {
        return { totalRecords: 0, rows: [] };
      }

      const dataRes = await pool
        .request()
        .input("Offset", sql.Int, offset)
        .input("PageSize", sql.Int, pageSize)
        .query(`
          SELECT
            CONVERT(varchar(20), DateEntry, 103) + ' ' + LTRIM(RIGHT(CONVERT(varchar(20), DateEntry, 100), 7)) AS DateEntry,
            IDNo,
            Name,
            Locked,
            UserId AS UserID
          FROM dbo.LockAccount
          WHERE Locked = 'Yes'
            AND ApplicationType = 'Window'
            AND ApplicationName = 'Library'
          ORDER BY DateEntry DESC, IDNo ASC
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
    });
  } catch (err) {
    console.error("Error loading locked accounts:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading locked accounts" });
  }
};

// GET /api/locked/lookup?idNo=...
exports.lookupPersonById = async (req, res) => {
  try {
    const idNo = String(req.query.idNo || "").trim();

    if (!idNo || !INT_RE.test(idNo) || (idNo.length !== 6 && idNo.length !== 10)) {
      return res.status(400).json({ success: false, message: "Invalid ID No." });
    }

    const personType = idNo.length === 6 ? "Staff" : "Student";

    const person = await withRetry(async (pool) => {
      if (personType === "Staff") {
        const q = await pool
          .request()
          .input("IDNo", sql.BigInt, idNo)
          .query(`
            SELECT TOP 1
              CollegeName,
              Name,
              Designation,
              Department
            FROM dbo.Staff
            WHERE IDNo = @IDNo
          `);
        const row = q.recordset?.[0];
        if (!row) return null;
        return {
          personType: "Staff",
          idNo,
          name: row.Name || "",
          collegeName: row.CollegeName || "",
          courseOrDesignation: row.Designation || "",
          batchOrDepartment: row.Department || "",
        };
      }

      const q = await pool
        .request()
        .input("IDNo", sql.BigInt, idNo)
        .query(`
          SELECT TOP 1
            CollegeName,
            StudentName,
            Course,
            Batch
          FROM dbo.Admissions
          WHERE IDNo = @IDNo
        `);
      const row = q.recordset?.[0];
      if (!row) return null;
      return {
        personType: "Student",
        idNo,
        name: row.StudentName || "",
        collegeName: row.CollegeName || "",
        courseOrDesignation: row.Course || "",
        batchOrDepartment: row.Batch != null ? String(row.Batch) : "",
      };
    });

    if (!person) {
      return res.status(404).json({
        success: false,
        personType,
        message: `No ${personType} record found for ID No. ${idNo}`,
      });
    }

    return res.json({ success: true, data: person });
  } catch (err) {
    console.error("Error looking up IDNo for lock account:", err.message);
    return res.status(500).json({ success: false, message: "Server error looking up ID No." });
  }
};

// POST /api/locked/lock
exports.lockAccount = async (req, res) => {
  try {
    const idNo = String(req.body?.idNo ?? "").trim();
    const name = String(req.body?.name ?? "").trim();

    if (!name) {
      return res.status(400).json({ success: false, message: "Zero 'Name' Length is not allowed" });
    }
    if (!idNo || !INT_RE.test(idNo)) {
      return res.status(400).json({ success: false, message: "Invalid ID No." });
    }

    const userNameStr = String(req.user?.userName || "").trim();
    const userIdVal = INT_RE.test(userNameStr) ? userNameStr : null;

    await withRetry(async (pool) => {
      const existsRes = await pool
        .request()
        .input("IDNo", sql.BigInt, idNo)
        .query(`
          SELECT TOP 1 IDNo
          FROM dbo.LockAccount
          WHERE IDNo = @IDNo
            AND ApplicationType = 'Window'
            AND ApplicationName = 'Library'
        `);

      if (existsRes.recordset?.length > 0 && existsRes.recordset[0].IDNo != null) {
        await pool
          .request()
          .input("IDNo", sql.BigInt, idNo)
          .input("Name", name)
          .query(`
            UPDATE dbo.LockAccount
            SET DateEntry = GETDATE(),
                Locked = 'Yes',
                Name = @Name
            WHERE ApplicationName = 'Library'
              AND ApplicationType = 'Window'
              AND IDNo = @IDNo
          `);
      } else {
        await pool
          .request()
          .input("IDNo", sql.BigInt, idNo)
          .input("Name", name)
          .input("UserId", sql.BigInt, userIdVal)
          .query(`
            INSERT INTO dbo.LockAccount
              (ApplicationName, ApplicationType, DateEntry, IDNo, Name, Locked, UserId)
            VALUES
              ('Library', 'Window', GETDATE(), @IDNo, @Name, 'Yes', @UserId)
          `);
      }
    });

    return res.json({ success: true, message: "Locked Successfully." });
  } catch (err) {
    console.error("Error locking account:", err.message);
    return res.status(500).json({ success: false, message: "Server error locking account" });
  }
};

// POST /api/locked/unlock
exports.unlockAccount = async (req, res) => {
  try {
    const idNo = String(req.body?.idNo ?? "").trim();
    const name = String(req.body?.name ?? "").trim();

    if (!name) {
      return res.status(400).json({ success: false, message: "Zero 'Name' Length is not allowed" });
    }
    if (!idNo || !INT_RE.test(idNo)) {
      return res.status(400).json({ success: false, message: "Invalid ID No." });
    }

    const updated = await withRetry(async (pool) => {
      const result = await pool
        .request()
        .input("IDNo", sql.BigInt, idNo)
        .input("Name", name)
        .query(`
          UPDATE dbo.LockAccount
          SET DateEntry = GETDATE(),
              Locked = 'No',
              Name = @Name
          WHERE ApplicationName = 'Library'
            AND ApplicationType = 'Window'
            AND IDNo = @IDNo
        `);
      return result.rowsAffected?.[0] || 0;
    });

    if (updated === 0) {
      return res.status(404).json({ success: false, message: "No lock record found for this ID No." });
    }

    return res.json({ success: true, message: "Unlocked Successfully." });
  } catch (err) {
    console.error("Error unlocking account:", err.message);
    return res.status(500).json({ success: false, message: "Server error unlocking account" });
  }
};
