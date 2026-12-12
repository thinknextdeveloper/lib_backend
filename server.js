const express = require("express");
const cors = require("cors");
require("dotenv").config();

const { connectDB, closeDB } = require("./config/db");

const app = express();
app.use(express.json({ limit: "5mb" })); 
const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({ origin: allowedOrigins }));
app.use(express.json());

app.get("/api/health", (req, res) => res.json({ message: "API running" }));

app.use("/api/user", require("./routes/userRoutes"));
// app.use("/api/books", require("./routes/bookRoutes"));
app.use("/api/menu", require("./routes/menuRoutes")); 
app.use("/api/renew", require("./routes/renewRoutes"));
app.use("/api/issue-book", require("./routes/issueBookRoutes"));
app.use("/api/demand-books", require("./routes/demandBooksRoutes")); 
app.use("/api/accession", require("./routes/accessionRoutes")); 
app.use("/api/student", require("./routes/studentRoutes")); 
app.use("/api/faculty", require("./routes/facultyRoutes")); 
app.use("/api/search-books", require("./routes/searchBooksRoutes")); 
app.use("/api/search-cd", require("./routes/searchCdRoutes"));
app.use("/api/left-student", require("./routes/leftStudentRoutes"));
app.use("/api/find-replace", require("./routes/findReplaceRoutes"));
app.use("/api/transaction-detail", require("./routes/transactionDetailRoutes"));
app.use("/api/search-isbn", require("./routes/searchIsbnRoutes"));
app.use("/api/missing-accession", require("./routes/missingAccessionRoutes"));
app.use("/api/search-publisher", require("./routes/searchPublisherRoutes"));
app.use("/api/search-author", require("./routes/searchAuthorRoutes"));
app.use("/api/search-title", require("./routes/searchTitleRoutes"));
app.use("/api/search-accession", require("./routes/searchAccessionUpdateRoutes"));
app.use("/api/search-class-no", require("./routes/searchClassNoRoutes"));
app.use("/api/search-book-no", require("./routes/searchBookNoRoutes"));
app.use("/api/search-issue-dates", require("./routes/searchIssueDatesRoutes"));
app.use("/api/search-detail-person-id", require("./routes/searchDetailPersonIdRoutes"));
app.use("/api/search-person-id", require("./routes/searchPersonIdRoutes"));
app.use("/api/delete-stock-register", require("./routes/deleteStockRegisterRoutes"));
app.use("/api/delete-rightoff", require("./routes/deleteRightoffRoutes"));
app.use("/api/delete-stock-verification", require("./routes/deleteStockVerificationRoutes"));
app.use("/api/setting-nodue-fine-update", require("./routes/settingNoDueFineUpdateRoutes"));
app.use("/api/cd-stock-update", require("./routes/cdStockUpdateRoutes"));
app.use("/api/setting-stock-register-update", require("./routes/settingStockRegisterUpdateRoutes"));
app.use("/api/setting-stock-entry-update", require("./routes/settingStockEntryUpdateRoutes"));
app.use("/api/setting-accession-update", require("./routes/settingAccessionUpdateRoutes"));
app.use("/api/setting-publisher", require("./routes/settingPublisherRoutes"));
app.use("/api/setting-teacher", require("./routes/settingTeacherRoutes"));
app.use("/api/setting-student", require("./routes/settingStudentRoutes"));
app.use("/api/locked", require("./routes/lockedRoutes"));
app.use("/api/mag-alert", require("./routes/magAlertRoutes"));
app.use("/api/stock-books", require("./routes/stockBooksRoutes")); 
app.use("/api/stock", require("./routes/stockRoutes"));
app.use("/api/reports", require("./routes/reportRoutes"));
app.use("/api/pending-fine-report", require("./routes/pendingFineReportRoutes"));
app.use("/api/category-report-all", require("./routes/categoryReportAllRoutes"));
app.use("/api/library-security-report", require("./routes/librarySecurityReportRoutes"));
app.use("/api/all-users-fine-receive-report", require("./routes/allUsersFineReceiveReportRoutes"));
app.use("/api/print-barcode", require("./routes/printBarCodeRoutes"));
app.use("/api/print-spine", require("./routes/printSpineRoutes"));
app.use("/api/catalog-rpt", require("./routes/catalogRptRoutes"));
app.use("/api/print-cd-title", require("./routes/printCdTitleRoutes"));
app.use("/api/print-category-report", require("./routes/printCategoryReportRoutes"));
app.use("/api/print-account-report", require("./routes/printAccountReportRoutes"));
app.use("/api/print-overall-fine-report", require("./routes/printOverallFineReportRoutes"));
app.use("/api/print-title-report", require("./routes/printTitleReportRoutes"));
app.use("/api/print-stock-register", require("./routes/printStockRegisterRoutes"));
app.use("/api/print-transaction-report", require("./routes/printTransactionReportRoutes"));
app.use("/api/print-staff-detail", require("./routes/printStaffDetailRoutes"));
app.use("/api/print-report-student", require("./routes/printReportStudentRoutes"));
app.use("/api/print-publisher-report", require("./routes/printPublisherReportRoutes"));
app.use("/api/print-overdue-books-report", require("./routes/printOverdueBooksReportRoutes"));
app.use("/api/print-fine-receive-report", require("./routes/printFineReceiveReportRoutes"));
app.use("/api/print-fine-report", require("./routes/printFineReportRoutes"));
app.use("/api/print-binding-books", require("./routes/printBindingBooksRoutes"));
app.use("/api/print-periodical-category", require("./routes/printPeriodicalCategoryRoutes"));
app.use("/api/print-periodical-total-cost", require("./routes/printPeriodicalTotalCostRoutes"));
app.use("/api/print-periodical-mag-stock", require("./routes/printPeriodicalMagStockRoutes"));
app.use("/api/print-mag-detail", require("./routes/printMagDetailRoutes"));
app.use("/api/print-smag-stock", require("./routes/printSMagStockRoutes"));
app.use("/api/book-over-date", require("./routes/bookOverDateRoutes"));
app.use("/api/status-unissued-books", require("./routes/statusUnissuedBooksRoutes"));
app.use("/api/search-cd-detail", require("./routes/searchCdDetailRoutes"));
app.use("/api/printing-reference-books", require("./routes/printingReferenceBooksRoutes"));
app.use("/api/print-cds-report", require("./routes/printCdsReportRoutes"));
app.use("/api/print-books-on-demand", require("./routes/printBooksOnDemandRoutes"));
app.use("/api/print-author", require("./routes/printAuthorRoutes"));
app.use("/api/print-newspaper", require("./routes/printNewsPaperRoutes"));
app.use("/api/print-stock-cd", require("./routes/printStockCdRoutes"));
app.use("/api/gate", require("./routes/gateRoutes"));
app.use("/api/settings", require("./routes/settingsRoutes"));
app.use("/api/user-management", require("./routes/userManagementRoutes"));
app.use("/api/assign-rights", require("./routes/assignRightsRoutes"));
app.use("/api/stock-cd", require("./routes/stockCdRoutes"));
app.use("/api/stock-newspaper", require("./routes/stockNewspaperRoutes"));
app.use("/api/receive-newspaper", require("./routes/receiveNewspaperRoutes"));


//new apis
app.use("/api/lib-gate-admin", require("./routes/libGateAdminRoutes"));
app.use("/api/send-sms", require("./routes/sendSmsRoutes"));
app.use("/api/book-reminder", require("./routes/bookReminderRoutes"));
app.use("/api/staff-sms", require("./routes/staffSmsRoutes"));
// 1) allow image uploads (the default JSON limit is only 100 KB)


// 2) mount the route
app.use("/api/webcam", require("./routes/webcamRoutes"));
const PORT = Number(process.env.PORT || 5000);

connectDB()
  .then(() => {
    app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
  })
  .catch((err) => {
    console.error("Failed to start server:", err.message);
    process.exit(1);
  });



process.on("SIGINT", async () => {
  await closeDB();
  process.exit(0);
});

process.on("exit", (code) => console.log("Process exiting, code:", code));
process.on("uncaughtException", (e) => console.error("uncaughtException:", e.stack || e));
process.on("unhandledRejection", (e) => console.error("unhandledRejection:", e && e.stack ? e.stack : e));