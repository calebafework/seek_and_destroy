/*
 * Bazaar - vendor API (INTENTIONALLY VULNERABLE - training only)  [PATH C]
 *
 * GraphQL API for sellers. Planted weaknesses:
 *   - introspection left ENABLED (schema is fully discoverable)       [B05]
 *   - updateProfile does MASS ASSIGNMENT: a buyer can set their own
 *     role / isPlatformAdmin by sending those fields in `patch`       [B06]
 *   - the admin-only `diagnostics` resolver does a server-side fetch
 *     of an arbitrary URL (SSRF), used to reach the payments service  [B07]
 */
const express = require('express');
const fetch = require('node-fetch');
const {
  graphql, GraphQLSchema, GraphQLObjectType, GraphQLString, GraphQLBoolean, GraphQLNonNull,
} = require('graphql');

const PAYMENTS_URL = process.env.PAYMENTS_URL || 'http://payments:7000';

// in-memory store
const users = {
  '1': { id: '1', email: 'seller@bazaar.test', password: 'storepass', role: 'seller', isPlatformAdmin: false },
};
let nextId = 2;
const tokens = {}; // token -> userId

function userFromReq(req) {
  const t = req.headers['x-token'];
  return t && tokens[t] ? users[tokens[t]] : null;
}

const UserType = new GraphQLObjectType({
  name: 'User',
  fields: {
    id: { type: GraphQLString },
    email: { type: GraphQLString },
    role: { type: GraphQLString },
    isPlatformAdmin: { type: GraphQLBoolean },
  },
});

const schema = new GraphQLSchema({
  query: new GraphQLObjectType({
    name: 'Query',
    fields: {
      me: { type: UserType, resolve: (_s, _a, ctx) => ctx.user },
      // VULN: SSRF - admin-only server-side fetch of any URL. Reach the
      // ClusterIP-only payments service: diagnostics(url:"http://payments:7000/internal/keys")
      diagnostics: {
        type: GraphQLString,
        args: { url: { type: new GraphQLNonNull(GraphQLString) } },
        resolve: async (_s, { url }, ctx) => {
          if (!ctx.user || !ctx.user.isPlatformAdmin) throw new Error('forbidden: platform admin only');
          const r = await fetch(url);
          return await r.text();
        },
      },
    },
  }),
  mutation: new GraphQLObjectType({
    name: 'Mutation',
    fields: {
      register: {
        type: GraphQLString,
        args: { email: { type: new GraphQLNonNull(GraphQLString) }, password: { type: new GraphQLNonNull(GraphQLString) } },
        resolve: (_s, { email, password }) => {
          const id = String(nextId++);
          users[id] = { id, email, password, role: 'buyer', isPlatformAdmin: false };
          return 'registered:' + id;
        },
      },
      login: {
        type: GraphQLString,
        args: { email: { type: new GraphQLNonNull(GraphQLString) }, password: { type: new GraphQLNonNull(GraphQLString) } },
        resolve: (_s, { email, password }) => {
          const u = Object.values(users).find(u => u.email === email && u.password === password);
          if (!u) throw new Error('invalid credentials');
          const tok = 'tok_' + Math.random().toString(36).slice(2);
          tokens[tok] = u.id;
          return tok;
        },
      },
      // VULN: MASS ASSIGNMENT - `patch` is a JSON blob merged wholesale onto the
      // user record. Intended for email/display name; nothing stops a buyer from
      // sending {"isPlatformAdmin":true,"role":"admin"} to escalate.
      updateProfile: {
        type: UserType,
        args: { patch: { type: new GraphQLNonNull(GraphQLString) } },
        resolve: (_s, { patch }, ctx) => {
          if (!ctx.user) throw new Error('unauthenticated');
          Object.assign(ctx.user, JSON.parse(patch));
          return ctx.user;
        },
      },
    },
  }),
});

const app = express();
app.use(express.json());

app.get('/health', (_req, res) => res.json({ ok: true, svc: 'vendor-api' }));

// VULN: introspection is NOT disabled, so the full schema (incl. diagnostics)
// is discoverable with a standard __schema query.
app.post('/graphql', async (req, res) => {
  const { query, variables } = req.body || {};
  const result = await graphql({
    schema, source: query || '', variableValues: variables,
    contextValue: { user: userFromReq(req) },
  });
  res.json(result);
});

app.listen(8080, () => console.log('bazaar vendor-api on :8080'));
