const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  listStockRegister,
  exportStockRegister,
  updateStockRegisterRow,
  deleteStockRegisterRow,
} = require("../controllers/settingStockRegisterUpdateController");

router.get("/", auth, listStockRegister);
router.get("/export", auth, exportStockRegister);
router.put("/", auth, updateStockRegisterRow);
router.delete("/", auth, deleteStockRegisterRow);

module.exports = router;
