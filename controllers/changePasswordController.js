const { withRetry } = require("../config/db");

const APPLICATION_NAME = "Library";
const APPLICATION_TYPE = "Windows";

// POST /api/user/change-password
// body: { userId?, oldPassword?, newPassword, confirmPassword }
exports.changePassword = async (req, res) => {
  try {
    const loginType = String(req.user?.loginType || "").trim();
    const isAdmin = loginType.toLowerCase() === "admin";

    // Admin may change any user; everyone else only their own account
    const userId = isAdmin
      ? String(req.body.userId || "").trim()
      : String(req.user?.userName || "").trim();

    const oldPassword = String(req.body.oldPassword ?? "");
    const newPassword = String(req.body.newPassword ?? "");
    const confirmPassword = String(req.body.confirmPassword ?? "");

    if (!userId) return res.status(400).json({ message: "Invalid User ID" });
    if (!isAdmin && !oldPassword) {
      return res.status(400).json({ message: "Please specify Old Password" });
    }
    if (!newPassword) return res.status(400).json({ message: "Please specify New Password" });
    if (!confirmPassword) {
      return res.status(400).json({ message: "Please specify Confirm Password" });
    }
    if (newPassword !== confirmPassword) {
      return res
        .status(400)
        .json({ message: "'New Password' and 'Confirm New Password' does not match." });
    }
    // login compares the stored value trimmed, so surrounding spaces would lock the user out
    if (newPassword !== newPassword.trim()) {
      return res
        .status(400)
        .json({ message: "Password cannot start or end with a space" });
    }

    const out = await withRetry(async (pool) => {
      if (!isAdmin) {
        const r = await pool
          .request()
          .input("userId", userId)
          .input("loginType", loginType)
          .input("type", APPLICATION_TYPE)
          .input("app", APPLICATION_NAME)
          .query(`
            SELECT Password FROM dbo.UserMaster
            WHERE UserName = @userId AND LoginType = @loginType
              AND ApplicationType = @type AND ApplicationName = @app
          `);

        // exact, case-sensitive compare (SQL Server's default collation is case-insensitive)
        const ok = r.recordset.some(
          (row) => String(row.Password ?? "").trim() === oldPassword
        );
        if (!ok) return { status: 400, message: "Invalid Old Password" };
      }

      const upd = await pool
        .request()
        .input("Password", newPassword)
        .input("UserName", userId)
        .input("type", APPLICATION_TYPE)
        .input("app", APPLICATION_NAME)
        .query(`
          UPDATE dbo.UserMaster
          SET Password = @Password
          WHERE UserName = @UserName AND ApplicationType = @type AND ApplicationName = @app
        `);

      if (!upd.rowsAffected || !upd.rowsAffected[0]) {
        return { status: 404, message: "Invalid User ID" };
      }
      return { status: 200 };
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({ message: "Password has been changed successfully" });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};