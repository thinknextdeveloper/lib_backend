const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getAllUsersFineReceiveReport,
} = require("../controllers/allUsersFineReceiveReportController");

router.get("/", auth, getAllUsersFineReceiveReport);

module.exports = router;
