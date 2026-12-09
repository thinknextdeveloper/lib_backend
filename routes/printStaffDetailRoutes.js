const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintStaffDetail } = require("../controllers/printStaffDetailController");

router.get("/", auth, getPrintStaffDetail);

module.exports = router;
