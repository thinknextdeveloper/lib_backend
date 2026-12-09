const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPendingFineReport } = require("../controllers/pendingFineReportController");

router.get("/", auth, getPendingFineReport);

module.exports = router;
