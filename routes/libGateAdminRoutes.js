const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/libGateAdminController");

router.post("/scan", auth, c.scan);
router.get("/search", auth, c.search);

module.exports = router;