const router = require("express").Router();
const auth = require("../middleware/auth");
const {
  listRightoffToDelete,
  deleteRightoffRecords,
} = require("../controllers/deleteRightoffController");

router.get("/", auth, listRightoffToDelete);
router.post("/delete", auth, deleteRightoffRecords);

module.exports = router;
