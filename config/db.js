import mysql from "mysql2";
import "dotenv/config";

function buildDbConfig() {
  if (process.env.DATABASE_URL) {
    const parsed = new URL(process.env.DATABASE_URL);
    const sslParam = parsed.searchParams.get("ssl-mode");
    const useSsl =
      process.env.DB_SSL === "true" ||
      (sslParam && sslParam.toUpperCase() !== "DISABLED");

    return {
      host: parsed.hostname,
      port: Number(parsed.port) || 3306,
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: parsed.pathname.replace(/^\//, "") || "defaultdb",
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      connectTimeout: 5000,
    };
  }

  return {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || "defaultdb",
    ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : undefined,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    connectTimeout: 5000,
  };
}

export const dbConfig = buildDbConfig();
export const pool = mysql.createPool(dbConfig);
pool.on("error", (err) => {
  console.error("MySQL pool error:", err.code || err.message);
});
export const db = pool.promise();
