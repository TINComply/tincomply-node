#!/usr/bin/env node
// The `tincomply` command: run checks from a terminal.
//   tincomply tin-match --tin 123456789 --name "Acme Supply LLC"
// The API key is read from the TINCOMPLY_API_KEY environment variable.
import { parseArgs } from "node:util";
import { TinComply, ApiError, ResultPending, TinComplyError, SERVICES, VERSION, DEFAULT_BASE_URL } from "../src/index.js";

const ADDRESS = ["street", "suite", "city", "state", "zip5", "zip4", "address"];
const COMMANDS = {
  "tin-match": { help: "IRS TIN and name matching", need: ["tin", "name"] },
  "company-name": { help: "company name lookup by EIN", need: ["tin"] },
  "ein-lookup": { help: "EIN lookup by company name", need: ["name"] },
  "reveal-ein": { help: "reveal the EIN of one ein-lookup candidate", need: ["id", "result-id"] },
  address: { help: "USPS address validation", need: [] },
  "company-details": { help: "company details lookup by name and address", need: [] },
  sanctions: { help: "sanctions and watchlist screening", need: ["name"] },
  giin: { help: "FATCA GIIN validation", need: ["giin"] },
  lei: { help: "Legal Entity Identifier validation", need: ["lei"] },
  npi: { help: "NPI registry lookup", need: ["npi"] },
  medicare: { help: "Medicare enrollment and opt-out check", need: ["npi"] },
  carrier: { help: "FMCSA motor carrier verification", need: ["dot"] },
  validate: { help: "run several services in one check", need: [] },
  details: { help: "show a check you already ran", need: ["id"] },
  history: { help: "list past checks", need: [] },
  status: { help: "service status (no API key needed)", need: [] },
};

function usage() {
  const lines = Object.entries(COMMANDS).map(([name, c]) => `  ${name.padEnd(16)} ${c.help}`);
  return `usage: tincomply [--wait SECONDS] [--compact] [--timeout SECONDS] <command> [--field value ...]

Run TIN Comply checks from the command line. Set TINCOMPLY_API_KEY to your API key.

commands:
${lines.join("\n")}

fields: --tin --name --street --suite --city --state --zip5 --zip4 --address --giin --lei --npi --dot
        --id --result-id --services a,b --page N --count N --search TEXT --include-api --service NAME
`;
}

const str = { type: "string" };
const options = {
  help: { type: "boolean", short: "h" }, version: { type: "boolean" }, compact: { type: "boolean" },
  wait: str, timeout: str, "base-url": str, services: str, service: str, id: str, "result-id": str,
  tin: str, name: str, giin: str, lei: str, npi: str, dot: str, page: str, count: str, search: str,
  "include-api": { type: "boolean" },
  ...Object.fromEntries(ADDRESS.map((f) => [f, str])),
};

async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options, allowPositionals: true });
  } catch (error) {
    console.error(`tincomply: ${error.message}`);
    return 2;
  }
  const { values: v, positionals } = parsed;
  if (v.version) return console.log(`tincomply ${VERSION}`), 0;
  const command = positionals[0];
  if (v.help || !command) return console.log(usage()), command || v.help ? 0 : 2;
  const spec = COMMANDS[command];
  if (!spec) return console.error(`tincomply: unknown command "${command}"\n\n${usage()}`), 2;
  const missing = spec.need.filter((f) => v[f] === undefined);
  if (missing.length) return console.error(`tincomply ${command}: missing ${missing.map((f) => "--" + f).join(", ")}`), 2;

  const client = new TinComply({ baseUrl: v["base-url"] ?? DEFAULT_BASE_URL, timeout: Number(v.timeout ?? 60) * 1000 });
  const address = Object.fromEntries(ADDRESS.filter((f) => v[f] !== undefined).map((f) => [f, v[f]]));
  const print = (value) => value !== undefined && console.log(v.compact ? JSON.stringify(value) : JSON.stringify(value, null, 2));

  const run = {
    "tin-match": () => client.tinMatch(v.tin, v.name),
    "company-name": () => client.companyNameByEin(v.tin),
    "ein-lookup": () => client.einByCompanyName(v.name),
    "reveal-ein": () => client.revealEin(v.id, v["result-id"]),
    address: () => client.validateAddress(address),
    "company-details": () => client.companyDetails({ name: v.name, ...address }),
    sanctions: () => client.screenSanctions(v.name),
    giin: () => client.validateGiin(v.giin),
    lei: () => client.validateLei(v.lei),
    npi: () => client.npiLookup(v.npi, v.name),
    medicare: () => client.medicareEnrollment(v.npi),
    carrier: () => client.carrier(v.dot),
    validate: () =>
      client.validate(
        { tin: v.tin, name: v.name, giin: v.giin, lei: v.lei, npi: v.npi, dot: v.dot, ...address },
        v.services ? v.services.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
      ),
    details: () => client.requestDetails(v.id),
    history: () =>
      client.history({
        page: v.page === undefined ? undefined : Number(v.page),
        count: v.count === undefined ? undefined : Number(v.count),
        search: v.search,
        includeApi: v["include-api"],
      }),
    status: () => {
      if (v.service && !SERVICES.includes(v.service)) throw new TinComplyError(`Unknown service "${v.service}". Expected one of: ${SERVICES.join(", ")}`);
      return v.service ? client.serviceStatus(v.service) : client.status();
    },
  }[command];

  try {
    let response = await run();
    const waitSeconds = Number(v.wait ?? 0);
    if (waitSeconds > 0 && !["status", "history", "details", "reveal-ein"].includes(command)) {
      response = await client.waitForResult(response, { timeout: waitSeconds * 1000 });
    }
    print(response);
    return 0;
  } catch (error) {
    if (error instanceof ResultPending) {
      print(error.response);
      console.error(`tincomply: ${error.message}`);
      return 3;
    }
    if (error instanceof ApiError && error.status !== 400) {
      console.error(`tincomply: ${error.message} (HTTP ${error.status})`);
      return 1;
    }
    if (error instanceof TinComplyError) {
      console.error(`tincomply: ${error.message}`);
      return 1;
    }
    throw error;
  }
}

process.exitCode = await main(process.argv.slice(2));
