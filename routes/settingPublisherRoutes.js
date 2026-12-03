const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  listPublishers,
  updatePublisherRow,
} = require("../controllers/settingPublisherController");

router.get("/", auth, listPublishers);
router.put("/", auth, updatePublisherRow);

module.exports = router;
