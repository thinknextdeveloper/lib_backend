const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getUserIds,
  getTransactionDetails,
} = require("../controllers/transactionDetailController");

router.get("/users", auth, getUserIds);
router.post("/search", auth, getTransactionDetails);

module.exports = router;
