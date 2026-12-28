// Type definitions for the TIN Comply API client.
// Field-level documentation: https://www.tincomply.com/help-center/api

export declare const VERSION: string;
export declare const DEFAULT_BASE_URL: string;

export type Service =
  | "irs-tin-name-matching"
  | "company-name-lookup-by-ein"
  | "company-ein-lookup-by-name"
  | "address-validation"
  | "company-details-lookup-by-name-address"
  | "list-sanctions"
  | "fatca-giin"
  | "legal-entity-identifier"
  | "npi-registry"
  | "medicare-enrollment"
  | "fmcsa-carrier";

export declare const SERVICES: readonly Service[];
export declare const RESULT_KEYS: Readonly<Record<Service, keyof ValidationResponse>>;
export declare const IRS_RESULT_CODES: Readonly<Record<number, string>>;

export interface ClientOptions {
  /** Your API key. Defaults to the TINCOMPLY_API_KEY environment variable. */
  apiKey?: string;
  /** The API root. Change it only for testing. */
  baseUrl?: string;
  /** Milliseconds to wait for each response. Default 60000. */
  timeout?: number;
  /** A fetch implementation, when the global one should not be used. */
  fetch?: typeof fetch;
}

export interface AddressFields {
  street?: string;
  suite?: string;
  city?: string;
  state?: string;
  zip5?: string;
  zip4?: string;
  /** The whole address on one line, instead of the parts. */
  address?: string;
}

export interface ValidateFields extends AddressFields {
  tin?: string;
  name?: string;
  giin?: string;
  lei?: string;
  npi?: string;
  dot?: string;
}

/** Every result carries `completed`: false means the upstream source was unavailable and the result is still to come. */
export interface ResultBase {
  completed?: boolean;
  message?: string;
  [field: string]: unknown;
}

export interface IrsTinNameMatchingResult extends ResultBase {
  /** The IRS result code. See IRS_RESULT_CODES. */
  result?: number;
}

export interface FoundResult extends ResultBase {
  found?: boolean;
}

export interface ListResult extends ResultBase {
  results?: Record<string, unknown>[];
  total?: number;
  anyFiltered?: boolean;
}

export interface AddressValidationResult extends FoundResult {
  street?: string;
  suite?: string;
  city?: string;
  state?: string;
  zip5?: string;
  zip4?: string;
  dpbc?: string;
  congressionalDistrict?: string;
  countyName?: string;
  latitude?: number;
  longitude?: number;
  corrections?: string[];
}

export interface ValidationResponse {
  /** The id of this check. Keep it to call requestDetails later. */
  id: string;
  /** The fields you sent, with the services that ran. */
  request?: Record<string, unknown>;
  irsTinNameMatchingResult?: IrsTinNameMatchingResult;
  companyNameLookupByEinResult?: FoundResult & { name?: string };
  companyEinLookupByNameResult?: ListResult;
  addressValidationResult?: AddressValidationResult;
  companyDetailsLookupByNameAddressResult?: ListResult;
  listSanctionsMatchResult?: ListResult;
  fatcaGiinResult?: FoundResult & { giin?: string; name?: string; country?: string };
  legalEntityIdentifierResult?: ResultBase & { lei?: string; properties?: Record<string, unknown> };
  npiRegistryResult?: FoundResult;
  medicareEnrollmentResult?: FoundResult;
  fmcsaCarrierResult?: FoundResult;
  [field: string]: unknown;
}

export interface HistoryOptions {
  /** Page number, starting at 1. */
  page?: number;
  /** Page size. */
  count?: number;
  /** A name or the last four digits of a TIN. */
  search?: string;
  /** Include checks made with API keys, not only portal checks. */
  includeApi?: boolean;
}

export interface HistoryResponse {
  results: {
    page: number;
    count: number;
    total: number;
    lastPage: number;
    items: Record<string, unknown>[];
    [field: string]: unknown;
  };
  [field: string]: unknown;
}

export interface ServiceStatus {
  /** 0 operational, 1 degraded, 2 partial outage, 3 major outage. */
  code: number;
  message: string;
}

export type StatusResponse = Record<string, ServiceStatus | string>;

export declare class TinComplyError extends Error {}
export declare class ApiError extends TinComplyError {
  status: number;
  body: unknown;
}
export declare class AuthenticationError extends ApiError {}
export declare class ValidationError extends ApiError {
  /** Each field at fault, with the problems found. */
  errors: Record<string, string[]>;
}
export declare class NotFoundError extends ApiError {}
export declare class ConnectionFailed extends TinComplyError {}
export declare class ResultPending extends TinComplyError {
  response: ValidationResponse;
  pending: Service[];
}

export declare function pendingServices(response: ValidationResponse): Service[];
export declare function isComplete(response: ValidationResponse): boolean;
/** true for IRS codes 0, 6, 7 and 8, false for other codes, null when there is no final IRS result yet. */
export declare function irsMatch(response: ValidationResponse): boolean | null;

export declare class TinComply {
  constructor(options?: string | ClientOptions);
  baseUrl: string;
  timeout: number;

  tinMatch(tin: string, name: string): Promise<ValidationResponse>;
  companyNameByEin(tin: string): Promise<ValidationResponse>;
  einByCompanyName(name: string): Promise<ValidationResponse>;
  revealEin(id: string, resultId: string): Promise<Record<string, unknown>>;
  validateAddress(address: string | AddressFields): Promise<ValidationResponse>;
  companyDetails(fields: string | (AddressFields & { name?: string })): Promise<ValidationResponse>;
  screenSanctions(name: string): Promise<ValidationResponse>;
  validateGiin(giin: string): Promise<ValidationResponse>;
  validateLei(lei: string): Promise<ValidationResponse>;
  npiLookup(npi: string, name?: string): Promise<ValidationResponse>;
  medicareEnrollment(npi: string): Promise<ValidationResponse>;
  carrier(dot: string | number): Promise<ValidationResponse>;
  validate(fields: ValidateFields, services?: readonly Service[]): Promise<ValidationResponse>;

  requestDetails(id: string): Promise<ValidationResponse>;
  history(options?: HistoryOptions): Promise<HistoryResponse>;
  waitForResult(
    responseOrId: ValidationResponse | string,
    options?: { timeout?: number; interval?: number },
  ): Promise<ValidationResponse>;

  status(): Promise<StatusResponse>;
  serviceStatus(service: Service): Promise<StatusResponse>;
}

export default TinComply;
