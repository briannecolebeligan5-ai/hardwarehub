require('dotenv').config();
const fs = require('fs'), bcrypt = require('bcryptjs'), { Pool } = require('pg');
const seed = [
  ['HH-1001','Claw hammer 16 oz','Hand tools',285,24,5,'#f2e4b5'],
  ['HH-1002','Cordless drill 12V','Power tools',2450,4,5,'#cfe3ea'],
  ['HH-1003','Portland cement 40kg','Masonry',265,60,10,'#e2dfd8'],
  ['HH-1004','Wood screw 100pcs','Fasteners',120,86,20,'#f5d9c8'],
  ['HH-1005','Exterior paint 4L','Paint',980,12,5,'#dcd0ee'],
  ['HH-1006','PVC pipe 3m','Plumbing',210,30,5,'#cfe9d9']
];
(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query(fs.readFileSync(__dirname + '/schema.sql', 'utf8'));
  const adminHash = await bcrypt.hash('admin123', 10);
  const admin = (await pool.query("SELECT id FROM users WHERE email='admin'")).rows[0];
  if (admin)
    await pool.query("UPDATE users SET name='Admin', password_hash=$1, role='admin' WHERE id=$2", [adminHash, admin.id]);
  else
    await pool.query("INSERT INTO users(name,email,password_hash,role) VALUES('Admin','admin',$1,'admin')", [adminHash]);

  const customerHash = await bcrypt.hash('password', 10);
  const customer = (await pool.query("SELECT id FROM users WHERE email='luffy'")).rows[0];
  if (customer)
    await pool.query("UPDATE users SET name='Luffy', password_hash=$1, role='customer' WHERE id=$2", [customerHash, customer.id]);
  else
    await pool.query("INSERT INTO users(name,email,password_hash,phone,address,role) VALUES('Luffy','luffy',$1,'','', 'customer')", [customerHash]);
  if (!(await pool.query('SELECT 1 FROM products')).rowCount)
    for (const s of seed) await pool.query('INSERT INTO products(sku,name,category,price,stock,low_alert,color) VALUES($1,$2,$3,$4,$5,$6,$7)', s);
  console.log('Database ready. Admin: admin / admin123 | Customer: luffy / password');
  await pool.end();
})().catch(e => { console.error('Setup failed:', e.message); process.exit(1); });
