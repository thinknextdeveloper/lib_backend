const router = require("express").Router();
const auth = require("../middleware/auth");
const { searchPersonId } = require("../controllers/searchPersonIdController");

router.get("/", auth, searchPersonId);

module.exports = router;
