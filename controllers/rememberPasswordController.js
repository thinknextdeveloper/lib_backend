const { withRetry } = require("../config/db");

const APPLICATION_NAME = "Library";
const APPLICATION_TYPE = "Windows";
const OPTIONS = ["Yes", "No"];

// binds the logged-in user's own Library row(s), taken from the JWT
function userRowWhere(request, user) {
  request
    .input("userName", String(user.userName || ""))
    .input("loginType", String(user.loginType || ""))
    .input("type", APPLICATION_TYPE)
    .input("app", APPLICATION_NAME);

  let where = `
    UserName = @userName AND LoginType = @loginType
    AND ApplicationType = @type AND ApplicationName = @app
  `;
  if (user.collegeName) {
    request.input("college", String(user.collegeName));
    where += ` AND CollegeName = @college`;
  }
  return where;
}

// GET /api/user/remember-password
exports.getRememberPassword = async (req, res) => {
  try {
    const row = await withRetry(async (pool) => {
      const request = pool.request();
      const where = userRowWhere(request, req.user);
      const r = await request.query(`
        SELECT TOP (1) RememberPSW
        FROM dbo.UserMaster
        WHERE ${where}
        ORDER BY CASE WHEN RememberPSW IS NULL OR RememberPSW = '' THEN 1 ELSE 0 END
      `);
      return r.recordset[0];
    });

    // empty => the dropdown shows "Select"
    res.json({ data: { value: row ? String(row.RememberPSW ?? "").trim() : "" } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/user/remember-password   body: { value: "Yes" | "No" }
exports.saveRememberPassword = async (req, res) => {
  try {
    const value = String(req.body.value || "").trim();
    if (!value) return res.status(400).json({ message: "Select Remember Password" });
    if (!OPTIONS.includes(value)) {
      return res.status(400).json({ message: "Select Remember Password" });
    }

    const affected = await withRetry(async (pool) => {
      const request = pool.request().input("RememberPSW", value);
      const where = userRowWhere(request, req.user);
      const r = await request.query(`
        UPDATE dbo.UserMaster SET RememberPSW = @RememberPSW WHERE ${where}
      `);
      return r.rowsAffected?.[0] ?? 0;
    });

    if (!affected) return res.status(404).json({ message: "User not found" });
    res.json({ message: "Saved Successfully", data: { value } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};