import fs from "fs";
import path from "path";
import url from "url";
import bcrypt from "bcrypt";
import { db, pool } from "../config/db.js";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));

async function initDb() {
  try {
    console.log("Connecting to MySQL...");

    await db.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        fullname VARCHAR(100) NOT NULL,
        email VARCHAR(100) NOT NULL UNIQUE,
        password VARCHAR(255) NOT NULL,
        role VARCHAR(20) DEFAULT 'customer',
        isSuspended BOOLEAN DEFAULT FALSE
      )
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(150) NOT NULL,
        category VARCHAR(50),
        description TEXT,
        price DECIMAL(10, 2) NOT NULL,
        stock INT DEFAULT 0,
        img VARCHAR(500)
      )
    `);

    // Ensure img column is wide enough for Cloudinary URLs if table already existed
    await db.execute(`ALTER TABLE items MODIFY COLUMN img VARCHAR(500)`);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS orders (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT,
        total_price DECIMAL(10, 2) NOT NULL,
        order_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    await db.execute(`
      CREATE TABLE IF NOT EXISTS sessions (
        session_id VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
        expires INT(11) UNSIGNED NOT NULL,
        data MEDIUMTEXT COLLATE utf8mb4_bin,
        PRIMARY KEY (session_id)
      )
    `);

    console.log("Tables verified/created.");

    // Seed demo admin & demo customer if missing
    const adminPassword = await bcrypt.hash("123456", 10);
    await db.execute(
      `INSERT IGNORE INTO users (fullname, email, password, role, isSuspended)
       VALUES (?, ?, ?, 'admin', FALSE)`,
      ["Alpha Admin", "admin@gmail.com", adminPassword]
    );

    const userPassword = await bcrypt.hash("123456", 10);
    await db.execute(
      `INSERT IGNORE INTO users (fullname, email, password, role, isSuspended)
       VALUES (?, ?, ?, 'customer', FALSE)`,
      ["Demo User", "user@gmail.com", userPassword]
    );
    console.log("Demo admin (admin@gmail.com) and demo user (user@gmail.com) ensured.");

    // Seed items from database/data.sql if items table is empty
    const [existingItems] = await db.execute("SELECT COUNT(*) AS count FROM items");
    if (existingItems[0].count === 0) {
      const dataSqlPath = path.join(__dirname, "..", "database", "data.sql");
      const rawSql = fs.readFileSync(dataSqlPath, "utf8");
      const match = rawSql.match(/INSERT INTO `items` VALUES\s*([\s\S]*?);/i);
      if (match) {
        await db.query(`INSERT INTO items VALUES ${match[1]}`);
        console.log("Seeded initial items from database/data.sql.");
      }
    } else {
      console.log(`Items table already has ${existingItems[0].count} rows, skipping seed.`);
    }

    console.log("Database initialization complete.");
  } catch (err) {
    console.error("Database initialization failed:", err);
    process.exitCode = 1;
  } finally {
    await pool.promise().end();
  }
}

initDb();
