const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintStockRegister } = require("../controllers/printStockRegisterController");

router.get("/", auth, getPrintStockRegister);

module.exports = router;
