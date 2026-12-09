const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintNewsPaper } = require("../controllers/printNewsPaperController");

router.get("/", auth, getPrintNewsPaper);

module.exports = router;
