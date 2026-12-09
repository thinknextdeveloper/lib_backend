const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintCdTitleReport } = require("../controllers/printCdTitleController");

router.get("/", auth, getPrintCdTitleReport);

module.exports = router;
