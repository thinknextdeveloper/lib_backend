const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getTitleSuggestions,
  searchByTitle,
} = require("../controllers/searchTitleController");

router.get("/suggestions", auth, getTitleSuggestions);
router.get("/", auth, searchByTitle);

module.exports = router;
