const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/sendSmsController");

router.get("/init", auth, c.init);
router.post("/send", auth, c.send);

module.exports = router;