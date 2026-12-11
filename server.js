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
app.use("/api/stock-books", require("./routes/stockBooksRoutes")); 
app.use("/api/stock", require("./routes/stockRoutes"));
app.use("/api/reports", require("./routes/reportRoutes"));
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