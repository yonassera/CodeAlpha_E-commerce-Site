import bcrypt from "bcrypt";
import { db, pool } from "../config/db.js";

async function createAdmin() {
  try {
    const hashedPassword = await bcrypt.hash("123456", 10);

    const [rows] = await db.execute("SELECT id FROM users WHERE email = ?", [
      "admin@gmail.com",
    ]);

    if (rows.length > 0) {
      console.log("Admin already exists.");
      process.exit();
    }

    await db.execute(
      `INSERT INTO users(fullname, email, password, role)
       VALUES (?, ?, ?, ?)`,
      ["Alpha Admin", "admin@gmail.com", hashedPassword, "admin"],
    );

    console.log("✅ Admin account created.");
  } catch (err) {
    console.error(err.message);
  } finally {
    process.exit();
  }
}

createAdmin();
