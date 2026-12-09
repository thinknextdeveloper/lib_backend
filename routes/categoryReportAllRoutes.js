const router = require("express").Router();
const auth = require("../middleware/auth");
const { getCategoryReportAll } = require("../controllers/categoryReportAllController");

router.get("/", auth, getCategoryReportAll);

module.exports = router;
