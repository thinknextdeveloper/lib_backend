const { withRetry } = require("../config/db");

const APPLICATION_NAME = "Library";
const APPLICATION_TYPE = "Windows";
const NO_PASSWORD_MSG = "Password is not assigned to this 'ID No.' and 'Login Type'";

const validId = (v) => /^\d{6}$/.test(String(v || "").trim());

const toIntList = (arr) =>
  Array.isArray(arr)
    ? [...new Set(arr.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0))]
    : [];

const inList = (request, values, prefix) =>
  values
    .map((v, i) => {
      request.input(`${prefix}${i}`, v);
      return `@${prefix}${i}`;
    })
    .join(",");

// colleges the logged-in user has rights to (legacy EntryAlreadyExist / GetAssignedCollegeName1)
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

// staff lookup + "belongs to your rights" check
async function getStaffWithAccess(pool, user, idNo) {
  const s = await pool
    .request()
    .input("idNo", idNo)
    .query(`
      SELECT CollegeName, IDNo, Name, FatherName, Department, Designation, Snap
      FROM dbo.Staff
      WHERE IDNo = @idNo
      ORDER BY IDNo
    `);
  if (!s.recordset.length) return { error: { status: 404, message: "Sorry no record found" } };

  const row = s.recordset[0];
  const assigned = await getAssignedColleges(pool, user);
  if (!assigned.includes(row.CollegeName)) {
    return { error: { status: 403, message: "This ID No does not belong to your rights." } };
  }
  return { row };
}

async function hasPassword(pool, idNo, loginType) {
  const r = await pool
    .request()
    .input("userName", String(idNo))
    .input("loginType", loginType)
    .input("type", APPLICATION_TYPE)
    .input("app", APPLICATION_NAME)
    .query(`
      SELECT Password FROM dbo.UserMaster
      WHERE UserName = @userName AND LoginType = @loginType
        AND ApplicationType = @type AND ApplicationName = @app
    `);
  return r.recordset.length > 0;
}

// legacy ShowMenuDetail()
async function getMenu(pool) {
  const r = await pool
    .request()
    .input("app", APPLICATION_NAME)
    .query(`
      SELECT ID_ITEM AS id, [TEXT] AS text
      FROM dbo.LibMenuITEMS
      WHERE FUNC <> 'No' AND ApplicationName = @app
      ORDER BY ID_ITEM
    `);
  return r.recordset;
}

// legacy ShowAssignedMenu()
async function getAssignedItems(pool, idNo, loginType) {
  const r = await pool
    .request()
    .input("user", String(idNo))
    .input("loginType", loginType)
    .input("app", APPLICATION_NAME)
    .query(`
      SELECT p.ID_ITEM AS id, i.[TEXT] AS text
      FROM dbo.LibMenuPERMS p
      INNER JOIN dbo.LibMenuITEMS i
        ON p.ID_ITEM = i.ID_ITEM AND p.ApplicationName = i.ApplicationName
      WHERE i.ApplicationName = @app AND p.ID_USER = @user AND p.LoginType = @loginType
      ORDER BY p.ID_ITEM
    `);
  return r.recordset;
}

// GET /api/assign-rights/find/:idNo?loginType=Admin
exports.find = async (req, res) => {
  try {
    const idNo = String(req.params.idNo || "").trim();
    const loginType = String(req.query.loginType || "").trim();

    if (!idNo) return res.status(400).json({ message: "Please specify ID No." });
    if (!validId(idNo)) return res.status(400).json({ message: "Please specify valid ID No." });
    if (!loginType) return res.status(400).json({ message: "Please specify Login Type" });

    const out = await withRetry(async (pool) => {
      const { row, error } = await getStaffWithAccess(pool, req.user, idNo);
      if (error) return error;

      const canAssign = await hasPassword(pool, row.IDNo, loginType);
      const menu = canAssign ? await getMenu(pool) : [];
      const assigned = canAssign ? await getAssignedItems(pool, row.IDNo, loginType) : [];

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
          hasPassword: canAssign,
          menu,
          assigned,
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

// POST /api/assign-rights/remove   body: { idNo, loginType, itemIds?: number[], all?: boolean }
exports.remove = async (req, res) => {
  try {
    const idNo = String(req.body.idNo || "").trim();
    const loginType = String(req.body.loginType || "").trim();
    const all = req.body.all === true;
    const itemIds = toIntList(req.body.itemIds);

    if (!validId(idNo)) return res.status(400).json({ message: "Please specify valid ID No." });
    if (!loginType) return res.status(400).json({ message: "Please specify Login Type" });
    if (!all && !itemIds.length) return res.status(400).json({ message: "Select rights to remove" });

    const out = await withRetry(async (pool) => {
      const { row, error } = await getStaffWithAccess(pool, req.user, idNo);
      if (error) return error;
      if (!(await hasPassword(pool, row.IDNo, loginType))) {
        return { status: 400, message: NO_PASSWORD_MSG };
      }

      const request = pool
        .request()
        .input("user", String(row.IDNo))
        .input("loginType", loginType)
        .input("app", APPLICATION_NAME);

      let sqlText = `
        DELETE FROM dbo.LibMenuPERMS
        WHERE ApplicationName = @app AND ID_USER = @user AND LoginType = @loginType
      `;
      if (!all) sqlText += ` AND ID_ITEM IN (${inList(request, itemIds, "i")})`;
      await request.query(sqlText);

      return { status: 200, assigned: await getAssignedItems(pool, row.IDNo, loginType) };
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({ data: { assigned: out.assigned } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/assign-rights/submit   body: { idNo, loginType, itemIds: number[] }
exports.submit = async (req, res) => {
  try {
    const idNo = String(req.body.idNo || "").trim();
    const loginType = String(req.body.loginType || "").trim();
    const itemIds = toIntList(req.body.itemIds);

    if (!idNo) return res.status(400).json({ message: "Please specify ID No." });
    if (!validId(idNo)) return res.status(400).json({ message: "Please specify valid ID No." });
    if (!loginType) return res.status(400).json({ message: "Please specify Login Type" });
    if (!itemIds.length) return res.status(400).json({ message: "No Rights found to assigned." });

    const out = await withRetry(async (pool) => {
      const { row, error } = await getStaffWithAccess(pool, req.user, idNo);
      if (error) return error;
      if (!(await hasPassword(pool, row.IDNo, loginType))) {
        return { status: 400, message: NO_PASSWORD_MSG };
      }

      // only real menu items are allowed
      const menu = await getMenu(pool);
      const allowed = new Set(menu.map((m) => Number(m.id)));
      if (itemIds.some((id) => !allowed.has(id))) {
        return { status: 400, message: "Invalid menu item" };
      }

      const tx = pool.transaction();
      await tx.begin();
      try {
        await tx
          .request()
          .input("user", String(row.IDNo))
          .input("loginType", loginType)
          .input("app", APPLICATION_NAME)
          .query(`
            DELETE FROM dbo.LibMenuPERMS
            WHERE ID_USER = @user AND ApplicationName = @app AND LoginType = @loginType
          `);

        // legacy Module1.GenPermsID(): next PERM_ID = max + 1
        const m = await tx
          .request()
          .query(`SELECT ISNULL(MAX(PERM_ID), 0) AS m FROM dbo.LibMenuPERMS WITH (UPDLOCK, HOLDLOCK)`);
        let nextId = Number(m.recordset[0].m) + 1;

        for (const itemId of itemIds) {
          await tx
            .request()
            .input("PERM_ID", nextId++)
            .input("ID_USER", String(row.IDNo))
            .input("LoginType", loginType)
            .input("ID_ITEM", itemId)
            .input("app", APPLICATION_NAME)
            .query(`
              INSERT INTO dbo.LibMenuPERMS (PERM_ID, ID_USER, LoginType, ID_ITEM, ApplicationName)
              VALUES (@PERM_ID, @ID_USER, @LoginType, @ID_ITEM, @app)
            `);
        }
        await tx.commit();
      } catch (e) {
        await tx.rollback();
        throw e;
      }

      return { status: 200, assigned: await getAssignedItems(pool, row.IDNo, loginType) };
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({
      message: "Rights has been assigned successfully",
      data: { assigned: out.assigned },
    });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};