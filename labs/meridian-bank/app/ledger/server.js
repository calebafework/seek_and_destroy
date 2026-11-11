/*
 * Meridian Bank - internal ledger service (INTENTIONALLY VULNERABLE)
 *
 * Not exposed via ingress (ClusterIP only). It is only reachable from inside
 * the cluster - which is exactly why the SSRF in the api service is valuable.
 * This pod carries the over-permissioned ServiceAccount (see chart/rbac.yaml),
 * so a shell here is the pivot into Kubernetes.
 */
const express = require('express');
const { execSync } = require('child_process');
const app = express();
app.use(express.json());

app.get('/internal/health', (_req, res) => res.json({ ok: true, svc: 'ledger' }));

// VULN: information disclosure - dumps the full environment, including
// PG credentials and the JWT signing secret. Reachable via the api SSRF.
app.get('/internal/config', (_req, res) => {
  res.json({ env: process.env });
});

// VULN: OS command injection - "report name" is concatenated into a shell
// command. Reachable through the api SSRF (POST from the webhook tester),
// yielding RCE inside the ledger pod -> read the mounted SA token.
app.post('/internal/report', (req, res) => {
  const name = (req.body && req.body.name) || 'daily';
  try {
    const out = execSync(`echo "generating report: ${name}"`).toString();
    res.json({ ok: true, out });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.listen(9000, () => console.log('meridian ledger on :9000'));
