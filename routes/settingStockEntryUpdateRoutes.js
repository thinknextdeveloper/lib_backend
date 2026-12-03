const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  searchStockEntry,
  updateStockEntry,
  deleteStockEntry,
} = require("../controllers/settingStockEntryUpdateController");

router.get("/", auth, searchStockEntry);
router.put("/", auth, updateStockEntry);
router.delete("/", auth, deleteStockEntry);

module.exports = router;
