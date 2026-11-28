const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  getLookups,
  searchByAccessionNo,
  updateStockBook,
  updateIssueRemarks,
} = require("../controllers/searchAccessionUpdateController");

router.get("/lookups", auth, getLookups);
router.get("/", auth, searchByAccessionNo);
router.put("/book", auth, updateStockBook);
router.put("/issue-remarks", auth, updateIssueRemarks);

module.exports = router;
