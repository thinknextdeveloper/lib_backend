const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  listStockToDelete,
  deleteStockRecords,
} = require("../controllers/deleteStockRegisterController");

router.get("/", auth, listStockToDelete);
router.post("/delete", auth, deleteStockRecords);

module.exports = router;
