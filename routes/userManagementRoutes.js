const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getLoginTypes,
  findStaff,
  generatePassword,
} = require("../controllers/userManagementController");

router.get("/login-types", auth, getLoginTypes);
router.get("/staff/:idNo", auth, findStaff);
router.post("/generate", auth, generatePassword);

module.exports = router;