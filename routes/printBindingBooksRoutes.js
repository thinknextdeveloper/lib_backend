const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintBindingBooks } = require("../controllers/printBindingBooksController");

router.get("/", auth, getPrintBindingBooks);

module.exports = router;
