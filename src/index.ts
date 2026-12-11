import {
  Balance, Companies, Customers, Documents, Events, Filings, Formations, NameChecks, OfficeAddresses, Partners, Products, Sandbox, ServiceRequests, WebhookEndpoints,
} from './resources.js';
import { Transport, baseUrlFor, type ClientOptions, type Query, type RawResponse, type RequestOptions } from './transport.js';

export type Environment = 'test' | 'live';

/** "test" or "live" from an sf_test_... / sf_live_... key. */
export function environmentOf(key: string): Environment {
  if (key.startsWith('sf_live_')) return 'live';
  if (key.startsWith('sf_test_')) return 'test';
  throw new Error('Not a Sure Formation API key (expected sf_test_... or sf_live_...).');
}

/**
 * Sure Formation Partner API client.
 *
 *   const sf = new Sureformation(process.env.SUREFORMATION_API_KEY!);
 *   const formation = await sf.formations.create({ market: 'uk', package: 'basic', company_name: 'Acme Ltd' });
 *
 * An sf_test_ key talks to the sandbox host and an sf_live_ key to the live host, unless you pass `baseUrl`.
 */
export class Sureformation {
  readonly partner: Partners;
  readonly formations: Formations;
  readonly companies: Companies;
  readonly filings: Filings;
  readonly serviceRequests: ServiceRequests;
  readonly documents: Documents;
  readonly products: Products;
  readonly officeAddresses: OfficeAddresses;
  readonly nameCheck: NameChecks;
  readonly balance: Balance;
  readonly customers: Customers;
  readonly webhookEndpoints: WebhookEndpoints;
  readonly events: Events;
  readonly sandbox: Sandbox;
  readonly environment: Environment;
  readonly baseUrl: string;
  private readonly transport: Transport;

  constructor(apiKey: string, options: ClientOptions = {}) {
    if (!/^sf_(test|live)_/.test(apiKey ?? '')) {
      throw new Error('A Sure Formation API key starts with sf_test_ or sf_live_.');
    }
    this.environment = environmentOf(apiKey);
    this.transport = new Transport(apiKey, options);
    this.baseUrl = this.transport.baseUrl;
    this.partner = new Partners(this.transport);
    this.formations = new Formations(this.transport);
    this.companies = new Companies(this.transport);
    this.filings = new Filings(this.transport);
    this.serviceRequests = new ServiceRequests(this.transport);
    this.documents = new Documents(this.transport);
    this.products = new Products(this.transport);
    this.officeAddresses = new OfficeAddresses(this.transport);
    this.nameCheck = new NameChecks(this.transport);
    this.balance = new Balance(this.transport);
    this.customers = new Customers(this.transport);
    this.webhookEndpoints = new WebhookEndpoints(this.transport);
    this.events = new Events(this.transport);
    this.sandbox = new Sandbox(this.transport);
  }

  get isTest(): boolean {
    return this.environment === 'test';
  }

  /** Call any endpoint the SDK has no method for yet. Returns the raw envelope. */
  request<T = unknown>(method: string, path: string, options: { query?: Query; body?: unknown } & RequestOptions = {}): Promise<RawResponse<T>> {
    const { query, body, ...rest } = options;
    return this.transport.request<T>(method, path, query, body, rest);
  }
}

export default Sureformation;

export * from './errors.js';
export * from './types.js';
export * as webhooks from './webhooks.js';
export { constructEvent, verifySignature, isValidSignature, generateTestHeader, SIGNATURE_HEADER, EVENT_ID_HEADER, EVENT_TYPE_HEADER } from './webhooks.js';
export { Page } from './pagination.js';
export { VERSION, LIVE_BASE_URL, SANDBOX_BASE_URL, baseUrlFor, uuid } from './transport.js';
export type { ClientOptions, RequestOptions, RawResponse, FetchLike, Query } from './transport.js';
export type { WithResponse, ResponseInfo } from './resources.js';
