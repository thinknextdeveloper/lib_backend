const router = require("express").Router();
const auth = require("../middleware/auth");
const { getLibrarySecurityReport } = require("../controllers/librarySecurityReportController");

router.get("/", auth, getLibrarySecurityReport);

module.exports = router;
