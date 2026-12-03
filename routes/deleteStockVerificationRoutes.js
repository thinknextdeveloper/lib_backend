const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  listStockVerificationToDelete,
  deleteStockVerificationRecords,
} = require("../controllers/deleteStockVerificationController");

router.get("/", auth, listStockVerificationToDelete);
router.post("/delete", auth, deleteStockVerificationRecords);

module.exports = router;
