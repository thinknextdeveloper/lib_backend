const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getCategories,
  getCategoryReport,
} = require("../controllers/printCategoryReportController");

router.get("/categories", auth, getCategories);
router.get("/", auth, getCategoryReport);

module.exports = router;
