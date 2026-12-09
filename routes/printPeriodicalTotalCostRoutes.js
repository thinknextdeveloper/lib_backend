const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getPeriodicalTotalCost,
} = require("../controllers/printPeriodicalTotalCostController");

router.get("/", auth, getPeriodicalTotalCost);

module.exports = router;
