const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  showPendingFines,
  transferFines,
} = require("../controllers/settingNoDueFineUpdateController");

router.post("/show", auth, showPendingFines);
router.post("/transfer", auth, transferFines);

module.exports = router;
