const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  listCdStock,
  exportCdStock,
  updateCdStockRow,
} = require("../controllers/cdStockUpdateController");

router.get("/", auth, listCdStock);
router.get("/export", auth, exportCdStock);
router.put("/", auth, updateCdStockRow);

module.exports = router;
