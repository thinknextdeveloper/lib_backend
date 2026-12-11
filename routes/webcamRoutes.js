const router = require("express").Router();
const auth = require("../middleware/auth");
const { lookup, savePhoto, getCard } = require("../controllers/webcamController");

router.get("/lookup/:idNo", auth, lookup);
router.post("/photo", auth, savePhoto);
router.get("/card/:idNo", auth, getCard);

module.exports = router;