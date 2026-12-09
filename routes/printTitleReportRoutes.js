const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintTitleReport } = require("../controllers/printTitleReportController");

router.get("/", auth, getPrintTitleReport);

module.exports = router;
