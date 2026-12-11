const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/staffSmsController");

router.get("/init", auth, c.init);
router.get("/staff", auth, c.getStaff);
router.get("/saved", auth, c.openSaved);
router.post("/saved", auth, c.saveState);
router.post("/saved/delete", auth, c.deleteSaved);
router.post("/send", auth, c.send);

module.exports = router;