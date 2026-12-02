const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const env = process.env;
const useWindowsAuth = String(env.DB_TRUSTED_CONNECTION || "").toLowerCase() === "true";

// Windows login needs the msnodesqlv8 driver; SQL login uses the default one
const sql = useWindowsAuth ? require("mssql/msnodesqlv8") : require("mssql");

const required = useWindowsAuth
  ? ["DB_SERVER", "DB_DATABASE"]
  : ["DB_SERVER", "DB_DATABASE", "DB_USER", "DB_PASSWORD"];
const missing = required.filter((k) => !env[k]);
if (missing.length) {
  throw new Error(`Missing in backend/.env: ${missing.join(", ")}`);
}

const poolOptions = { max: 10, min: 0, idleTimeoutMillis: 30000 };

let config;

if (useWindowsAuth) {
  const odbcDriver = env.DB_ODBC_DRIVER || "ODBC Driver 17 for SQL Server";
  const serverWithPort = env.DB_PORT ? `${env.DB_SERVER},${env.DB_PORT}` : env.DB_SERVER;

  config = {
    // mssql still validates these two even when connectionString is used
    server: env.DB_SERVER,
    database: env.DB_DATABASE,
    driver: "msnodesqlv8",
    connectionString:
      `Driver={${odbcDriver}};Server=${serverWithPort};Database=${env.DB_DATABASE};` +
      `Trusted_Connection=Yes;TrustServerCertificate=Yes;`,
    pool: poolOptions,
  };
} else {
  config = {
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    server: env.DB_SERVER,
    database: env.DB_DATABASE,
    port: Number(env.DB_PORT || 1433),
    options: { encrypt: true, trustServerCertificate: true },
    pool: poolOptions,
  };
}

console.log(
  "SQL Server target -> server:",
  env.DB_SERVER,
  "| database:",
  env.DB_DATABASE,
  "| auth:",
  useWindowsAuth ? "Windows" : "SQL login"
);

let pool = null;

async function connectDB() {
  try {
    if (pool && pool.connected) return pool;

    console.log("🔄 Connecting to SQL Server...");
    // own pool instead of the global sql.connect(), so close/reconnect is safe
    const p = new sql.ConnectionPool(config);
    p.on("error", (e) => console.error("Pool error:", e.message));
    pool = await p.connect();
    console.log("✅ SQL Server Connected Successfully");

    return pool;
  } catch (err) {
    pool = null;
    console.error("❌ Database Connection Error:", err.message);
    throw err;
  }
}

async function getPool() {
  if (!pool || !pool.connected) {
    if (pool) {
      try {
        await pool.close();
      } catch (e) {}
      pool = null;
    }
    pool = await connectDB();
  }
  return pool;
}

async function withRetry(callback, retries = 3) {
  let lastError;

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const currentPool = await getPool();
      return await callback(currentPool);
    } catch (err) {
      // SQL/query errors won't be fixed by retrying
      if (err.code === "EREQUEST") throw err;

      lastError = err;
      console.error(
        `❌ Database operation failed (Attempt ${attempt}/${retries}):`,
        err.message
      );

      if (pool) {
        try {
          await pool.close();
        } catch (e) {}
        pool = null;
      }

      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }

  throw lastError;
}

async function closeDB() {
  if (pool) {
    try {
      await pool.close();
      pool = null;
      console.log("🔒 SQL Server Connection Closed");
    } catch (err) {
      console.error("Error closing database:", err.message);
    }
  }
}

module.exports = { sql, config, connectDB, getPool, withRetry, closeDB };