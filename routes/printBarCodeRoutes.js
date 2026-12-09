const router = require("express").Router();
const auth = require("../middleware/auth");
const { getBarcodes } = require("../controllers/printBarCodeController");

router.post("/", auth, getBarcodes);

module.exports = router;
