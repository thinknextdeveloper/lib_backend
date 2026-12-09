const router = require("express").Router();
const auth = require("../middleware/auth");
const { getSpineLabels } = require("../controllers/printSpineController");

router.post("/", auth, getSpineLabels);

module.exports = router;
