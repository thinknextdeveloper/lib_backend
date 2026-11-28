const router = require("express").Router();
const auth = require("../middleware/auth");
const { searchByClassNo } = require("../controllers/searchClassNoController");

router.get("/", auth, searchByClassNo);

module.exports = router;
