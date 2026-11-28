const router = require("express").Router();
const auth = require("../middleware/auth");
const { getMissingAccessionNos } = require("../controllers/missingAccessionController");

router.get("/", auth, getMissingAccessionNos);

module.exports = router;
