const router = require("express").Router();
const auth = require("../middleware/auth");
const { getPrintAuthor } = require("../controllers/printAuthorController");

router.get("/", auth, getPrintAuthor);

module.exports = router;
