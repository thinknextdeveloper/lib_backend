const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintBooksOnDemand } = require("../controllers/printBooksOnDemandController");

router.get("/", auth, getPrintBooksOnDemand);

module.exports = router;
