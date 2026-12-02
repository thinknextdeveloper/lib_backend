const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/receiveNewspaperController");

router.get("/init", auth, c.init);
router.get("/list", auth, c.list);
router.post("/save", auth, c.save);

module.exports = router;