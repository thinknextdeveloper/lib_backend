const router = require("express").Router();
const auth = require("../middleware/auth");
const { getCatalogReport } = require("../controllers/catalogRptController");

router.get("/", auth, getCatalogReport);

module.exports = router;
