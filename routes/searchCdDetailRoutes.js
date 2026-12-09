const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getLookups,
  searchCdDetail,
} = require("../controllers/searchCdDetailController");

router.get("/lookups", auth, getLookups);
router.get("/", auth, searchCdDetail);

module.exports = router;
