/*
 * Meridian Bank - web frontend (INTENTIONALLY VULNERABLE)
 * Serves the dashboard and proxies /api/* to the api service. The support
 * inbox renders ticket bodies unescaped (stored XSS), and /search reflects
 * its query unescaped (reflected XSS).
 */
const express = require('express');
const fetch = require('node-fetch');
const path = require('path');
const app = express();
app.use(express.json());

const API = process.env.API_URL || 'http://api:8080';

// transparent proxy so the SPA can call /api/* same-origin
app.use('/api', async (req, res) => {
  try {
    const r = await fetch(API + req.originalUrl, {
      method: req.method,
      headers: { 'content-type': 'application/json', authorization: req.headers.authorization || '' },
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : JSON.stringify(req.body),
    });
    const text = await r.text();
    res.status(r.status).type('application/json').send(text);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

// VULN: reflected XSS - query echoed into HTML without escaping.
app.get('/search', (req, res) => {
  const q = req.query.q || '';
  res.type('html').send(
    `<!doctype html><body style="font-family:system-ui;padding:2rem">
     <a href="/">&larr; back</a><h2>Search results for: ${q}</h2>
     <p>No transactions matched.</p></body>`);
});

app.get('/health', (_req, res) => res.json({ ok: true, svc: 'web' }));
app.use(express.static(path.join(__dirname, 'public')));
app.listen(3000, () => console.log('meridian web on :3000'));
