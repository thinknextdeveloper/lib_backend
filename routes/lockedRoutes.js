const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  listLockedAccounts,
  lookupPersonById,
  lockAccount,
  unlockAccount,
} = require("../controllers/lockedController");

router.get("/", auth, listLockedAccounts);
router.get("/lookup", auth, lookupPersonById);
router.post("/lock", auth, lockAccount);
router.post("/unlock", auth, unlockAccount);

module.exports = router;
