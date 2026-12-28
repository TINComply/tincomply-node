// Unit tests. They run against a small local HTTP server, never the real API.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  TinComply, ApiError, AuthenticationError, ValidationError, NotFoundError, ConnectionFailed, ResultPending,
  pendingServices, isComplete, irsMatch, SERVICES, RESULT_KEYS,
} from "../src/index.js";

const KEY = "test-key";
const calls = [];
let detailsCalls = 0;
let server, url;

function route(method, path, headers, body) {
  if (method === "GET") {
    if (path === "/status") return [200, { "list-sanctions": { code: 0, message: "Operational" } }];
    if (path === "/status/list-sanctions") return [200, { "list-sanctions": { code: 0, message: "Operational" }, lastUpdated: "2026-12-28T02:19:00Z" }];
    return [405, "<html>nope</html>"];
  }
  if (headers["x-api-key"] !== KEY) return [401, { message: "Invalid API Key" }];
  if (path === "/validate/list-sanctions") {
    if (!("name" in body)) return [400, { "*": ["At least one field is required."], Request: ["Name missing for the requested List service"] }];
    return [200, { id: "abc", request: body, listSanctionsMatchResult: { completed: true, anyFiltered: false } }];
  }
  if (path === "/validate/irs-tin-name-matching") {
    if (body.name === "PENDING CO") return [200, { id: "pend", irsTinNameMatchingResult: { completed: false } }];
    return [200, { id: "irs1", irsTinNameMatchingResult: { result: 7, message: "TIN and Name combination matches IRS EIN records", completed: true } }];
  }
  if (path === "/request-details") {
    if (body.id === "pend") {
      detailsCalls += 1;
      const result = detailsCalls >= 2 ? { result: 3, message: "TIN and Name combination does not match IRS records", completed: true } : { completed: false };
      return [200, { id: "pend", irsTinNameMatchingResult: result }];
    }
    if (body.id === "never") return [200, { id: "never", irsTinNameMatchingResult: { completed: false } }];
    if (body.id === "abc") return [200, { id: "abc", listSanctionsMatchResult: { completed: true, total: 0, results: [] } }];
    return [404, { url: "/api/v1/request-details", errors: ["The id provided could not be found"] }];
  }
  if (path === "/validate") return [200, { id: "multi", request: body }];
  if (path === "/history") return [200, { results: { page: body.page ?? 1, items: [] } }];
  if (path === "/request-details/reveal-ein") return [200, { ein: "12-3456789" }];
  if (path.startsWith("/validate/")) return [200, { id: "x", request: body }];
  return [500, "boom"];
}

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : undefined;
      calls.push({ method: req.method, path: req.url, headers: req.headers, body });
      const [status, payload] = route(req.method, req.url, req.headers, body ?? {});
      const text = typeof payload === "string" ? payload : JSON.stringify(payload);
      res.writeHead(status, { "Content-Type": typeof payload === "string" ? "text/html" : "application/json" });
      res.end(text);
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => {
  calls.length = 0;
  detailsCalls = 0;
});

const client = () => new TinComply({ apiKey: KEY, baseUrl: url + "/", timeout: 5000 });
const last = () => calls[calls.length - 1];

test("sends the key, JSON and a user agent", async () => {
  await client().screenSanctions("ACME SUPPLY LLC");
  assert.equal(last().method, "POST");
  assert.equal(last().path, "/validate/list-sanctions");
  assert.equal(last().headers["x-api-key"], KEY);
  assert.equal(last().headers["content-type"], "application/json");
  assert.match(last().headers["user-agent"], /^tincomply-js\//);
  assert.deepEqual(last().body, { name: "ACME SUPPLY LLC" });
});

test("accepts the key as a plain string", async () => {
  assert.equal((await new TinComply(KEY).constructor.name), "TinComply");
  const c = new TinComply(KEY);
  c.baseUrl = url;
  assert.equal((await c.screenSanctions("ACME")).id, "abc");
});

test("every service goes to its endpoint", async () => {
  const c = client();
  const cases = [
    [() => c.tinMatch("123456789", "ACME"), "/validate/irs-tin-name-matching", { tin: "123456789", name: "ACME" }],
    [() => c.companyNameByEin("123456789"), "/validate/company-name-lookup-by-ein", { tin: "123456789" }],
    [() => c.einByCompanyName("ACME"), "/validate/company-ein-lookup-by-name", { name: "ACME" }],
    [() => c.validateAddress({ street: "1 Main St", city: "Austin", state: "TX", zip5: "78701", suite: undefined }), "/validate/address-validation",
      { street: "1 Main St", city: "Austin", state: "TX", zip5: "78701" }],
    [() => c.validateAddress("1 Main St, Austin TX 78701"), "/validate/address-validation", { address: "1 Main St, Austin TX 78701" }],
    [() => c.companyDetails({ name: "ACME", city: "Austin" }), "/validate/company-details-lookup-by-name-address", { name: "ACME", city: "Austin" }],
    [() => c.validateGiin("98Q96B.00000.LE.250"), "/validate/fatca-giin", { giin: "98Q96B.00000.LE.250" }],
    [() => c.validateLei("5493001KJTIIGC8Y1R12"), "/validate/legal-entity-identifier", { lei: "5493001KJTIIGC8Y1R12" }],
    [() => c.npiLookup("1234567893"), "/validate/npi-registry", { npi: "1234567893" }],
    [() => c.npiLookup("1234567893", "DR A"), "/validate/npi-registry", { npi: "1234567893", name: "DR A" }],
    [() => c.medicareEnrollment("1234567893"), "/validate/medicare-enrollment", { npi: "1234567893" }],
    [() => c.carrier(123456), "/validate/fmcsa-carrier", { dot: "123456" }],
    [() => c.revealEin("abc", "r1"), "/request-details/reveal-ein", { id: "abc", resultId: "r1" }],
    [() => c.requestDetails("abc"), "/request-details", { id: "abc" }],
    [() => c.history({ page: 2, count: 10, search: "acme", includeApi: true }), "/history", { page: 2, count: 10, search: "acme", includeApi: true }],
    [() => c.history(), "/history", {}],
  ];
  for (const [call, path, body] of cases) {
    await call();
    assert.equal(last().path, path);
    assert.deepEqual(last().body, body);
  }
});

test("validate sends requestedServices", async () => {
  await client().validate({ tin: "123456789", name: "ACME", city: null }, ["irs-tin-name-matching", "list-sanctions"]);
  assert.deepEqual(last().body, { tin: "123456789", name: "ACME", requestedServices: ["irs-tin-name-matching", "list-sanctions"] });
  await client().validate({ name: "ACME" });
  assert.deepEqual(last().body, { name: "ACME" });
});

test("status needs no key", async () => {
  const saved = process.env.TINCOMPLY_API_KEY;
  delete process.env.TINCOMPLY_API_KEY;
  try {
    const c = new TinComply({ baseUrl: url });
    assert.ok("list-sanctions" in (await c.status()));
    assert.equal(last().headers["x-api-key"], undefined);
    assert.ok("lastUpdated" in (await c.serviceStatus("list-sanctions")));
    await assert.rejects(() => c.serviceStatus("nope"), TypeError);
    calls.length = 0;
    await assert.rejects(() => c.screenSanctions("ACME"), AuthenticationError);
    assert.equal(calls.length, 0);
  } finally {
    if (saved !== undefined) process.env.TINCOMPLY_API_KEY = saved;
  }
});

test("the key is not exposed on the client", () => {
  const c = client();
  assert.ok(!JSON.stringify(c).includes(KEY));
  assert.ok(!Object.values(c).includes(KEY));
});

test("errors", async () => {
  await assert.rejects(() => new TinComply({ apiKey: "wrong", baseUrl: url }).screenSanctions("ACME"), (e) => {
    assert.ok(e instanceof AuthenticationError);
    assert.equal(e.status, 401);
    assert.equal(e.message, "Invalid API Key");
    return true;
  });
  await assert.rejects(() => client().screenSanctions(undefined), (e) => {
    assert.ok(e instanceof ValidationError);
    assert.deepEqual(e.errors.Request, ["Name missing for the requested List service"]);
    assert.match(e.message, /Name missing/);
    return true;
  });
  await assert.rejects(() => client().requestDetails("missing"), (e) => {
    assert.ok(e instanceof NotFoundError);
    assert.equal(e.message, "The id provided could not be found");
    return true;
  });
  await assert.rejects(() => new TinComply({ apiKey: KEY, baseUrl: "http://127.0.0.1:1", timeout: 2000 }).screenSanctions("ACME"), ConnectionFailed);
});

test("pending helpers", async () => {
  const done = await client().tinMatch("123456789", "ACME");
  assert.equal(isComplete(done), true);
  assert.deepEqual(pendingServices(done), []);
  assert.equal(irsMatch(done), true);
  const waiting = await client().tinMatch("123456789", "PENDING CO");
  assert.equal(isComplete(waiting), false);
  assert.deepEqual(pendingServices(waiting), ["irs-tin-name-matching"]);
  assert.equal(irsMatch(waiting), null);
  assert.equal(irsMatch({}), null);
  assert.equal(SERVICES.length, 11);
  assert.deepEqual(Object.keys(RESULT_KEYS), [...SERVICES]);
});

test("waitForResult", async () => {
  const c = client();
  const done = await c.tinMatch("123456789", "ACME");
  const before = calls.length;
  assert.equal(await c.waitForResult(done), done);
  assert.equal(calls.length, before);

  const waiting = await c.tinMatch("123456789", "PENDING CO");
  const final = await c.waitForResult(waiting, { timeout: 10000, interval: 10 });
  assert.equal(final.irsTinNameMatchingResult.result, 3);
  assert.equal(irsMatch(final), false);
  assert.equal(detailsCalls, 2);

  await assert.rejects(() => c.waitForResult("never", { timeout: 50, interval: 20 }), (e) => {
    assert.ok(e instanceof ResultPending);
    assert.deepEqual(e.pending, ["irs-tin-name-matching"]);
    assert.equal(e.response.id, "never");
    return true;
  });
});

function cli(args, env = {}) {
  const bin = fileURLToPath(new URL("../bin/tincomply.js", import.meta.url));
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [bin, "--base-url", url, ...args], { env: { ...process.env, TINCOMPLY_API_KEY: KEY, ...env } });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => resolve({ code, out, err }));
  });
}

test("command line", async () => {
  let r = await cli(["sanctions", "--name", "ACME SUPPLY LLC"]);
  assert.equal(r.code, 0);
  assert.equal(JSON.parse(r.out).id, "abc");

  r = await cli(["--compact", "tin-match", "--tin", "123456789", "--name", "ACME"]);
  assert.equal(r.out.trim().split("\n").length, 1);

  r = await cli(["validate", "--services", "list-sanctions, irs-tin-name-matching", "--name", "ACME", "--city", "Austin"]);
  assert.deepEqual(JSON.parse(r.out).request, { name: "ACME", city: "Austin", requestedServices: ["list-sanctions", "irs-tin-name-matching"] });

  r = await cli(["history", "--count", "5"]);
  assert.deepEqual(last().body, { count: 5 });

  r = await cli(["details", "--id", "missing"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /could not be found/);

  r = await cli(["tin-match", "--tin", "123456789"]);
  assert.equal(r.code, 2);
  assert.match(r.err, /missing --name/);

  r = await cli(["--wait", "0.05", "details", "--id", "abc"]);
  assert.equal(r.code, 0);

  r = await cli([]);
  assert.equal(r.code, 2);
  assert.match(r.out, /tin-match/);
});
