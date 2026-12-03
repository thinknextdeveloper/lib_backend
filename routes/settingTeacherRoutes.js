const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  listTeachers,
  addTeacher,
  updateTeacherRow,
} = require("../controllers/settingTeacherController");

router.get("/", auth, listTeachers);
router.post("/", auth, addTeacher);
router.put("/", auth, updateTeacherRow);

module.exports = router;
