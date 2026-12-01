const router = require("express").Router();
const auth = require("../middleware/auth");
const { searchDetailByPersonId } = require("../controllers/searchDetailPersonIdController");

router.get("/", auth, searchDetailByPersonId);

module.exports = router;
