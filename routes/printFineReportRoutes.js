const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintFineReport } = require("../controllers/printFineReportController");

router.get("/", auth, getPrintFineReport);

module.exports = router;
