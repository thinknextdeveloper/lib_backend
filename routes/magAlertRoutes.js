const router = require("express").Router();
const auth = require("../middleware/auth");
const { getMagAlerts } = require("../controllers/magAlertController");

router.get("/", auth, getMagAlerts);

module.exports = router;
