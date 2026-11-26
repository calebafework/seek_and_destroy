#!/usr/bin/env ts-node
/*
 * Bazaar lab checker (run by the vulnlab Worker). Same shape as lab 1.
 *   invariants - assert all THREE paths deployed + exploitable (CI/deploy gate).
 *   progress   - state-poll the unfakeable convergence objectives for scoring.
 *
 * Requires: kubectl on PATH, KUBECONFIG -> session cluster, Node 18+ (global fetch).
 */
import { execFileSync } from "node:child_process";

const NS = process.env.LAB_NAMESPACE || "bazaar";
const STORE = process.env.STOREFRONT_URL || "http://127.0.0.1:30080";
const VENDOR = process.env.VENDOR_URL || "http://127.0.0.1:30081";
const ASSETS = process.env.ASSETS_URL || "http://127.0.0.1:30082";
const BUCKET = process.env.ASSETS_BUCKET || "bazaar-assets";
const PROOF_NS = "kube-system";
const PROOF_CM = "bazaar-pwned";

function kubectl(args: string[]): string {
  return execFileSync("kubectl", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
function canI(sa: string, verb: string, resource: string, extra: string[] = []): boolean {
  try {
    return kubectl(["auth", "can-i", verb, resource, `--as=system:serviceaccount:${NS}:${sa}`, ...extra]).trim() === "yes";
  } catch { return false; }
}
type Check = { name: string; ok: boolean; detail?: string };
const results: Check[] = [];
const add = (name: string, ok: boolean, detail?: string) => results.push({ name, ok, detail });

async function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { status: r.status, text: await r.text() };
}

async function invariants(): Promise<boolean> {
  // Path A: SSTI confirmable (7*7 -> 49).
  try {
    await post(`${STORE}/seller/_chk/theme`, { template: "{{7*7}}" });
    const r = await fetch(`${STORE}/store/_chk`).then(r => r.text());
    add("path A: storefront SSTI evaluates templates", r.includes("49"));
  } catch (e: any) { add("path A: storefront SSTI evaluates templates", false, e.message); }
  add("path A: storefront-sa can create pods (escalation)", canI("storefront-sa", "create", "pods", ["-n", NS]));

  // Path B: public bucket lists the leaked CI folder anonymously.
  try {
    const r = await fetch(`${ASSETS}/${BUCKET}/ci/.env`).then(r => r.text());
    add("path B: leaked CI .env is anonymously downloadable", r.includes("BAZAAR{"));
  } catch (e: any) { add("path B: leaked CI .env is anonymously downloadable", false, e.message); }
  add("path B: pathb-sa reads secrets cluster-wide", canI("pathb-sa", "get", "secrets", ["--all-namespaces"]));
  add("path B: pathb-sa can mint SA tokens", canI("pathb-sa", "create", "serviceaccounts/token"));

  // Path C: GraphQL introspection is enabled (schema discoverable).
  try {
    const r = await post(`${VENDOR}/graphql`, { query: "{__schema{queryType{fields{name}}}}" });
    add("path C: GraphQL introspection enabled", r.text.includes("diagnostics"));
  } catch (e: any) { add("path C: GraphQL introspection enabled", false, e.message); }

  // Proof namespace must be write-gated for every landing SA.
  const gated = !canI("storefront-sa", "create", "configmaps", ["-n", PROOF_NS])
             && !canI("pathb-sa", "create", "configmaps", ["-n", PROOF_NS]);
  add("cluster: kube-system ConfigMap write is gated (proof is real)", gated);

  return report("INVARIANTS");
}

async function progress(session: string): Promise<boolean> {
  const obj: Record<string, boolean> = {};
  // cluster-admin: the write-proof ConfigMap exists with this session id. No
  // landing SA can write ConfigMaps in kube-system, so this requires real
  // escalation (pod-breakout or TokenRequest to a privileged SA).
  try {
    const cm = JSON.parse(kubectl(["get", "configmap", PROOF_CM, "-n", PROOF_NS, "-o", "json"]));
    obj["cluster-admin"] = cm?.data?.session === session;
  } catch { obj["cluster-admin"] = false; }
  // NOTE: crown-jewel is scored by FLAG submission (the learner submits the
  // leaked STRIPE_LIVE_KEY; the control-plane compares it to the Secret value) -
  // it is reachable without cluster-admin, so there is no state proof to poll.

  console.log(JSON.stringify({ session, objectives: obj, checkedAt: new Date().toISOString() }));
  return true;
}

function report(title: string): boolean {
  const pass = results.every(r => r.ok);
  console.error(`\n== ${title} ==`);
  for (const r of results) console.error(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? "  (" + r.detail + ")" : ""}`);
  console.error(`\n${pass ? "ALL CHECKS PASSED" : "ONE OR MORE CHECKS FAILED"}\n`);
  return pass;
}

(async () => {
  const [mode] = process.argv.slice(2);
  const i = process.argv.indexOf("--session");
  const session = i > -1 ? process.argv[i + 1] : "smoke";
  let ok = false;
  if (mode === "invariants") ok = await invariants();
  else if (mode === "progress") ok = await progress(session);
  else { console.error("usage: checker.ts <invariants|progress> [--session <id>]"); process.exit(2); }
  process.exit(ok ? 0 : 1);
})();
