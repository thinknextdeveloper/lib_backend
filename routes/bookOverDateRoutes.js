const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getBookOverDate,
  sendOverdueSms,
} = require("../controllers/bookOverDateController");

router.get("/", auth, getBookOverDate);
router.post("/send", auth, sendOverdueSms);

module.exports = router;
