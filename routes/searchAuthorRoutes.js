const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getAuthorSuggestions,
  searchByAuthor,
} = require("../controllers/searchAuthorController");

router.get("/suggestions", auth, getAuthorSuggestions);
router.get("/", auth, searchByAuthor);

module.exports = router;
