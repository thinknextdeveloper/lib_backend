const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/stockCdController");

router.get("/init", auth, c.init);
router.get("/next-id", auth, c.getNextId);
router.get("/publishers", auth, c.getPublishers);
router.post("/publishers", auth, c.addPublisher);
router.get("/titles", auth, c.getTitles);
router.get("/details", auth, c.getDetails);
router.post("/", auth, c.addStock);

module.exports = router;