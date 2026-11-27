const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/settingsController");

router.get("/location", auth, c.locationDetails);

module.exports = router;