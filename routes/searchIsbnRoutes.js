const router = require("express").Router();
const auth = require("../middleware/auth");
const { searchByIsbn } = require("../controllers/searchIsbnController");

router.get("/", auth, searchByIsbn);

module.exports = router;
