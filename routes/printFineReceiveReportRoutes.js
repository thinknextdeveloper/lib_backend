const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getCourses,
  getBatches,
  getPrintFineReceiveReport,
} = require("../controllers/printFineReceiveReportController");

router.get("/courses", auth, getCourses);
router.get("/batches", auth, getBatches);
router.get("/", auth, getPrintFineReceiveReport);

module.exports = router;
