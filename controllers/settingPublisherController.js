const { withRetry } = require("../config/db");

// GET /api/setting-publisher?collegeName=...
exports.listPublishers = async (req, res) => {
  try {
    const collegeName = String(req.query.collegeName || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }

    const rows = await withRetry(async (pool) => {
      const q = await pool
        .request()
        .input("CollegeName", collegeName)
        .query(`
          SELECT
            CollegeName,
            Publisher,
            Address,
            Contact
          FROM dbo.Publishers
          WHERE CollegeName = @CollegeName
          ORDER BY Publisher ASC
        `);
      return q.recordset || [];
    });

    return res.json({
      success: true,
      data: rows,
      totalRecords: rows.length,
      message: rows.length > 0 ? "" : "_No Record Found_",
    });
  } catch (err) {
    console.error("Error listing publishers:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading publishers" });
  }
};

// PUT /api/setting-publisher
exports.updatePublisherRow = async (req, res) => {
  try {
    const b = req.body || {};
    const origCollegeName = b.origCollegeName != null ? String(b.origCollegeName) : "";
    const origPublisher = b.origPublisher != null ? String(b.origPublisher) : "";
    const collegeName = String(b.collegeName ?? "").trim();
    const publisher = String(b.publisher ?? "");
    const address = b.address != null ? String(b.address) : null;
    const contact = b.contact != null ? String(b.contact) : null;

    if (!origCollegeName.trim() || !origPublisher) {
      return res.status(400).json({ success: false, message: "Original publisher key is required" });
    }
    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select College Name" });
    }
    if (!publisher.trim()) {
      return res.status(400).json({ success: false, message: "Enter Publisher" });
    }

    const updated = await withRetry(async (pool) => {
      const result = await pool
        .request()
        .input("OrigCollegeName", origCollegeName)
        .input("OrigPublisher", origPublisher)
        .input("CollegeName", collegeName)
        .input("Publisher", publisher)
        .input("Address", address !== null && address !== "" ? address : null)
        .input("Contact", contact !== null && contact !== "" ? contact : null)
        .query(`
          UPDATE dbo.Publishers
          SET
            CollegeName = @CollegeName,
            Publisher = @Publisher,
            Address = @Address,
            Contact = @Contact
          WHERE CollegeName = @OrigCollegeName
            AND Publisher = @OrigPublisher
        `);
      return result.rowsAffected?.[0] || 0;
    });

    if (updated === 0) {
      return res.status(404).json({ success: false, message: "Matching publisher record not found" });
    }

    return res.json({
      success: true,
      data: { updatedRows: updated },
      message: `Publisher "${publisher.trim()}" updated successfully`,
    });
  } catch (err) {
    console.error("Error updating publisher:", err.message);
    return res.status(500).json({ success: false, message: "Server error updating publisher" });
  }
};
