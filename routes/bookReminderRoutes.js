const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/bookReminderController");

router.get("/init", auth, c.init);
router.get("/list", auth, c.list);
router.post("/send", auth, c.send);

module.exports = router;