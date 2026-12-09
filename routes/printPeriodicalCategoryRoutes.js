const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getCategories,
  getPeriodicalCategoryReport,
} = require("../controllers/printPeriodicalCategoryController");

router.get("/categories", auth, getCategories);
router.get("/", auth, getPeriodicalCategoryReport);

module.exports = router;
