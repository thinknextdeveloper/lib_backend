const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getLookups,
  searchAccession,
  updateBook,
  updateIssueRemarks,
} = require("../controllers/settingAccessionUpdateController");

router.get("/lookups", auth, getLookups);
router.get("/", auth, searchAccession);
router.put("/book", auth, updateBook);
router.put("/issue-remarks", auth, updateIssueRemarks);

module.exports = router;
