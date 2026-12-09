const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getCourses,
  getBatches,
  getPrintReportStudent,
} = require("../controllers/printReportStudentController");

router.get("/courses", auth, getCourses);
router.get("/batches", auth, getBatches);
router.get("/", auth, getPrintReportStudent);

module.exports = router;
