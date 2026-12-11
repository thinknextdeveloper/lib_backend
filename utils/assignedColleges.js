const APPLICATION_NAME = "Library";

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

module.exports = { getAssignedColleges };