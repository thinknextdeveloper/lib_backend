const router = require("express").Router();
const auth = require("../middleware/auth");
const { searchIssueDates } = require("../controllers/searchIssueDatesController");

router.get("/", auth, searchIssueDates);

module.exports = router;
