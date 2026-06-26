import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import Database from 'better-sqlite3';
import webpush from 'web-push';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'change-me-in-production';

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const db = new Database(path.join(__dirname, 'parts.db'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  part_name TEXT NOT NULL,
  part_number TEXT,
  equipment TEXT,
  priority TEXT NOT NULL DEFAULT 'normal',
  quantity INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  requested_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(requested_by) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  endpoint TEXT UNIQUE NOT NULL,
  subscription_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id)
);
`);

const adminEmail = process.env.ADMIN_EMAIL || 'admin@example.com';
const adminPass = process.env.ADMIN_PASSWORD || 'admin12345';
const userExists = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
if (!userExists) {
  db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)')
    .run('Admin', adminEmail, bcrypt.hashSync(adminPass, 10), 'admin');
  console.log(`Seeded admin login: ${adminEmail} / ${adminPass}`);
}

const publicVapidKey = process.env.VAPID_PUBLIC_KEY || '';
const privateVapidKey = process.env.VAPID_PRIVATE_KEY || '';
if (publicVapidKey && privateVapidKey) {
  webpush.setVapidDetails('mailto:admin@example.com', publicVapidKey, privateVapidKey);
}

function sign(user) {
  return jwt.sign({ id: user.id, name: user.name, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
}

function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Missing token' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

async function sendNotification(title, body, requestId) {
  if (!publicVapidKey || !privateVapidKey) return;
  const rows = db.prepare('SELECT subscription_json FROM push_subscriptions').all();
  await Promise.allSettled(rows.map(row => webpush.sendNotification(
    JSON.parse(row.subscription_json),
    JSON.stringify({ title, body, url: `/app.html#/requests/${requestId}` })
  )));
}

app.get('/api/health', (_, res) => res.json({ ok: true }));
app.get('/api/vapid-public-key', (_, res) => res.json({ publicKey: publicVapidKey }));

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').toLowerCase());
  if (!user || !bcrypt.compareSync(password || '', user.password_hash)) {
    return res.status(401).json({ error: 'Wrong email or password' });
  }
  res.json({ token: sign(user), user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

app.get('/api/me', auth, (req, res) => res.json({ user: req.user }));

app.get('/api/requests', auth, (req, res) => {
  const rows = db.prepare(`SELECT r.*, u.name as requester FROM requests r LEFT JOIN users u ON u.id = r.requested_by ORDER BY r.created_at DESC`).all();
  res.json({ requests: rows });
});

app.post('/api/requests', auth, async (req, res) => {
  const { partName, partNumber, equipment, priority, quantity, notes } = req.body;
  if (!partName || !String(partName).trim()) return res.status(400).json({ error: 'Part name is required' });
  const result = db.prepare(`INSERT INTO requests (part_name,part_number,equipment,priority,quantity,notes,requested_by) VALUES (?,?,?,?,?,?,?)`)
    .run(String(partName).trim(), partNumber || '', equipment || '', priority || 'normal', Number(quantity || 1), notes || '', req.user.id);
  const item = db.prepare('SELECT * FROM requests WHERE id = ?').get(result.lastInsertRowid);
  await sendNotification('New parts request', `${req.user.name} requested ${item.part_name}`, item.id);
  res.status(201).json({ request: item });
});

app.patch('/api/requests/:id', auth, async (req, res) => {
  const allowed = ['new','reviewing','ordered','received','closed'];
  const status = req.body.status;
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const result = db.prepare(`UPDATE requests SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(status, req.params.id);
  if (!result.changes) return res.status(404).json({ error: 'Not found' });
  const item = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  await sendNotification('Parts request updated', `${item.part_name} is now ${status}`, item.id);
  res.json({ request: item });
});

app.post('/api/push/subscribe', auth, (req, res) => {
  const sub = req.body;
  if (!sub?.endpoint) return res.status(400).json({ error: 'Bad subscription' });
  db.prepare(`INSERT OR REPLACE INTO push_subscriptions (user_id,endpoint,subscription_json) VALUES (?,?,?)`)
    .run(req.user.id, sub.endpoint, JSON.stringify(sub));
  res.json({ ok: true });
});

app.get('*', (_, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.listen(PORT, () => console.log(`Parts Requests app running on http://localhost:${PORT}`));
