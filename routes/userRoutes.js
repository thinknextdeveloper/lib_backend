const router = require("express").Router();
const auth = require("../middleware/auth");
const { login, refreshToken, me } = require("../controllers/userController");
const { changePassword } = require("../controllers/changePasswordController");
const {
  getRememberPassword,
  saveRememberPassword,
} = require("../controllers/rememberPasswordController");

router.post("/login", login);
router.post("/refresh-token", refreshToken);
router.get("/me", auth, me);

router.post("/change-password", auth, changePassword);


router.get("/remember-password", auth, getRememberPassword);
router.post("/remember-password", auth, saveRememberPassword);

module.exports = router;