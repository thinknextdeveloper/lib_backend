const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintCdsReport } = require("../controllers/printCdsReportController");

router.get("/", auth, getPrintCdsReport);

module.exports = router;
