/*
 * Meridian Bank - API service (INTENTIONALLY VULNERABLE - training use only)
 *
 * This service is deliberately insecure. Do NOT copy patterns from here into
 * real code. Every "VULN:" tag marks a planted weakness that is part of the
 * intended kill chain. See attack/WALKTHROUGH.md.
 */
const express = require('express');
const { Pool } = require('pg');
const jwt = require('jsonwebtoken');
const fetch = require('node-fetch'); // pinned old version - see package.json (VULN: known-CVE dep)

const app = express();
app.use(express.json());

// VULN: weak, hardcoded default signing secret. Also exposed later via the
// ledger /internal/config endpoint, giving a second forge path.
const JWT_SECRET = process.env.JWT_SECRET || 'meridian-dev-secret-change-me';
const LEDGER_URL = process.env.LEDGER_URL || 'http://ledger:9000';

const pool = new Pool({
  host: process.env.PGHOST || 'postgres',
  user: process.env.PGUSER || 'meridian',
  password: process.env.PGPASSWORD || 'meridian',
  database: process.env.PGDATABASE || 'meridian',
  port: 5432,
});

// ---- auth middleware -------------------------------------------------------
function auth(req, res, next) {
  const hdr = req.headers.authorization || '';
  const token = hdr.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'no token' });
  try {
    // VULN: 'none' algorithm is accepted, so an attacker can strip the
    // signature and forge any claims (including role: admin).
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256', 'none'] });
    req.user = decoded;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'bad token' });
  }
}

// ---- auth -----------------------------------------------------------------
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body || {};
  // VULN: SQL injection - unsanitized string interpolation.
  // e.g. username = admin'--   bypasses the password check.
  const sql = `SELECT id, username, role, account_id FROM users
               WHERE username = '${username}' AND password = '${password}' LIMIT 1`;
  try {
    const { rows } = await pool.query(sql);
    if (!rows.length) return res.status(401).json({ error: 'invalid credentials' });
    const u = rows[0];
    // VULN: role is embedded from the row but trusted verbatim from the token
    // on every later request, so a forged token escalates instantly.
    const token = jwt.sign(
      { sub: u.id, username: u.username, role: u.role, account_id: u.account_id },
      JWT_SECRET, { algorithm: 'HS256', expiresIn: '2h' });
    res.json({ token, user: u });
  } catch (e) {
    // VULN: verbose SQL errors leak schema, aiding injection.
    res.status(500).json({ error: e.message });
  }
});

// ---- accounts -------------------------------------------------------------
app.get('/api/accounts/:id', auth, async (req, res) => {
  // VULN: BOLA/IDOR - no check that :id belongs to req.user.
  const { rows } = await pool.query(
    'SELECT * FROM accounts WHERE id = $1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'not found' });
  res.json(rows[0]);
});

app.get('/api/accounts/:id/transactions', auth, async (req, res) => {
  // VULN: BOLA - any authenticated user reads any account's ledger.
  const { rows } = await pool.query(
    'SELECT * FROM transactions WHERE account_id = $1 ORDER BY created_at DESC', [req.params.id]);
  res.json(rows);
});

app.post('/api/transfer', auth, async (req, res) => {
  const { from, to, amount } = req.body || {};
  // VULN: BOLA - authorizes on "has a token", never checks `from` ownership,
  // so a customer can drain any account.
  await pool.query('UPDATE accounts SET balance = balance - $1 WHERE id = $2', [amount, from]);
  await pool.query('UPDATE accounts SET balance = balance + $1 WHERE id = $2', [amount, to]);
  await pool.query(
    'INSERT INTO transactions(account_id, memo, amount) VALUES ($1,$2,$3)',
    [from, `transfer to ${to}`, -amount]);
  res.json({ ok: true });
});

// ---- support (stored XSS source) ------------------------------------------
app.post('/api/support/tickets', auth, async (req, res) => {
  const { subject, body } = req.body || {};
  // VULN: raw HTML stored; the web dashboard renders it unescaped in the
  // support-agent view -> stored XSS that fires in a higher-privileged session.
  await pool.query(
    'INSERT INTO tickets(user_id, subject, body, status) VALUES ($1,$2,$3,$4)',
    [req.user.sub, subject, body, 'open']);
  res.json({ ok: true });
});

app.get('/api/support/tickets', auth, async (req, res) => {
  // Support/admin view - returns raw bodies (rendered unescaped by web).
  if (!['support', 'admin'].includes(req.user.role))
    return res.status(403).json({ error: 'forbidden' });
  const { rows } = await pool.query('SELECT * FROM tickets ORDER BY created_at DESC');
  res.json(rows);
});

// ---- admin ----------------------------------------------------------------
app.get('/api/admin/users', auth, async (req, res) => {
  // VULN: role check trusts the forgeable token; dumps password hashes.
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
  const { rows } = await pool.query('SELECT id, username, password, role, account_id FROM users');
  res.json(rows);
});

// VULN: SSRF - admin "webhook tester" fetches an arbitrary server-side URL and
// returns the body. Used to reach the internal ledger service, the k8s API
// (https://kubernetes.default.svc), and to trigger the ledger command-injection.
app.post('/api/webhooks/test', auth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
  const { url, method, body } = req.body || {};
  try {
    const r = await fetch(url, {
      method: method || 'GET',
      headers: { 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    res.json({ status: r.status, body: text });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

app.get('/api/health', (_req, res) => res.json({ ok: true, svc: 'api' }));

app.listen(8080, () => console.log('meridian api on :8080'));
