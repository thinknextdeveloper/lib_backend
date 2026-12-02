const router = require("express").Router();
const auth = require("../middleware/auth");
const { find, remove, submit } = require("../controllers/assignRightsController");

router.get("/find/:idNo", auth, find);
router.post("/remove", auth, remove);
router.post("/submit", auth, submit);

module.exports = router;