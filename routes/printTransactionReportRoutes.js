const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getPrintTransactionReport,
} = require("../controllers/printTransactionReportController");

router.get("/", auth, getPrintTransactionReport);

module.exports = router;
