const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getPeriodicities,
  getSMagStock,
} = require("../controllers/printSMagStockController");

router.get("/periodicities", auth, getPeriodicities);
router.get("/", auth, getSMagStock);

module.exports = router;
