const router = require("express").Router();
const auth = require("../middleware/auth");
const { getUnissuedBooks } = require("../controllers/statusUnissuedBooksController");

router.get("/", auth, getUnissuedBooks);

module.exports = router;
