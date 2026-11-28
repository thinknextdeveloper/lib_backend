const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getPublisherSuggestions,
  searchByPublisher,
} = require("../controllers/searchPublisherController");

router.get("/suggestions", auth, getPublisherSuggestions);
router.get("/", auth, searchByPublisher);

module.exports = router;
