/*
 * Bazaar - payments service (INTENTIONALLY VULNERABLE - training only)
 *
 * This service holds the crown jewel: a (fake) live payments API key, injected
 * from a Kubernetes Secret. It is ClusterIP-only. The three attack paths all
 * converge on reading this key and/or the Secret behind it. See WALKTHROUGH.md.
 */
const express = require('express');
const app = express();
app.use(express.json());

// VULN: the crown-jewel key is read from env (sourced from a k8s Secret that is
// cluster-readable by over-permissioned SAs). Fake value, realistic shape.
const STRIPE_LIVE_KEY = process.env.STRIPE_LIVE_KEY || 'sk_live_FAKE_bazaar_0000';

app.get('/internal/health', (_req, res) => res.json({ ok: true, svc: 'payments' }));

// VULN: no authentication on an internal settlement endpoint. Anyone who can
// reach this service in-cluster (e.g. via SSRF or a foothold pod) gets the key.
app.get('/internal/keys', (_req, res) => {
  res.json({ provider: 'stripe', mode: 'live', key: STRIPE_LIVE_KEY });
});

app.post('/internal/settle', (req, res) => {
  const { orderId, amount } = req.body || {};
  res.json({ ok: true, orderId, amount, settledWith: STRIPE_LIVE_KEY.slice(0, 12) + '...' });
});

app.listen(7000, () => console.log('bazaar payments on :7000'));
