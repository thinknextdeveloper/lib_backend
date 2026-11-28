const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getSuggestions,
  findRecords,
  replaceSelected,
  replaceAll,
} = require("../controllers/findReplaceController");

router.get("/suggestions", auth, getSuggestions);
router.get("/find", auth, findRecords);
router.post("/replace-selected", auth, replaceSelected);
router.post("/replace-all", auth, replaceAll);

module.exports = router;
