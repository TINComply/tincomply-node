// Official JavaScript client for the TIN Comply API. No dependencies: uses the built-in fetch
// of Node 18+, Deno, Bun and browsers. Docs: https://www.tincomply.com/help-center/api

export const VERSION = "0.1.1";
export const DEFAULT_BASE_URL = "https://www.tincomply.com/api/v1";

/** The service identifiers accepted in requestedServices and in /status/{service}. */
export const SERVICES = Object.freeze([
  "irs-tin-name-matching",
  "company-name-lookup-by-ein",
  "company-ein-lookup-by-name",
  "address-validation",
  "company-details-lookup-by-name-address",
  "list-sanctions",
  "fatca-giin",
  "legal-entity-identifier",
  "npi-registry",
  "medicare-enrollment",
  "fmcsa-carrier",
]);

/** The key each service's result is returned under in a validation response. */
export const RESULT_KEYS = Object.freeze({
  "irs-tin-name-matching": "irsTinNameMatchingResult",
  "company-name-lookup-by-ein": "companyNameLookupByEinResult",
  "company-ein-lookup-by-name": "companyEinLookupByNameResult",
  "address-validation": "addressValidationResult",
  "company-details-lookup-by-name-address": "companyDetailsLookupByNameAddressResult",
  "list-sanctions": "listSanctionsMatchResult",
  "fatca-giin": "fatcaGiinResult",
  "legal-entity-identifier": "legalEntityIdentifierResult",
  "npi-registry": "npiRegistryResult",
  "medicare-enrollment": "medicareEnrollmentResult",
  "fmcsa-carrier": "fmcsaCarrierResult",
});

/** What the result code of an IRS TIN match means. */
export const IRS_RESULT_CODES = Object.freeze({
  0: "TIN and Name match",
  1: "TIN was missing or not 9-digit numeric",
  2: "TIN entered is not currently issued",
  3: "TIN and Name combination does not match IRS records",
  4: "Invalid TIN Matching request",
  5: "Duplicate TIN Matching request",
  6: "TIN and Name combination matches IRS SSN records",
  7: "TIN and Name combination matches IRS EIN records",
  8: "TIN and Name combination matches IRS SSN and EIN records",
});

/** Base class for every error this library throws. */
export class TinComplyError extends Error {
  constructor(message) {
    super(message);
    this.name = new.target.name;
  }
}

/** The API answered with an error status. `status` is the HTTP code, `body` the parsed JSON or raw text. */
export class ApiError extends TinComplyError {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/** 401: the API key is missing, not recognized, or lacks the permission the endpoint needs. */
export class AuthenticationError extends ApiError {}

/** 400: the request could not be processed. `errors` maps each field at fault to its problems. */
export class ValidationError extends ApiError {
  constructor(message, status, body) {
    super(message, status, body);
    this.errors = {};
    if (body && typeof body === "object" && !Array.isArray(body)) {
      for (const [field, problems] of Object.entries(body)) {
        if (Array.isArray(problems)) this.errors[field] = problems.map(String);
        else if (problems != null) this.errors[field] = [String(problems)];
      }
    }
  }
}

/** 404: the request id was not found on your account. */
export class NotFoundError extends ApiError {}

/** The API could not be reached (DNS, TLS, timeout, connection refused). */
export class ConnectionFailed extends TinComplyError {}

/** waitForResult gave up before every service had a final answer. */
export class ResultPending extends TinComplyError {
  constructor(message, response, pending) {
    super(message);
    this.response = response;
    this.pending = pending;
  }
}

/** The services in a validation response whose result is not final yet. */
export function pendingServices(response) {
  const waiting = [];
  for (const [service, key] of Object.entries(RESULT_KEYS)) {
    const result = response?.[key];
    if (result && typeof result === "object" && result.completed === false) waiting.push(service);
  }
  return waiting;
}

/** True when every result in a validation response is final. */
export function isComplete(response) {
  return pendingServices(response).length === 0;
}

/**
 * Whether an IRS TIN match came back as a match: true for result codes 0, 6, 7 and 8,
 * false for any other code, and null when there is no final IRS result yet.
 */
export function irsMatch(response) {
  const result = response?.irsTinNameMatchingResult;
  if (!result || typeof result !== "object" || result.completed === false || result.result == null) return null;
  return [0, 6, 7, 8].includes(result.result);
}

function clean(fields) {
  const out = {};
  for (const [key, value] of Object.entries(fields ?? {})) {
    if (value !== undefined && value !== null) out[key] = value;
  }
  return out;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class TinComply {
  #apiKey;

  /**
   * @param {string | {apiKey?: string, baseUrl?: string, timeout?: number, fetch?: typeof fetch}} [options]
   *   The API key, or an options object. When no key is given, the TINCOMPLY_API_KEY
   *   environment variable is used.
   */
  constructor(options = {}) {
    const o = typeof options === "string" ? { apiKey: options } : options ?? {};
    this.#apiKey = o.apiKey ?? globalThis.process?.env?.TINCOMPLY_API_KEY;
    this.baseUrl = (o.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeout = o.timeout ?? 60000;
    this.fetch = o.fetch ?? globalThis.fetch;
    if (typeof this.fetch !== "function") throw new TinComplyError("No fetch available. Use Node 18 or later, or pass a fetch option.");
  }

  // ---------------------------------------------------------------- validations

  /** IRS TIN and name matching. One check. */
  tinMatch(tin, name) {
    return this.#validateOne("irs-tin-name-matching", { tin, name });
  }

  /** Looks up the company name registered to an EIN. */
  companyNameByEin(tin) {
    return this.#validateOne("company-name-lookup-by-ein", { tin });
  }

  /** Finds candidate companies, with masked EINs, for a company name. */
  einByCompanyName(name) {
    return this.#validateOne("company-ein-lookup-by-name", { name });
  }

  /** Reveals the full EIN of one candidate from einByCompanyName. */
  revealEin(id, resultId) {
    return this.#post("/request-details/reveal-ein", { id, resultId });
  }

  /** USPS address validation. Send the parts, or the whole address on one line as `address`. */
  validateAddress(address) {
    return this.#validateOne("address-validation", typeof address === "string" ? { address } : address);
  }

  /** Looks up company details by name, address or both. */
  companyDetails(fields) {
    return this.#validateOne("company-details-lookup-by-name-address", typeof fields === "string" ? { name: fields } : fields);
  }

  /** Screens a name against sanctions and watchlists (OFAC SDN and 330+ others). */
  screenSanctions(name) {
    return this.#validateOne("list-sanctions", { name });
  }

  /** Validates a FATCA GIIN against the IRS FFI list. */
  validateGiin(giin) {
    return this.#validateOne("fatca-giin", { giin });
  }

  /** Validates a Legal Entity Identifier. */
  validateLei(lei) {
    return this.#validateOne("legal-entity-identifier", { lei });
  }

  /** Looks up a provider in the NPI registry. Send `name` to have it compared. */
  npiLookup(npi, name) {
    return this.#validateOne("npi-registry", { npi, name });
  }

  /** Checks a provider's Medicare enrollment and opt-out status. */
  medicareEnrollment(npi) {
    return this.#validateOne("medicare-enrollment", { npi });
  }

  /** Verifies a motor carrier with the FMCSA by USDOT number. */
  carrier(dot) {
    return this.#validateOne("fmcsa-carrier", { dot: String(dot) });
  }

  /**
   * Runs several services in one call, for one check.
   * @param {object} fields tin, name, street, suite, city, state, zip5, zip4, address, giin, lei, npi, dot
   * @param {string[]} [services] the services to run; when omitted the API runs every enabled
   *   service the fields support
   */
  validate(fields, services) {
    const body = clean(fields);
    if (services != null) body.requestedServices = [...services];
    return this.#post("/validate", body);
  }

  // ---------------------------------------------------------------- results

  /** Returns a check you already ran, with its full results. Uses no check. */
  requestDetails(id) {
    return this.#post("/request-details", { id });
  }

  /** Lists past checks, newest first. Options: page, count, search, includeApi. */
  history(options = {}) {
    const { page, count, search, includeApi } = options;
    return this.#post("/history", clean({ page, count, search, includeApi }));
  }

  /**
   * Polls requestDetails until every result is final. Pass a validation response or its id.
   * A response that is already complete is returned as it is, without a call.
   * @param {object | string} responseOrId
   * @param {{timeout?: number, interval?: number}} [options] milliseconds; defaults 300000 and 5000
   */
  async waitForResult(responseOrId, { timeout = 300000, interval = 5000 } = {}) {
    let id = responseOrId;
    if (responseOrId && typeof responseOrId === "object") {
      if (isComplete(responseOrId)) return responseOrId;
      id = responseOrId.id;
      if (!id) throw new TinComplyError("The response has no id to look up.");
    }
    const deadline = Date.now() + timeout;
    for (;;) {
      const last = await this.requestDetails(id);
      const waiting = pendingServices(last);
      if (waiting.length === 0) return last;
      if (Date.now() + interval > deadline) {
        throw new ResultPending(`Still waiting on ${waiting.join(", ")} after ${timeout / 1000} seconds.`, last, waiting);
      }
      await sleep(interval);
    }
  }

  // ---------------------------------------------------------------- status

  /** The operating status of every validation service. No API key needed. */
  status() {
    return this.#request("GET", "/status", undefined, false);
  }

  /** The operating status of one service. No API key needed. */
  serviceStatus(service) {
    if (!SERVICES.includes(service)) {
      return Promise.reject(new TypeError(`Unknown service "${service}". Expected one of: ${SERVICES.join(", ")}`));
    }
    return this.#request("GET", `/status/${encodeURIComponent(service)}`, undefined, false);
  }

  // ---------------------------------------------------------------- plumbing

  #validateOne(service, fields) {
    return this.#post(`/validate/${service}`, clean(fields));
  }

  #post(path, body) {
    return this.#request("POST", path, body, true);
  }

  async #request(method, path, body, auth) {
    const headers = { Accept: "application/json" };
    // Browsers do not allow setting User-Agent; everything else does.
    if (typeof globalThis.window === "undefined") headers["User-Agent"] = `tincomply-js/${VERSION}`;
    if (auth) {
      if (!this.#apiKey) {
        throw new AuthenticationError("No API key. Pass apiKey or set the TINCOMPLY_API_KEY environment variable.", 401);
      }
      headers["X-API-Key"] = this.#apiKey;
    }
    const init = { method, headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout);
    init.signal = controller.signal;

    let status, text;
    try {
      const response = await this.fetch.call(globalThis, this.baseUrl + path, init);
      status = response.status;
      text = await response.text();
    } catch (error) {
      const reason = error?.name === "AbortError" ? `no response within ${this.timeout / 1000} seconds` : error?.cause?.message ?? error?.message ?? String(error);
      throw new ConnectionFailed(`Could not reach ${this.baseUrl}: ${reason}`);
    } finally {
      clearTimeout(timer);
    }

    let parsed;
    if (text.trim()) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = undefined;
      }
    }
    if (status >= 200 && status < 300) {
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
      if (parsed === undefined) throw new ApiError(`The API answered ${status} without a JSON body.`, status, text);
      return { results: parsed };
    }
    throw errorFor(status, parsed !== undefined ? parsed : text);
  }
}

function errorFor(status, body) {
  const message = messageOf(status, body);
  if (status === 400) return new ValidationError(message, status, body);
  if (status === 401) return new AuthenticationError(message, status, body);
  if (status === 404) return new NotFoundError(message, status, body);
  return new ApiError(message, status, body);
}

function messageOf(status, body) {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    if (typeof body.message === "string") return body.message;
    if (Array.isArray(body.errors) && body.errors.length) return body.errors.map(String).join("; ");
    const problems = [];
    for (const [field, items] of Object.entries(body)) {
      for (const item of Array.isArray(items) ? items : [items]) {
        problems.push(field === "*" || field === "Request" ? String(item) : `${field}: ${item}`);
      }
    }
    if (problems.length) return problems.join("; ");
  }
  return `The API answered HTTP ${status}.`;
}

export default TinComply;
