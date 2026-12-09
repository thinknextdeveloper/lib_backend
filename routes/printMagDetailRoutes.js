const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintMagDetail } = require("../controllers/printMagDetailController");

router.get("/", auth, getPrintMagDetail);

module.exports = router;
