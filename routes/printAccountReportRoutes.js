const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintAccountReport } = require("../controllers/printAccountReportController");

router.get("/", auth, getPrintAccountReport);

module.exports = router;
