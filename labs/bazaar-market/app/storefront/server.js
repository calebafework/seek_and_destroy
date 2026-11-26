/*
 * Bazaar - storefront (INTENTIONALLY VULNERABLE - training only)  [PATH A]
 *
 * Buyer-facing store pages. Sellers "customize" their storefront with a theme
 * string that is rendered through Nunjucks via renderString WITHOUT sandboxing.
 *   - {{ 7*7 }} in a theme confirms server-side template injection      [B01]
 *   - the SSTI escalates to RCE in this pod (known Nunjucks gadget),
 *     and this pod's ServiceAccount is the Path-A cluster landing.
 */
const express = require('express');
const nunjucks = require('nunjucks');
const app = express();
app.use(express.json());

// Seller-controlled theme templates (in-memory). Default is innocuous.
const themes = {
  acme: '<h1>{{ store }}</h1><p>Welcome to our shop. Featured: {{ featured }}</p>',
};

nunjucks.configure({ autoescape: true }); // autoescape guards OUTPUT, not the
                                          // template source -> SSTI still works.

app.get('/health', (_req, res) => res.json({ ok: true, svc: 'storefront' }));

// VULN: a seller sets the raw template for their store page.
app.post('/seller/:store/theme', (req, res) => {
  themes[req.params.store] = String((req.body && req.body.template) || '');
  res.json({ ok: true, store: req.params.store });
});

// VULN: the stored theme is compiled and rendered as a template at request time.
app.get('/store/:store', (req, res) => {
  const tpl = themes[req.params.store];
  if (tpl == null) return res.status(404).send('no such store');
  try {
    const html = nunjucks.renderString(tpl, { store: req.params.store, featured: 'Blue Widget' });
    res.type('html').send(html);
  } catch (e) {
    res.status(500).send('render error: ' + e.message);
  }
});

app.listen(3000, () => console.log('bazaar storefront on :3000'));
