<p align="center"><a href="https://github.com/TINComply/tincomply"><img src="https://raw.githubusercontent.com/TINComply/tincomply/main/assets/header.svg?v=2" alt="TIN Comply API client libraries" width="100%"></a></p>

# tincomply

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

## More

Source, examples in other languages and the OpenAPI description: https://github.com/TINComply/tincomply

MIT license.
