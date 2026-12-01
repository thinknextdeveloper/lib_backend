const express = require("express");
const cors = require("cors");
require("dotenv").config();

const { connectDB, closeDB } = require("./config/db");

const app = express();

app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:3000" }));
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