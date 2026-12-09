const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getCategories,
  getPrintingReferenceBooks,
} = require("../controllers/printingReferenceBooksController");

router.get("/categories", auth, getCategories);
router.get("/", auth, getPrintingReferenceBooks);

module.exports = router;
