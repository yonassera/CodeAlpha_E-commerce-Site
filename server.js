import express from "express";
import multer from "multer";
import bcrypt from "bcrypt";
import session from "express-session";
import MySQLStoreFactory from "express-mysql-session";
import "dotenv/config";
import path from "path";
import url from "url";
import { db, pool } from "./config/db.js";
import { uploadBufferToCloudinary } from "./config/cloudinary.js";

const app = express();
const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const isProduction =
  process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);

app.set("trust proxy", 1);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

const MySQLStore = MySQLStoreFactory(session);
const sessionStore = new MySQLStore(
  {
    createDatabaseTable: true,
    clearExpired: !process.env.VERCEL,
    checkExpirationInterval: 900000,
    expiration: 1000 * 60 * 60 * 24 * 7,
  },
  pool
);

sessionStore.on("error", (err) => {
  console.error("Session store error:", err.code || err.message);
});

app.use(
  session({
    key: "alpha_market_sid",
    secret: process.env.SESSION_SECRET || "alpha_market_fallback_secret",
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    proxy: true,
    cookie: {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      maxAge: 1000 * 60 * 60 * 24 * 7,
    },
  })
);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((err) => {
      if (err) return reject(err);
      resolve();
    });
  });
}

const DEMO_ACCOUNTS = [
  { fullname: "Alpha Admin", email: "admin@gmail.com", role: "admin" },
  { fullname: "Demo User", email: "user@gmail.com", role: "customer" },
];

let demoAccountsSeeded = false;
let demoSeedPromise = null;

/**
 * Registers the demo admin and demo customer once if they are not yet in `users`.
 */
async function ensureDemoAccounts() {
  if (demoAccountsSeeded) return;
  if (demoSeedPromise) return demoSeedPromise;

  demoSeedPromise = (async () => {
    try {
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

      const emails = DEMO_ACCOUNTS.map((a) => a.email);
      const [existing] = await db.execute(
        "SELECT email FROM users WHERE email IN (?, ?)",
        emails
      );
      const existingEmails = new Set(existing.map((row) => row.email));
      const missing = DEMO_ACCOUNTS.filter((a) => !existingEmails.has(a.email));

      if (missing.length > 0) {
        const hashedPassword = await bcrypt.hash("123456", 10);
        for (const account of missing) {
          await db.execute(
            "INSERT IGNORE INTO users (fullname, email, password, role, isSuspended) VALUES (?, ?, ?, ?, FALSE)",
            [account.fullname, account.email, hashedPassword, account.role]
          );
        }
      }

      demoAccountsSeeded = true;
    } catch (err) {
      console.error("Demo account seed error:", err.code || err.message);
      demoSeedPromise = null;
    }
  })();

  return demoSeedPromise;
}

ensureDemoAccounts();

// Routes to serve pages
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.get("/login", (req, res) => {
  if (req.session.uid) {
    return res.redirect(
      req.session.role === "admin" ? "/admin-dashboard" : "/"
    );
  }
  res.sendFile(path.join(__dirname, "views", "login.html"));
});

app.get("/register", (req, res) => {
  if (req.session.uid) {
    return res.redirect(
      req.session.role === "admin" ? "/admin-dashboard" : "/"
    );
  }
  res.sendFile(path.join(__dirname, "views", "register.html"));
});

app.get("/product", (req, res) => {
  res.sendFile(path.join(__dirname, "views", "product.html"));
});

app.get("/carts", (req, res) => {
  res.sendFile(path.join(__dirname, "views", "carts.html"));
});

app.get("/admin-dashboard", (req, res) => {
  if (req.session.uid && req.session.role === "admin") {
    res.sendFile(path.join(__dirname, "views", "admin-products.html"));
  } else {
    res.redirect("/login");
  }
});

app.get("/admin-users", (req, res) => {
  if (req.session.uid && req.session.role === "admin") {
    res.sendFile(path.join(__dirname, "views", "admin-users.html"));
  } else {
    res.redirect("/login");
  }
});

////////////////////////////////////////////////////////////////////////////
// User related operations
app.post("/api/register-user", upload.none(), async (req, res) => {
  try {
    const { fname, email, password } = req.body;
    const hashedPassword = await bcrypt.hash(password, 10);

    const [result] = await db.execute("SELECT id FROM users WHERE email = ?", [
      email,
    ]);

    if (result.length !== 0) {
      return res.json({
        success: false,
        message: "Email is already registered!",
      });
    }
    await db.execute(
      "INSERT INTO users (fullname, email, password) VALUES (?, ?, ?)",
      [fname, email, hashedPassword]
    );
    res.json({ success: true, message: "Successfully Added." });
  } catch (err) {
    console.error("Register error:", err);
    res.json({ success: false, message: "Something went wrong!" });
  }
});

app.post("/api/login", upload.none(), async (req, res) => {
  try {
    await ensureDemoAccounts();
    const { email, password } = req.body;
    const [result] = await db.execute(
      "SELECT * FROM users WHERE email = ? LIMIT 1",
      [email]
    );
    const user = result[0] ?? null;

    if (!user) {
      return res.json({
        success: false,
        message: "Email is not registered!",
      });
    }

    const valid = await bcrypt.compare(password, user.password);

    if (!valid) {
      return res.json({
        success: false,
        message: "Password is not correct!",
      });
    }

    if (user.isSuspended) {
      return res.json({
        success: false,
        message: "Sorry, your account is suspended!",
      });
    }

    req.session.uid = user.id;
    req.session.fname = user.fullname;
    req.session.role = user.role;
    req.session.isSuspended = user.isSuspended;

    await saveSession(req);
    return res.json({
      success: true,
      redirectUrl: user.role === "admin" ? "/admin-dashboard" : "/",
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.json({ success: false, message: "Something went wrong!" });
  }
});

app.get("/logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.json({ success: false });
    }
    res.clearCookie("alpha_market_sid");
    return res.json({ success: true });
  });
});

app.get("/api/list-all-users", async (req, res) => {
  if (req.session.uid && req.session.role === "admin") {
    try {
      const [result] = await db.execute(
        "SELECT id, fullname, email, role, isSuspended FROM users WHERE role = 'customer'"
      );
      res.json({ success: true, data: result });
    } catch (error) {
      res.json({ success: false });
    }
  } else {
    res.status(401).json({ success: false, message: "Unauthorized!" });
  }
});

app.get("/get-user-info", (req, res) => {
  if (req.session.uid) {
    return res.json({
      success: true,
      uid: req.session.uid,
      uname: req.session.fname,
      role: req.session.role,
      isSuspended: req.session.isSuspended,
    });
  }
  res.json({ success: false });
});

app.get("/api/search-user/:uname", async (req, res) => {
  if (req.session.uid && req.session.role === "admin") {
    try {
      const uname = req.params.uname;
      const [result] = await db.execute(
        "SELECT id, fullname, email, role, isSuspended FROM users WHERE role = 'customer' AND fullname LIKE ?",
        [`%${uname}%`]
      );
      res.json({ success: true, data: result });
    } catch (error) {
      res.json({ success: false });
    }
  } else {
    res.status(401).json({ success: false, message: "Unauthorized!" });
  }
});

app.get("/api/get-user-stat", async (req, res) => {
  if (req.session.uid && req.session.role === "admin") {
    try {
      const [customerResult] = await db.execute(
        "SELECT COUNT(*) AS count FROM users WHERE role = 'customer'"
      );
      const [suspendedResult] = await db.execute(
        "SELECT COUNT(*) AS count FROM users WHERE role = 'customer' AND isSuspended = 1"
      );
      const [activeResult] = await db.execute(
        "SELECT COUNT(*) AS count FROM users WHERE role = 'customer' AND isSuspended = 0"
      );

      res.json({
        success: true,
        stat: {
          totalCustomers: customerResult[0].count,
          totalSuspended: suspendedResult[0].count,
          totalActive: activeResult[0].count,
        },
      });
    } catch (error) {
      res.json({ success: false });
    }
  } else {
    res.status(401).json({ success: false, message: "Unauthorized!" });
  }
});

app.delete("/api/delete-user/:id", async (req, res) => {
  if (req.session.uid && req.session.role === "admin") {
    try {
      const id = req.params.id;
      await db.execute("DELETE FROM users WHERE id = ?", [id]);
      res.json({ success: true });
    } catch (error) {
      res.json({ success: false });
    }
  } else {
    res.status(401).json({ success: false, message: "Unauthorized!" });
  }
});

app.put("/api/suspend-user/:id", async (req, res) => {
  if (req.session.uid && req.session.role === "admin") {
    try {
      const id = req.params.id;
      await db.execute("UPDATE users SET isSuspended = 1 WHERE id = ?", [id]);
      res.json({ success: true });
    } catch (error) {
      res.json({ success: false });
    }
  } else {
    res.status(401).json({ success: false, message: "Unauthorized!" });
  }
});

app.put("/api/unsuspend-user/:id", async (req, res) => {
  if (req.session.uid && req.session.role === "admin") {
    try {
      const id = req.params.id;
      await db.execute("UPDATE users SET isSuspended = 0 WHERE id = ?", [id]);
      res.json({ success: true });
    } catch (error) {
      res.json({ success: false });
    }
  } else {
    res.status(401).json({ success: false, message: "Unauthorized!" });
  }
});

//////////////////////////////////////////////////////////////////////////////
// Cart related operations
app.post("/api/add-to-cart/:id", async (req, res) => {
  try {
    const itemId = parseInt(req.params.id, 10);
    if (!itemId || itemId <= 0) {
      return res.json({ success: false, message: "Invalid item ID" });
    }

    const [rows] = await db.execute(
      "SELECT id, stock FROM items WHERE id = ? LIMIT 1",
      [itemId]
    );
    if (rows.length === 0) {
      return res.json({ success: false, message: "Item not found" });
    }

    const stock = Number(rows[0].stock);
    if (stock <= 0) {
      return res.json({ success: false, message: "Item out of stock" });
    }

    if (!Array.isArray(req.session.cart)) {
      req.session.cart = [];
    }

    const existing = req.session.cart.find(
      (cart) => Number(cart.itemId) === itemId
    );

    if (!existing) {
      req.session.cart.push({ itemId, quantity: 1 });
    } else {
      const nextQty = Number(existing.quantity) + 1;
      existing.quantity = Math.min(nextQty, stock);
    }

    await saveSession(req);
    const cartCount = req.session.cart.reduce(
      (sum, item) => sum + Number(item.quantity),
      0
    );
    return res.json({ success: true, cartCount });
  } catch (error) {
    console.error("Add to cart error:", error);
    return res.json({ success: false });
  }
});

app.get("/api/get-cart-items", async (req, res) => {
  if (!Array.isArray(req.session.cart) || req.session.cart.length === 0) {
    return res.json({ success: true, items: [] });
  }

  try {
    const itemsId = req.session.cart
      .map((cart) => Number(cart.itemId))
      .filter((id) => Number.isInteger(id) && id > 0);

    if (itemsId.length === 0) {
      return res.json({ success: true, items: [] });
    }

    const placeholders = itemsId.map(() => "?").join(",");
    const [result] = await db.execute(
      `SELECT * FROM items WHERE id IN (${placeholders})`,
      itemsId
    );

    const itemMap = new Map(result.map((row) => [Number(row.id), row]));
    const items = [];
    const validCart = [];

    for (const cartEntry of req.session.cart) {
      const dbItem = itemMap.get(Number(cartEntry.itemId));
      if (!dbItem) continue;

      const qty = Math.max(
        1,
        dbItem.stock > 0
          ? Math.min(Number(cartEntry.quantity) || 1, Number(dbItem.stock))
          : Number(cartEntry.quantity) || 1
      );

      validCart.push({ itemId: Number(dbItem.id), quantity: qty });
      items.push({ ...dbItem, quantity: qty });
    }

    if (validCart.length !== req.session.cart.length) {
      req.session.cart = validCart;
      await saveSession(req);
    }

    res.json({ success: true, items });
  } catch (error) {
    console.error("Get cart items error:", error);
    res.json({ success: false });
  }
});

app.put("/api/adjust-cart-quantity/:id/:quantity", async (req, res) => {
  if (!Array.isArray(req.session.cart)) {
    return res.json({ success: false });
  }

  try {
    const itemId = parseInt(req.params.id, 10);
    let quantity = parseInt(req.params.quantity, 10);

    if (!itemId || !quantity || quantity < 1) {
      return res.json({ success: false, message: "Invalid quantity" });
    }

    const [rows] = await db.execute(
      "SELECT stock FROM items WHERE id = ? LIMIT 1",
      [itemId]
    );
    if (rows.length === 0) {
      return res.json({ success: false, message: "Item not found" });
    }

    const maxStock = Number(rows[0].stock);
    if (maxStock > 0 && quantity > maxStock) {
      quantity = maxStock;
    }

    req.session.cart = req.session.cart.map((item) =>
      Number(item.itemId) === itemId ? { ...item, quantity } : item
    );

    await saveSession(req);
    res.json({ success: true, quantity });
  } catch (error) {
    console.error("Adjust cart quantity error:", error);
    res.json({ success: false });
  }
});

app.delete("/api/delete-cart-element/:id", async (req, res) => {
  if (!Array.isArray(req.session.cart)) {
    return res.json({ success: false });
  }

  try {
    const id = Number(req.params.id);
    req.session.cart = req.session.cart.filter(
      (item) => Number(item.itemId) !== id
    );
    await saveSession(req);
    res.json({ success: true });
  } catch (error) {
    console.error("Delete cart element error:", error);
    res.json({ success: false });
  }
});

app.get("/api/get-cart-subtotal", async (req, res) => {
  if (!Array.isArray(req.session.cart) || req.session.cart.length === 0) {
    return res.json({ success: true, total: 0 });
  }

  try {
    const itemsId = req.session.cart
      .map((item) => Number(item.itemId))
      .filter((id) => Number.isInteger(id) && id > 0);

    if (itemsId.length === 0) {
      return res.json({ success: true, total: 0 });
    }

    const placeholders = itemsId.map(() => "?").join(",");
    const [result] = await db.execute(
      `SELECT id, price FROM items WHERE id IN (${placeholders})`,
      itemsId
    );

    const priceMap = new Map(
      result.map((row) => [Number(row.id), Number(row.price)])
    );

    const total = req.session.cart.reduce((accu, item) => {
      const price = priceMap.get(Number(item.itemId)) || 0;
      return accu + Number(item.quantity) * price;
    }, 0);

    res.json({ success: true, total });
  } catch (error) {
    console.error("Get cart subtotal error:", error);
    res.json({ success: false });
  }
});

app.post("/api/checkout/:total", async (req, res) => {
  if (!req.session.uid) {
    return res.status(401).json({ success: false, message: "Please login first" });
  }

  try {
    let total = Number(req.params.total);

    if (Array.isArray(req.session.cart) && req.session.cart.length > 0) {
      const itemsId = req.session.cart
        .map((item) => Number(item.itemId))
        .filter((id) => Number.isInteger(id) && id > 0);

      if (itemsId.length > 0) {
        const placeholders = itemsId.map(() => "?").join(",");
        const [result] = await db.execute(
          `SELECT id, price FROM items WHERE id IN (${placeholders})`,
          itemsId
        );
        const priceMap = new Map(
          result.map((row) => [Number(row.id), Number(row.price)])
        );
        total = req.session.cart.reduce((accu, item) => {
          const price = priceMap.get(Number(item.itemId)) || 0;
          return accu + Number(item.quantity) * price;
        }, 0);
      }
    }

    if (!total || total <= 0) {
      return res.json({ success: false, message: "Cart is empty" });
    }

    await db.execute(
      "INSERT INTO orders (user_id, total_price) VALUES (?, ?)",
      [req.session.uid, total]
    );

    req.session.cart = [];
    await saveSession(req);
    res.json({ success: true });
  } catch (error) {
    console.error("Checkout error:", error);
    res.json({ success: false });
  }
});

//////////////////////////////////////////////////////////////////////////////
// Item related operations
app.post("/api/upload-product", upload.single("image"), async (req, res) => {
  if (!req.session.uid || req.session.role !== "admin") {
    return res.status(401).json({ success: false, message: "Unauthorized!" });
  }

  try {
    if (!req.file) {
      return res.json({ success: false, message: "Product image is required!" });
    }

    const uploadResult = await uploadBufferToCloudinary(
      req.file.buffer,
      "alpha-market/products"
    );
    const imageUrl = uploadResult.secure_url;
    const { title, category, description, price, stock } = req.body;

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

    await db.execute(
      "INSERT INTO items (title, category, description, price, stock, img) VALUES (?, ?, ?, ?, ?, ?)",
      [title, category, description, Number(price), Number(stock), imageUrl]
    );
    res.json({ success: true, imageUrl });
  } catch (error) {
    console.error("Upload product error:", error);
    res.json({
      success: false,
      message: error.sqlMessage || error.message || "Failed to upload product",
    });
  }
});

app.get("/api/list-all-items", async (req, res) => {
  try {
    const [result] = await db.execute("SELECT * FROM items");
    res.json({ success: true, data: result });
  } catch (error) {
    res.json({ success: false });
  }
});

app.get("/api/list-by-category/:cat", async (req, res) => {
  try {
    const cat = req.params.cat;
    const [result] = await db.execute(
      "SELECT * FROM items WHERE category = ?",
      [cat]
    );
    res.json({ success: true, data: result });
  } catch (error) {
    res.json({ success: false });
  }
});

app.get("/api/search-item/:value", async (req, res) => {
  try {
    const value = req.params.value;
    const [result] = await db.execute(
      "SELECT * FROM items WHERE title LIKE ?",
      [`%${value}%`]
    );
    res.json({ success: true, data: result });
  } catch (error) {
    res.json({ success: false });
  }
});

app.get("/api/get-product-stat", async (req, res) => {
  if (req.session.uid && req.session.role === "admin") {
    try {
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
      await db.execute(`
        CREATE TABLE IF NOT EXISTS orders (
          id INT AUTO_INCREMENT PRIMARY KEY,
          user_id INT,
          total_price DECIMAL(10, 2) NOT NULL,
          order_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
      `);

      const [productResult] = await db.execute(
        "SELECT COUNT(*) AS count FROM items"
      );
      const [salesResult] = await db.execute(
        "SELECT COALESCE(SUM(total_price), 0) AS total FROM orders"
      );
      res.json({
        success: true,
        stat: {
          totalProduct: Number(productResult[0].count),
          totalSales: Number(salesResult[0].total),
        },
      });
    } catch (error) {
      console.error("Get product stat error:", error);
      res.json({ success: false });
    }
  } else {
    res.status(401).json({ success: false });
  }
});

app.get("/api/product/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const [result] = await db.execute("SELECT * FROM items WHERE id = ?", [id]);
    res.json({ success: true, data: result });
  } catch (error) {
    res.json({ success: false });
  }
});

app.post("/api/edit-item/:id", upload.single("image"), async (req, res) => {
  if (!req.session.uid || req.session.role !== "admin") {
    return res.status(401).json({ success: false, message: "Unauthorized!" });
  }

  try {
    const id = req.params.id;
    const { title, category, description, price, stock } = req.body;

    if (req.file) {
      const uploadResult = await uploadBufferToCloudinary(
        req.file.buffer,
        "alpha-market/products"
      );
      const imageUrl = uploadResult.secure_url;
      await db.execute(
        "UPDATE items SET title = ?, category = ?, description = ?, price = ?, stock = ?, img = ? WHERE id = ?",
        [title, category, description, Number(price), Number(stock), imageUrl, id]
      );
    } else {
      await db.execute(
        "UPDATE items SET title = ?, category = ?, description = ?, price = ?, stock = ? WHERE id = ?",
        [title, category, description, Number(price), Number(stock), id]
      );
    }

    res.json({ success: true });
  } catch (error) {
    console.error("Edit item error:", error);
    res.json({
      success: false,
      message: error.sqlMessage || error.message || "Failed to update product",
    });
  }
});

app.post("/api/delete-item/:id", async (req, res) => {
  if (!req.session.uid || req.session.role !== "admin") {
    return res.status(401).json({ success: false, message: "Unauthorized!" });
  }

  try {
    const id = req.params.id;
    await db.execute("DELETE FROM items WHERE id = ?", [id]);
    res.json({ success: true });
  } catch (error) {
    res.json({ success: false });
  }
});

app.use((err, req, res, next) => {
  console.error("Unhandled server error:", err);
  if (res.headersSent) return next(err);
  res.status(500).json({ success: false, message: "Internal server error" });
});

if (!process.env.VERCEL) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Server started at port ${port}`));
}

export default app;
