const router = require("express").Router();
const auth = require("../middleware/auth");
const { searchCdById } = require("../controllers/searchCdController");

router.get("/", auth, searchCdById);

module.exports = router;
