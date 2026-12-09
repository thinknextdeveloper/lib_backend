const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintStockCd } = require("../controllers/printStockCdController");

router.get("/", auth, getPrintStockCd);

module.exports = router;
