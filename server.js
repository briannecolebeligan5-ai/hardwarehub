require('dotenv').config();
const express = require('express'), { Pool } = require('pg'), bcrypt = require('bcryptjs'), jwt = require('jsonwebtoken'), path = require('path');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const COLORS = ['#f2e4b5','#cfe3ea','#e2dfd8','#f5d9c8','#dcd0ee','#cfe9d9'];
const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const bad = (status, msg) => Object.assign(new Error(msg), { status });
const wrap = fn => (req, res) => fn(req, res).catch(e => {
  if (e.status) return res.status(e.status).json({ error: e.message });
  console.error(e); res.status(500).json({ error: 'Something went wrong on the server.' });
});
const auth = (req, res, next) => {
  try { req.user = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), SECRET); next(); }
  catch { res.status(401).json({ error: 'Please log in again.' }); }
};
const adminOnly = (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admins only.' });
const pub = u => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, address: u.address, role: u.role });
const sign = u => jwt.sign({ id: u.id, role: u.role }, SECRET, { expiresIn: '7d' });

// ---- Auth ----
app.post('/api/auth/signup', wrap(async (req, res) => {
  const { name, email, phone, address, password } = req.body;
  const username = String(name || '').trim().toLowerCase();
  if (!username || !password || password.length < 6)
    throw bad(400, 'Enter your username and a password of at least 6 characters.');
  try {
    const loginEmail = email && email.includes('@') ? email.trim() : username + '@hardwarehub.local';
    const existing = (await pool.query('SELECT id FROM users WHERE lower(name)=lower($1) OR lower(email)=lower($2)', [String(name).trim(), loginEmail])).rows[0];
    if (existing) throw bad(409, 'That username is already registered.');
    const r = await pool.query('INSERT INTO users(name,email,password_hash,phone,address) VALUES($1,lower($2),$3,$4,$5) RETURNING *',
      [String(name).trim(), loginEmail, await bcrypt.hash(password, 10), phone || '', address || '']);
    res.json({ user: pub(r.rows[0]) });
  } catch (e) { if (e.code === '23505') throw bad(409, 'That username is already registered.'); throw e; }
}));
app.post('/api/auth/login', wrap(async (req, res) => {
  const { login, password, role } = req.body;
  const loginValue = String(login || '').trim().toLowerCase();
  const u = (await pool.query("SELECT * FROM users WHERE lower(email)=lower($1) OR lower(name)=lower($1)", [loginValue])).rows[0];
  if (!u || !(await bcrypt.compare(password || '', u.password_hash)) || (role === 'admin') !== (u.role === 'admin'))
    throw bad(401, 'Wrong login or password.');
  res.json({ token: sign(u), user: pub(u) });
}));
app.get('/api/me', auth, wrap(async (req, res) => {
  const u = (await pool.query('SELECT * FROM users WHERE id=$1', [req.user.id])).rows[0];
  if (!u) throw bad(401, 'Please log in again.');
  res.json(pub(u));
}));
app.put('/api/me', auth, wrap(async (req, res) => {
  const { name, phone, address } = req.body;
  const r = await pool.query('UPDATE users SET name=COALESCE(NULLIF($1,\'\'),name), phone=$2, address=$3 WHERE id=$4 RETURNING *',
    [name || '', phone || '', address || '', req.user.id]);
  res.json(pub(r.rows[0]));
}));

// ---- Products ----
app.get('/api/products', auth, wrap(async (req, res) => {
  res.json((await pool.query('SELECT id,sku,name,category,price,stock,low_alert,color,image FROM products WHERE is_active ORDER BY id')).rows);
}));

// ---- Orders ----
const ORD = `SELECT o.code,o.user_id,o.method,o.status,o.total,u.name AS customer,
  (SELECT string_agg(p.name, ', ') FROM order_items i JOIN products p ON p.id=i.product_id WHERE i.order_id=o.id) AS items
  FROM orders o JOIN users u ON u.id=o.user_id`;
app.get('/api/orders/mine', auth, wrap(async (req, res) => {
  res.json((await pool.query(ORD + ' WHERE o.user_id=$1 ORDER BY o.id DESC', [req.user.id])).rows);
}));
app.post('/api/orders', auth, wrap(async (req, res) => {
  const { items, method, name, phone, email } = req.body;
  if (!Array.isArray(items) || !items.length) throw bad(400, 'Your cart is empty.');
  if (!['Pick up', 'Delivery'].includes(method)) throw bad(400, 'Choose pick up or delivery.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let sub = 0; const lines = [];
    for (const it of items) {
      const qty = parseInt(it.qty, 10);
      const p = (await client.query('SELECT id,name,price,stock FROM products WHERE id=$1 AND is_active FOR UPDATE', [it.product_id])).rows[0];
      if (!p || !(qty > 0)) throw bad(400, 'One of the items is no longer available.');
      if (p.stock < qty) throw bad(400, `Not enough stock for ${p.name}. Only ${p.stock} left.`);
      sub += qty * Number(p.price); lines.push([p.id, qty, p.price]);
      await client.query('UPDATE products SET stock=stock-$1 WHERE id=$2', [qty, p.id]);
    }
    const fee = method === 'Delivery' ? 120 : 0;
    const code = 'HW-' + (await client.query("SELECT nextval('order_code_seq') AS n")).rows[0].n;
    const o = (await client.query(
      'INSERT INTO orders(code,user_id,method,delivery_fee,total,contact_name,contact_phone,contact_email) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,code',
      [code, req.user.id, method, fee, sub + fee, name || '', phone || '', email || ''])).rows[0];
    for (const l of lines) await client.query('INSERT INTO order_items(order_id,product_id,qty,unit_price) VALUES($1,$2,$3,$4)', [o.id, ...l]);
    await client.query('COMMIT');
    res.json({ code: o.code, total: sub + fee });
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}));

// ---- Admin ----
const A = [auth, adminOnly];
app.get('/api/admin/orders', A, wrap(async (req, res) => res.json((await pool.query(ORD + ' ORDER BY o.id DESC')).rows)));
app.put('/api/admin/orders/:code/status', A, wrap(async (req, res) => {
  if (!['Pending', 'Approved', 'Completed'].includes(req.body.status)) throw bad(400, 'Invalid status.');
  await pool.query('UPDATE orders SET status=$1 WHERE code=$2', [req.body.status, req.params.code]);
  res.json({ ok: true });
}));
const prodBody = b => {
  const price = Number(b.price), stock = parseInt(b.stock, 10), low = parseInt(b.low_alert, 10);
  if (!b.name || !(price >= 0) || !(stock >= 0)) throw bad(400, 'Enter a name, a price, and a stock quantity of 0 or more.');
  const img = typeof b.image === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(b.image) && b.image.length < 800000 ? b.image : null;
  return [b.name.trim(), (b.category || 'General').trim(), (b.sku || 'HH-' + Date.now().toString().slice(-6)).trim(), price, stock, low >= 0 ? low : 5, img];
};
const dupe = e => { if (e.code === '23505') throw bad(409, 'That SKU already exists.'); throw e; };
app.post('/api/admin/products', A, wrap(async (req, res) => {
  const v = prodBody(req.body);
  try { res.json((await pool.query('INSERT INTO products(name,category,sku,price,stock,low_alert,image,color) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id', [...v, COLORS[Math.floor(Math.random() * COLORS.length)]])).rows[0]); }
  catch (e) { dupe(e); }
}));
app.put('/api/admin/products/:id', A, wrap(async (req, res) => {
  const v = prodBody(req.body);
  try { await pool.query('UPDATE products SET name=$1,category=$2,sku=$3,price=$4,stock=$5,low_alert=$6,image=$7 WHERE id=$8 AND is_active', [...v, req.params.id]); res.json({ ok: true }); }
  catch (e) { dupe(e); }
}));
app.delete('/api/admin/products/:id', A, wrap(async (req, res) => {
  await pool.query('UPDATE products SET is_active=FALSE WHERE id=$1', [req.params.id]); // soft delete keeps order history
  res.json({ ok: true });
}));
app.get('/api/admin/customers', A, wrap(async (req, res) => {
  res.json((await pool.query("SELECT id,name,phone,address FROM users WHERE role='customer' ORDER BY name")).rows);
}));
app.get('/api/admin/stats', A, wrap(async (req, res) => {
  const r = (await pool.query("SELECT COALESCE(SUM(total),0) AS revenue, COUNT(*) FILTER (WHERE status='Completed') AS completed FROM orders WHERE status IN ('Approved','Completed')")).rows[0];
  const c = (await pool.query("SELECT p.category, SUM(i.qty*i.unit_price) AS amt FROM order_items i JOIN products p ON p.id=i.product_id JOIN orders o ON o.id=i.order_id WHERE o.status IN ('Approved','Completed') GROUP BY p.category ORDER BY amt DESC LIMIT 4")).rows;
  const tot = c.reduce((a, x) => a + Number(x.amt), 0) || 1;
  res.json({ revenue: Number(r.revenue), completed: Number(r.completed), cats: c.map(x => [x.category, Math.round(100 * x.amt / tot)]) });
}));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`HardwareHub running at http://localhost:${port}`));
