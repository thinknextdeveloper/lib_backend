const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getPeriodicalMagStock,
} = require("../controllers/printPeriodicalMagStockController");

router.get("/", auth, getPeriodicalMagStock);

module.exports = router;
