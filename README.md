<p align="center"><a href="https://www.tincomply.com/help-center/api"><img src="https://raw.githubusercontent.com/TINComply/tincomply-node/main/assets/header.svg" alt="TIN Comply JavaScript library: IRS TIN matching, EIN lookup, sanctions screening and address validation" width="100%"></a></p>

<p align="center">
  <a href="https://www.npmjs.com/package/tincomply"><img src="https://img.shields.io/npm/v/tincomply?label=npm&color=008496&logo=npm" alt="npm version"></a>
  <a href="https://github.com/TINComply/tincomply-node/actions/workflows/tests.yml"><img src="https://github.com/TINComply/tincomply-node/actions/workflows/tests.yml/badge.svg" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-29D96B" alt="MIT license"></a>
</p>

# TIN Comply for JavaScript and TypeScript

Official JavaScript and TypeScript client for the [TIN Comply API](https://www.tincomply.com/help-center/api): IRS TIN and name matching, EIN lookup, sanctions and watchlist screening, address validation, and provider and carrier checks.

No dependencies. Node 18 or later, Deno and Bun. Type definitions included.

```sh
npm install tincomply
```

## Use

Create an API key in the TIN Comply portal under **Admin > API Key Management** and put it in the `TINCOMPLY_API_KEY` environment variable.

```js
import { TinComply, irsMatch } from "tincomply";

const client = new TinComply(); // reads TINCOMPLY_API_KEY
const response = await client.tinMatch("13-0871985", "International Business Machines Corp");

console.log(response.irsTinNameMatchingResult.message);
console.log("Match:", irsMatch(response));
```

Pass the key yourself with `new TinComply({ apiKey })`. Every method returns a promise of the API's JSON response.

| Method | What it does |
|---|---|
| `tinMatch(tin, name)` | IRS TIN and name matching |
| `companyNameByEin(tin)` | Company name lookup by EIN |
| `einByCompanyName(name)` | EIN lookup by company name |
| `revealEin(id, resultId)` | Reveal the EIN of one lookup candidate |
| `validateAddress({ street, city, state, zip5 })` or `validateAddress("one line")` | USPS address validation |
| `companyDetails({ name, street, city, ... })` | Company details by name and address |
| `screenSanctions(name)` | Sanctions and watchlist screening |
| `validateGiin(giin)` | FATCA GIIN validation |
| `validateLei(lei)` | Legal Entity Identifier validation |
| `npiLookup(npi, name?)` | NPI registry lookup |
| `medicareEnrollment(npi)` | Medicare enrollment and opt-out |
| `carrier(dot)` | FMCSA motor carrier verification |
| `validate(fields, services?)` | Several services in one check |
| `requestDetails(id)` | A check you already ran |
| `history({ page, count, search, includeApi })` | Past checks |
| `waitForResult(responseOrId, { timeout })` | Wait for a result that was not ready |
| `status()`, `serviceStatus(service)` | Service status, no key needed |

## Several services in one check

A call to `validate` uses one check, whether it runs one service or several.

```js
const response = await client.validate(
  { tin: "13-0871985", name: "International Business Machines Corp" },
  ["irs-tin-name-matching", "list-sanctions"],
);
```

## Results that are not ready

When an upstream source such as the IRS is unavailable, a result has `completed: false` and TIN Comply retries it.

```js
import { isComplete } from "tincomply";

let response = await client.tinMatch("13-0871985", "International Business Machines Corp");
if (!isComplete(response)) {
  response = await client.waitForResult(response, { timeout: 300_000 });
}
```

## Errors

```js
import { ApiError, AuthenticationError, ValidationError } from "tincomply";

try {
  await client.screenSanctions("Acme Supply LLC");
} catch (error) {
  if (error instanceof ValidationError) console.log(error.errors);       // 400, problems by field
  else if (error instanceof AuthenticationError) console.log(error.message); // 401
  else if (error instanceof ApiError) console.log(error.status, error.body);
  else throw error;
}
```

`NotFoundError` (404), `ConnectionFailed` (API unreachable) and `ResultPending` (wait timed out) complete the set. All derive from `TinComplyError`.

## Keep your key on the server

Use this package in server code. A key shipped to a browser is visible to anyone.

## Command line

```sh
npx tincomply tin-match --tin 13-0871985 --name "International Business Machines Corp"
npx tincomply sanctions --name "Acme Supply LLC"
npx tincomply status
npx tincomply --help
```

## Tests

```sh
node --test
```

The tests run against a local stub server and never call the real API.

## Other languages

| Language | Repository | Install |
|---|---|---|
| Python | [tincomply-python](https://github.com/TINComply/tincomply-python) | `pip install tincomply` |
| .NET | [tincomply-dotnet](https://github.com/TINComply/tincomply-dotnet) | `dotnet add package TinComply` |
| Java | [tincomply-java](https://github.com/TINComply/tincomply-java) | `com.tincomply:tincomply` |
| Go | [tincomply-go](https://github.com/TINComply/tincomply-go) | `go get github.com/TINComply/tincomply-go` |
| PHP | [tincomply-php](https://github.com/TINComply/tincomply-php) | `composer require tincomply/tincomply` |

Examples in ten languages, recipes for complete tasks and the OpenAPI description are in [TINComply/tincomply-api-examples](https://github.com/TINComply/tincomply-api-examples).

## Help

- API reference: https://www.tincomply.com/help-center/api
- Get an API key: https://www.tincomply.com/signup
- Service status: https://www.tincomply.com/status
- Questions: dev@tincomply.com
- Bugs in this library: [open an issue](https://github.com/TINComply/tincomply-node/issues)

## License

[MIT](LICENSE)
