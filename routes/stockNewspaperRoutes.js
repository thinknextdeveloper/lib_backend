const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/stockNewspaperController");

router.get("/init", auth, c.init);
router.get("/next-sr", auth, c.getNextSr);
router.get("/sources", auth, c.getSources);
router.post("/sources", auth, c.addSource);
router.get("/titles", auth, c.getTitles);
router.get("/details", auth, c.getDetails);
router.get("/by-sr", auth, c.getBySrNo);
router.post("/update", auth, c.updateNewspaper);
router.post("/", auth, c.addNewspaper);

module.exports = router;