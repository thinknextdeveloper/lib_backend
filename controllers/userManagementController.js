const crypto = require("crypto");
const { withRetry } = require("../config/db");

const APPLICATION_NAME = "Library";
const APPLICATION_TYPE = "Windows";

// builds "@p0,@p1,..." and registers the inputs on the request
const inList = (request, values, prefix) =>
  values
    .map((v, i) => {
      request.input(`${prefix}${i}`, v);
      return `@${prefix}${i}`;
    })
    .join(",");

// Legacy GetAssignedCollegeName1(): colleges the logged-in user has rights to
async function getAssignedColleges(pool, user) {
  const r = await pool
    .request()
    .input("userName", String(user.userName))
    .input("app", APPLICATION_NAME)
    .query(`
      SELECT DISTINCT CollegeName
      FROM dbo.UserMaster
      WHERE UserName = @userName AND ApplicationName = @app AND CollegeName IS NOT NULL
    `);
  const list = r.recordset.map((x) => x.CollegeName);
  return list.length ? list : user.collegeName ? [user.collegeName] : [];
}

// Legacy ShowUserDetail()
async function getUserRows(pool, idNo, colleges) {
  if (!colleges.length) return [];
  const request = pool
    .request()
    .input("userName", String(idNo))
    .input("app", APPLICATION_NAME)
    .input("type", APPLICATION_TYPE);
  const inClauseSql = inList(request, colleges, "c");
  const r = await request.query(`
    SELECT UserName, Password, LoginType, ApplicationType, ApplicationName, CollegeName
    FROM dbo.UserMaster
    WHERE UserName = @userName
      AND ApplicationType = @type
      AND ApplicationName = @app
      AND CollegeName IN (${inClauseSql})
    ORDER BY CollegeName
  `);
  return r.recordset;
}

const validId = (v) => /^\d{6}$/.test(String(v || "").trim());

// GET /api/user-management/login-types
exports.getLoginTypes = async (req, res) => {
  try {
    const r = await withRetry((pool) =>
      pool.request().query(`
        SELECT DISTINCT LoginType
        FROM dbo.MasterLoginType
        WHERE LoginType NOT IN ('Student', 'Parents') AND LoginType IS NOT NULL
        ORDER BY LoginType
      `)
    );
    res.json({ data: r.recordset.map((x) => x.LoginType) });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/user-management/staff/:idNo
exports.findStaff = async (req, res) => {
  try {
    const idNo = String(req.params.idNo || "").trim();
    if (!idNo) return res.status(400).json({ message: "Please specify ID No." });
    if (!validId(idNo)) return res.status(400).json({ message: "Please specify valid ID No." });

    const data = await withRetry(async (pool) => {
      const s = await pool
        .request()
        .input("idNo", idNo)
        .query(`
          SELECT CollegeName, IDNo, Name, FatherName, Department, Designation, Snap
          FROM dbo.Staff
          WHERE IDNo = @idNo
          ORDER BY IDNo
        `);

      if (!s.recordset.length) return { status: 404, message: "Sorry no record found" };
      const row = s.recordset[0];

      const assigned = await getAssignedColleges(pool, req.user);

      // Legacy EntryAlreadyExist(): staff's college must be in the user's rights
      if (!assigned.includes(row.CollegeName)) {
        return { status: 403, message: "This ID No does not belongs to your rights" };
      }

      // legacy: assign list only shows the user's own colleges (from MasterCourse)
      const cr = pool.request();
      const inSql = inList(cr, assigned, "c");
      const colleges = await cr.query(`
        SELECT DISTINCT CollegeName FROM dbo.MasterCourse
        WHERE CollegeName IN (${inSql}) ORDER BY CollegeName
      `);

      const users = await getUserRows(pool, row.IDNo, assigned);

      return {
        status: 200,
        data: {
          staff: {
            collegeName: row.CollegeName ?? "",
            idNo: String(row.IDNo ?? ""),
            name: row.Name ?? "",
            fatherName: row.FatherName ?? "",
            department: row.Department ?? "",
            designation: row.Designation ?? "",
          },
          photo: row.Snap
            ? `data:image/jpeg;base64,${Buffer.from(row.Snap).toString("base64")}`
            : null,
          colleges: colleges.recordset.map((c) => c.CollegeName).filter(Boolean),
          users,
        },
      };
    });

    if (data.status !== 200) return res.status(data.status).json({ message: data.message });
    res.json({ data: data.data });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/user-management/generate   body: { idNo, loginType, colleges: string[] }
exports.generatePassword = async (req, res) => {
  try {
    const idNo = String(req.body.idNo || "").trim();
    const loginType = String(req.body.loginType || "").trim();
    const colleges = Array.isArray(req.body.colleges)
      ? [...new Set(req.body.colleges.map((c) => String(c).trim()).filter(Boolean))]
      : [];

    if (!idNo) return res.status(400).json({ message: "Please specify ID No." });
    if (!validId(idNo)) return res.status(400).json({ message: "Please specify valid ID No." });
    if (!loginType) return res.status(400).json({ message: "Please specify Login Type" });
    if (!colleges.length) return res.status(400).json({ message: "Please specify College Name" });

    const out = await withRetry(async (pool) => {
      const assigned = await getAssignedColleges(pool, req.user);
      if (colleges.some((c) => !assigned.includes(c))) {
        return { status: 403, message: "College not in your rights" };
      }

      // legacy: stop if a password already exists for any selected college
      for (const college of colleges) {
        const ex = await pool
          .request()
          .input("userName", idNo)
          .input("college", college)
          .input("loginType", loginType)
          .input("app", APPLICATION_NAME)
          .input("type", APPLICATION_TYPE)
          .query(`
            SELECT Password FROM dbo.UserMaster
            WHERE UserName = @userName AND CollegeName = @college AND LoginType = @loginType
              AND ApplicationType = @type AND ApplicationName = @app
          `);
        if (ex.recordset.length && ex.recordset[0].Password != null) {
          return {
            status: 409,
            message: `Password has been already generated for College '${college}'`,
            users: await getUserRows(pool, idNo, assigned),
          };
        }
      }

      // same 8-char password for every selected college (as in legacy)
      const password = crypto.randomBytes(4).toString("hex");

      const tx = pool.transaction();
      await tx.begin();
      try {
        for (const college of colleges) {
          await tx
            .request()
            .input("UserName", idNo)
            .input("Password", password)
            .input("LoginType", loginType)
            .input("ApplicationType", APPLICATION_TYPE)
            .input("ApplicationName", APPLICATION_NAME)
            .input("CollegeName", college)
            .query(`
              INSERT INTO dbo.UserMaster
                (UserName, Password, LoginType, ApplicationType, ApplicationName, CollegeName)
              VALUES
                (@UserName, @Password, @LoginType, @ApplicationType, @ApplicationName, @CollegeName)
            `);
        }
        await tx.commit();
      } catch (e) {
        await tx.rollback();
        throw e;
      }

      return { status: 200, users: await getUserRows(pool, idNo, assigned) };
    });

    if (out.status !== 200) {
      return res
        .status(out.status)
        .json({ message: out.message, data: { users: out.users ?? [] } });
    }
    res.json({ message: "Password generated successfully", data: { users: out.users } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};