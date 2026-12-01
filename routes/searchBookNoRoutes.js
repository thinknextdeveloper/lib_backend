const router = require("express").Router();
const auth = require("../middleware/auth");
const { searchByBookNo } = require("../controllers/searchBookNoController");

router.get("/", auth, searchByBookNo);

module.exports = router;
