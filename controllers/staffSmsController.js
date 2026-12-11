const { withRetry } = require("../config/db");
const { getAssignedColleges } = require("../utils/assignedColleges");

const TABLE = "dbo.SaveStaffCommonMsgStates";
const MAX_SEND_BATCH = 50;
const MAX_SAVE_ROWS = 5000;
const MAX_MESSAGE = 1000;

const inList = (request, values, prefix) =>
  values
    .map((v, i) => {
      request.input(`${prefix}${i}`, v);
      return `@${prefix}${i}`;
    })
    .join(",");

// legacy: cast(91 as varchar) + MobileNo
function normalizeMobile(raw) {
  const d = String(raw ?? "").replace(/\D/g, "");
  if (d.length === 10) return "91" + d;
  if (d.length === 11 && d.startsWith("0")) return "91" + d.slice(1);
  if (d.length === 12 && d.startsWith("91")) return d;
  return null;
}

async function listNames(pool) {
  const r = await pool.request().query(`SELECT DISTINCT SaveAs FROM ${TABLE} ORDER BY SaveAs`);
  return r.recordset.map((x) => x.SaveAs).filter(Boolean);
}

async function sendSms({ mobile, message, sender, route }) {
  const url = new URL(process.env.SMS_URL);
  url.search = new URLSearchParams({
    user: process.env.SMS_USER,
    pwd: process.env.SMS_PASSWORD,
    To: mobile,
    msg: message,
    sender: sender || "",
    MyRoute: route || "",
  }).toString();

  const r = await fetch(url, { method: "POST", signal: AbortSignal.timeout(20000) });
  return (await r.text()).trim();
}

// legacy: response starting "1701" = success, message id follows the first ":"
function parseGatewayResponse(text) {
  const ok = text.startsWith("1701");
  if (!ok) return { ok: false, detail: text.slice(0, 200) };
  const i = text.indexOf(":");
  return { ok: true, detail: (i >= 0 ? text.slice(i + 1) : text).trim() };
}

// GET /api/staff-sms/init
exports.init = async (req, res) => {
  try {
    const data = await withRetry(async (pool) => {
      const assigned = await getAssignedColleges(pool, req.user);
      let colleges = [];
      if (assigned.length) {
        const rq = pool.request();
        const inSql = inList(rq, assigned, "c");
        const r = await rq.query(`
          SELECT DISTINCT CollegeName FROM dbo.MasterCourse
          WHERE CollegeName IN (${inSql}) ORDER BY CollegeName
        `);
        colleges = r.recordset.map((x) => x.CollegeName).filter(Boolean);
      }
      return {
        colleges,
        names: await listNames(pool),
        defaultRoute: process.env.SMS_DEFAULT_ROUTE || "",
      };
    });
    res.json({ data });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/staff-sms/staff?college=ABC   (legacy btnDisplay)
exports.getStaff = async (req, res) => {
  try {
    const college = String(req.query.college || "").trim();
    if (!college) return res.status(400).json({ message: "Select College Name" });

    const out = await withRetry(async (pool) => {
      const assigned = await getAssignedColleges(pool, req.user);
      if (!assigned.includes(college)) return { status: 403, message: "College not in your rights" };

      const r = await pool
        .request()
        .input("college", college)
        .query(`
          SELECT IDNo, Name, MobileNo, Designation, PermanentAddress
          FROM dbo.Staff
          WHERE CollegeName = @college
          ORDER BY IDNo
        `);
      if (!r.recordset.length) return { status: 404, message: "No Record Found" };

      return {
        status: 200,
        rows: r.recordset.map((x) => ({
          idNo: String(x.IDNo ?? ""),
          name: x.Name ?? "",
          mobileNo: normalizeMobile(x.MobileNo) ?? (x.MobileNo ? String(x.MobileNo) : ""),
          designation: x.Designation ?? "",
          address: x.PermanentAddress ?? "",
          operation: "",
          delivered: "",
          dateTime: null,
        })),
      };
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({ data: out.rows });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// GET /api/staff-sms/saved?name=...   (legacy btnOpen)
exports.openSaved = async (req, res) => {
  try {
    const name = String(req.query.name || "").trim();
    if (!name) return res.status(400).json({ message: "Select a saved name" });

    const rows = await withRetry(async (pool) => {
      const r = await pool
        .request()
        .input("name", name)
        .query(`
          SELECT IDNo, Name, MobileNo, Designation, Address, Operation, Delivered,
                 [DateTime] AS DateTimeSent, Message
          FROM ${TABLE}
          WHERE SaveAs = @name
          ORDER BY IDNo
        `);
      return r.recordset;
    });

    if (!rows.length) return res.status(404).json({ message: "No record exists" });

    res.json({
      data: {
        message: rows[0].Message ?? "", // legacy read row index 1, which fails with a single row
        rows: rows.map((x) => ({
          idNo: String(x.IDNo ?? ""),
          name: x.Name ?? "",
          mobileNo: x.MobileNo != null ? String(x.MobileNo) : "",
          designation: x.Designation ?? "",
          address: x.Address ?? "",
          operation: x.Operation != null ? String(x.Operation) : "",
          delivered: x.Delivered != null ? String(x.Delivered) : "",
          dateTime: x.DateTimeSent ? new Date(x.DateTimeSent).toISOString() : null,
        })),
      },
    });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/staff-sms/saved   body: { name, message, rows, overwrite? }   (legacy btnSave)
exports.saveState = async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const message = String(req.body.message ?? "");
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
    const overwrite = req.body.overwrite === true;

    if (!name) return res.status(400).json({ message: "Please enter a name to save" });
    if (name.length > 100) return res.status(400).json({ message: "Name is too long" });
    if (!rows.length) return res.status(400).json({ message: "Nothing to save" });
    if (rows.length > MAX_SAVE_ROWS) return res.status(400).json({ message: "Too many rows" });

    const out = await withRetry(async (pool) => {
      const ex = await pool
        .request()
        .input("name", name)
        .query(`SELECT TOP (1) 1 AS x FROM ${TABLE} WHERE SaveAs = @name`);

      if (ex.recordset.length && !overwrite) {
        return { status: 409, message: "This name already exists" };
      }

      const tx = pool.transaction();
      await tx.begin();
      try {
        if (ex.recordset.length) {
          await tx.request().input("name", name).query(`DELETE FROM ${TABLE} WHERE SaveAs = @name`);
        }
        for (const r of rows) {
          const dt = r.dateTime ? new Date(r.dateTime) : null;
          await tx
            .request()
            .input("SaveAs", name)
            .input("IDNo", String(r.idNo ?? ""))
            .input("Name", r.name ?? null)
            .input("MobileNo", r.mobileNo ?? null)
            .input("Designation", r.designation ?? null)
            .input("Message", message)
            .input("Address", r.address ?? null)
            .input("Operation", r.operation ? String(r.operation) : null)
            .input("Delivered", r.delivered ? String(r.delivered) : null)
            .input("DateTime", dt && !isNaN(dt) ? dt : null)
            .query(`
              INSERT INTO ${TABLE}
                (SaveAs, IDNo, Name, MobileNo, Designation, Message, Address, Operation, Delivered, [DateTime])
              VALUES
                (@SaveAs, @IDNo, @Name, @MobileNo, @Designation, @Message, @Address, @Operation, @Delivered, @DateTime)
            `);
        }
        await tx.commit();
      } catch (e) {
        await tx.rollback();
        throw e;
      }
      return { status: 200, names: await listNames(pool) };
    });

    if (out.status !== 200) {
      return res.status(out.status).json({ message: out.message, code: "EXISTS" });
    }
    res.json({ message: "Saved Successfully", data: { names: out.names } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/staff-sms/saved/delete   body: { name }   (legacy btnDelete)
exports.deleteSaved = async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    if (!name) return res.status(400).json({ message: "Select a saved name" });

    const names = await withRetry(async (pool) => {
      await pool.request().input("name", name).query(`DELETE FROM ${TABLE} WHERE SaveAs = @name`);
      return listNames(pool);
    });
    res.json({ message: "Removed Successfully", data: { names } });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/staff-sms/send   body: { college, message, route, idNos: string[] }   (legacy btnSend)
exports.send = async (req, res) => {
  try {
    const college = String(req.body.college || "").trim();
    const message = String(req.body.message ?? "").trim();
    const route = String(req.body.route ?? "").trim();
    const idNos = Array.isArray(req.body.idNos)
      ? [...new Set(req.body.idNos.map((x) => String(x).trim()).filter((x) => /^\d+$/.test(x)))]
      : [];

    if (!message) return res.status(400).json({ message: "Please write some message to send" });
    if (message.length > MAX_MESSAGE) return res.status(400).json({ message: "Message is too long" });
    if (!college) return res.status(400).json({ message: "Select College Name" });
    if (!idNos.length) return res.status(400).json({ message: "No staff to send to" });
    if (idNos.length > MAX_SEND_BATCH) {
      return res.status(400).json({ message: `Send at most ${MAX_SEND_BATCH} at a time` });
    }
    if (!process.env.SMS_URL || !process.env.SMS_USER || !process.env.SMS_PASSWORD) {
      return res.status(503).json({ message: "SMS gateway is not configured" });
    }

    const out = await withRetry(async (pool) => {
      const assigned = await getAssignedColleges(pool, req.user);
      if (!assigned.includes(college)) return { status: 403, message: "College not in your rights" };

      // legacy GetSenderName()
      const s = await pool
        .request()
        .input("college", college)
        .query(`SELECT TOP (1) SenderName FROM dbo.MasterSenderNames WHERE CollegeName = @college`);
      const sender = s.recordset[0]?.SenderName ? String(s.recordset[0].SenderName) : "";

      // numbers are taken from the database, never from the browser
      const rq = pool.request();
      const inSql = inList(rq, idNos, "i");
      const staff = await rq.query(`
        SELECT IDNo, CollegeName, MobileNo FROM dbo.Staff WHERE IDNo IN (${inSql})
      `);
      const byId = new Map(staff.recordset.map((x) => [String(x.IDNo), x]));

      const results = [];
      for (const id of idNos) {
        const row = byId.get(id);
        if (!row || !assigned.includes(row.CollegeName)) {
          results.push({ idNo: id, sent: false, detail: "Not allowed", dateTime: new Date().toISOString() });
          continue;
        }
        const mobile = normalizeMobile(row.MobileNo);
        if (!mobile) {
          results.push({ idNo: id, sent: false, detail: "Invalid mobile no.", dateTime: new Date().toISOString() });
          continue;
        }
        try {
          const text = await sendSms({ mobile, message, sender, route });
          const parsed = parseGatewayResponse(text);
          results.push({
            idNo: id,
            sent: parsed.ok,
            detail: parsed.detail,
            dateTime: new Date().toISOString(),
          });
        } catch (e) {
          console.error("SMS gateway error:", e.message);
          results.push({ idNo: id, sent: false, detail: "Gateway error", dateTime: new Date().toISOString() });
        }
      }
      return { status: 200, results };
    });

    if (out.status !== 200) return res.status(out.status).json({ message: out.message });
    res.json({ data: out.results });
  } catch (err) {
    console.error(err.stack || err.message);
    res.status(500).json({ message: "Server error" });
  }
};