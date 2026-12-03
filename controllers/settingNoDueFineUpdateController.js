const { withRetry, sql } = require("../config/db");

const APPLICATION_NAME = "Library";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const INT_RE = /^\d+$/;

function isValidIsoDate(val) {
  if (!DATE_RE.test(val)) return false;
  const [y, m, d] = val.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

async function verifySignature(pool, user, signature) {
  const reqDb = pool
    .request()
    .input("userName", String(user?.userName || "").trim())
    .input("applicationName", APPLICATION_NAME);

  let query = `
    SELECT Password
    FROM dbo.UserMaster
    WHERE UserName = @userName
      AND ApplicationName = @applicationName
  `;
  if (user?.loginType) {
    reqDb.input("loginType", String(user.loginType).trim());
    query += ` AND LoginType = @loginType`;
  }

  const r = await reqDb.query(query);
  return r.recordset.some((row) => String(row.Password ?? "").trim() === signature);
}

function buildFilterClause(mode, { dateFrom, dateTo, idFrom, idTo }) {
  if (mode === "date") {
    return `
      AND DateOfFine >= CAST(@DateFrom AS DATETIME)
      AND DateOfFine < DATEADD(day, 1, CAST(@DateTo AS DATETIME))
    `;
  }
  if (mode === "id") {
    return `AND IDNo BETWEEN @IdFrom AND @IdTo`;
  }
  return "";
}

function bindFilterInputs(request, mode, { dateFrom, dateTo, idFrom, idTo }) {
  if (mode === "date") {
    request.input("DateFrom", sql.Date, dateFrom);
    request.input("DateTo", sql.Date, dateTo);
  } else if (mode === "id") {
    request.input("IdFrom", sql.BigInt, idFrom);
    request.input("IdTo", sql.BigInt, idTo);
  }
}

function validateModeParams(mode, body) {
  if (mode === "date") {
    const dateFrom = String(body?.dateFrom || "").trim();
    const dateTo = String(body?.dateTo || "").trim();
    if (!isValidIsoDate(dateFrom) || !isValidIsoDate(dateTo)) {
      return { error: "Select valid From and To dates" };
    }
    return { dateFrom, dateTo };
  }
  if (mode === "id") {
    const idFrom = String(body?.idFrom || "").trim();
    const idTo = String(body?.idTo || "").trim();
    if (!idFrom) return { error: "Enter IDNO from" };
    if (!idTo) return { error: "Enter IDNO to" };
    if (!INT_RE.test(idFrom) || !INT_RE.test(idTo)) {
      return { error: "ID No. From and To must be numeric" };
    }
    return { idFrom, idTo };
  }
  return {};
}

// POST /api/setting-nodue-fine-update/show
exports.showPendingFines = async (req, res) => {
  try {
    const mode = String(req.body?.mode || "college").trim();
    const collegeName = String(req.body?.collegeName || "").trim();
    const signature = String(req.body?.signature || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select the College Name" });
    }
    if (!["college", "date", "id"].includes(mode)) {
      return res.status(400).json({ success: false, message: "Invalid display mode" });
    }

    const modeParams = validateModeParams(mode, req.body);
    if (modeParams.error) {
      return res.status(400).json({ success: false, message: modeParams.error });
    }
    if (!signature) {
      return res.status(400).json({ success: false, message: "Enter your Signature." });
    }

    const result = await withRetry(async (pool) => {
      const okSig = await verifySignature(pool, req.user, signature);
      if (!okSig) {
        return { invalidSignature: true };
      }

      const request = pool.request().input("CollegeName", collegeName);
      bindFilterInputs(request, mode, modeParams);
      const extraWhere = buildFilterClause(mode, modeParams);

      const q = await request.query(`
        SELECT
          CONVERT(varchar(20), DateOfFine, 103) AS DateOfFine,
          IDNo,
          Name,
          AccessionNo,
          Title,
          Author,
          CONVERT(varchar(20), DateOfIssue, 103) AS DateOfIssue,
          CONVERT(varchar(20), LastReturnDate, 103) AS LastReturnDate,
          CONVERT(varchar(10), DateOfIssue, 23) AS DateOfIssueIso,
          CONVERT(varchar(10), LastReturnDate, 23) AS LastReturnDateIso,
          Fine,
          Discipline,
          UserID
        FROM dbo.FineRegister
        WHERE CollegeName = @CollegeName
          AND FineStatus IS NULL
          ${extraWhere}
        ORDER BY DateOfFine ASC
      `);

      const rows = q.recordset || [];
      const totalFine = rows.reduce((sum, r) => sum + (Number(r.Fine) || 0), 0);
      return { invalidSignature: false, rows, totalFine };
    });

    if (result.invalidSignature) {
      return res.status(400).json({ success: false, message: "Invalid Signature" });
    }

    return res.json({
      success: true,
      data: result.rows,
      totalFine: result.totalFine,
      totalRecords: result.rows.length,
      message: result.rows.length > 0 ? "" : "Sorry! no record found",
    });
  } catch (err) {
    console.error("Error loading pending fines:", err.message);
    return res.status(500).json({ success: false, message: "Server error loading fine records" });
  }
};

// POST /api/setting-nodue-fine-update/transfer
exports.transferFines = async (req, res) => {
  try {
    const mode = String(req.body?.mode || "").trim();
    const collegeName = String(req.body?.collegeName || "").trim();
    const signature = String(req.body?.signature || "").trim();

    if (!collegeName || collegeName === "Select") {
      return res.status(400).json({ success: false, message: "Select the College Name" });
    }
    if (!signature) {
      return res.status(400).json({ success: false, message: "Enter your Signature." });
    }
    if (!["date", "id", "selected"].includes(mode)) {
      return res.status(400).json({ success: false, message: "Invalid transfer mode" });
    }

    let modeParams = {};
    let items = [];
    if (mode === "selected") {
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
      items = rawItems
        .map((it) => ({
          idNo: String(it?.idNo ?? "").trim(),
          accessionNo: String(it?.accessionNo ?? "").trim(),
          dateOfIssueIso: it?.dateOfIssueIso ? String(it.dateOfIssueIso).trim() : null,
          lastReturnDateIso: it?.lastReturnDateIso ? String(it.lastReturnDateIso).trim() : null,
        }))
        .filter((it) => INT_RE.test(it.idNo) && INT_RE.test(it.accessionNo));

      if (items.length === 0) {
        return res.status(400).json({ success: false, message: "Select at least one record to transfer" });
      }
      for (const it of items) {
        if (it.dateOfIssueIso && !isValidIsoDate(it.dateOfIssueIso)) {
          return res.status(400).json({ success: false, message: "Invalid DateOfIssue in selected row" });
        }
        if (it.lastReturnDateIso && !isValidIsoDate(it.lastReturnDateIso)) {
          return res.status(400).json({ success: false, message: "Invalid LastReturnDate in selected row" });
        }
      }
    } else {
      modeParams = validateModeParams(mode, req.body);
      if (modeParams.error) {
        return res.status(400).json({ success: false, message: modeParams.error });
      }
    }

    const currentUserId = String(req.user?.userName || "").trim();

    const result = await withRetry(async (pool) => {
      const okSig = await verifySignature(pool, req.user, signature);
      if (!okSig) {
        return { invalidSignature: true };
      }

      const tx = new sql.Transaction(pool);
      await tx.begin();
      try {
        let transferredCount = 0;

        if (mode === "date" || mode === "id") {
          const extraWhere = buildFilterClause(mode, modeParams);
          const userIdExpr = mode === "date" ? "@CurrentUserId" : "ISNULL(UserID, @CurrentUserId)";

          const insReq = new sql.Request(tx)
            .input("CollegeName", collegeName)
            .input("CurrentUserId", currentUserId);
          bindFilterInputs(insReq, mode, modeParams);

          await insReq.query(`
            INSERT INTO dbo.DeadFineRegister
              (CollegeName, DateOfFine, IDNo, Name, AccessionNo, Title, Author, DateOfIssue, LastReturnDate, Fine, Discipline, UserID)
            SELECT
              CollegeName, DateOfFine, IDNo, Name, AccessionNo, Title, Author, DateOfIssue, LastReturnDate, Fine, Discipline, ${userIdExpr}
            FROM dbo.FineRegister
            WHERE CollegeName = @CollegeName
              AND FineStatus IS NULL
              ${extraWhere}
          `);

          const delReq = new sql.Request(tx).input("CollegeName", collegeName);
          bindFilterInputs(delReq, mode, modeParams);

          const delRes = await delReq.query(`
            DELETE FROM dbo.FineRegister
            WHERE CollegeName = @CollegeName
              AND FineStatus IS NULL
              ${extraWhere}
          `);
          transferredCount = delRes.rowsAffected?.[0] || 0;
        } else {
          for (const item of items) {
            const matchClause = `
              WHERE CollegeName = @CollegeName
                AND IDNo = @IDNo
                AND AccessionNo = @AccessionNo
                AND FineStatus IS NULL
                AND ${item.dateOfIssueIso ? "CAST(DateOfIssue AS DATE) = @DateOfIssue" : "DateOfIssue IS NULL"}
                AND ${item.lastReturnDateIso ? "CAST(LastReturnDate AS DATE) = @LastReturnDate" : "LastReturnDate IS NULL"}
            `;

            const insReq = new sql.Request(tx)
              .input("CollegeName", collegeName)
              .input("IDNo", sql.BigInt, item.idNo)
              .input("AccessionNo", sql.BigInt, item.accessionNo)
              .input("CurrentUserId", currentUserId);
            if (item.dateOfIssueIso) insReq.input("DateOfIssue", sql.Date, item.dateOfIssueIso);
            if (item.lastReturnDateIso) insReq.input("LastReturnDate", sql.Date, item.lastReturnDateIso);

            await insReq.query(`
              INSERT INTO dbo.DeadFineRegister
                (CollegeName, DateOfFine, IDNo, Name, AccessionNo, Title, Author, DateOfIssue, LastReturnDate, Fine, Discipline, UserID)
              SELECT
                CollegeName, DateOfFine, IDNo, Name, AccessionNo, Title, Author, DateOfIssue, LastReturnDate, Fine, Discipline, ISNULL(UserID, @CurrentUserId)
              FROM dbo.FineRegister
              ${matchClause}
            `);

            const delReq = new sql.Request(tx)
              .input("CollegeName", collegeName)
              .input("IDNo", sql.BigInt, item.idNo)
              .input("AccessionNo", sql.BigInt, item.accessionNo);
            if (item.dateOfIssueIso) delReq.input("DateOfIssue", sql.Date, item.dateOfIssueIso);
            if (item.lastReturnDateIso) delReq.input("LastReturnDate", sql.Date, item.lastReturnDateIso);

            const delRes = await delReq.query(`
              DELETE FROM dbo.FineRegister
              ${matchClause}
            `);
            transferredCount += delRes.rowsAffected?.[0] || 0;
          }
        }

        await tx.commit();
        return { invalidSignature: false, transferredCount };
      } catch (innerErr) {
        await tx.rollback();
        throw innerErr;
      }
    });

    if (result.invalidSignature) {
      return res.status(400).json({ success: false, message: "Invalid Signature" });
    }

    return res.json({
      success: true,
      data: { transferredCount: result.transferredCount },
      message:
        result.transferredCount > 0
          ? "Fine Transfered Successfully"
          : "No matching pending fine records found",
    });
  } catch (err) {
    console.error("Error transferring fines:", err.message);
    return res.status(500).json({ success: false, message: "Server error transferring fine records" });
  }
};
