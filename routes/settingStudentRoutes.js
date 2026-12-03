const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  listStudents,
  exportStudents,
  addStudent,
  updateStudentRow,
} = require("../controllers/settingStudentController");

router.get("/", auth, listStudents);
router.get("/export", auth, exportStudents);
router.post("/", auth, addStudent);
router.put("/", auth, updateStudentRow);

module.exports = router;
