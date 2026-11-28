const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getCourses,
  getBatches,
  getLeftStudents,
} = require("../controllers/leftStudentController");

router.get("/courses", auth, getCourses);
router.get("/batches", auth, getBatches);
router.get("/search", auth, getLeftStudents);

module.exports = router;
