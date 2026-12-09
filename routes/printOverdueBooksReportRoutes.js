const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintOverdueBooksReport } = require("../controllers/printOverdueBooksReportController");

router.get("/", auth, getPrintOverdueBooksReport);

module.exports = router;
