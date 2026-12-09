const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintPublisherReport } = require("../controllers/printPublisherReportController");

router.get("/", auth, getPrintPublisherReport);

module.exports = router;
