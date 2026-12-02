const router = require("express").Router();
const auth = require("../middleware/auth");
const c = require("../controllers/settingsController");
const { getColleges, getFine, saveFine } = require("../controllers/fineController");
const {
  getColleges: getIssueLimitColleges,
  getIssueLimit,
  saveIssueLimit,
} = require("../controllers/issueLimitController");

const {
  getColleges: getLibSettingColleges,
  getSetting: getLibSetting,
  saveSetting: saveLibSetting,
} = require("../controllers/librarySettingsController");
router.get("/location", auth, c.locationDetails);


router.get("/fine/colleges", auth, getColleges);
router.get("/fine", auth, getFine);
router.post("/fine", auth, saveFine);



router.get("/issue-limit/colleges", auth, getIssueLimitColleges);
router.get("/issue-limit", auth, getIssueLimit);
router.post("/issue-limit", auth, saveIssueLimit);




router.get("/library-settings/colleges", auth, getLibSettingColleges);
router.get("/library-settings", auth, getLibSetting);
router.post("/library-settings", auth, saveLibSetting);
module.exports = router;