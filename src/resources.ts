import { Page } from './pagination.js';
import type { Query, RequestOptions, Transport } from './transport.js';
import type {
  B1Prefill, BillingMethod, Company, CompanySimulationOutcome, CreateCustomerParams, CreateFormationParams, Customer, DocumentInfo, Filing, FilingSimulationOutcome, Formation,
  FormationSignatures, FormationSimulationOutcome, FormationSimulationParams, ImportCompanyParams, ListParams, Market, Meta, NameCheck, NameCheckCompanyType, OfficeAddress, Params, Partner, Product, ResourceListParams, ServiceRequest,
  SureformationObject, UpdateCustomerParams, UpdatePartnerFieldsParams, UploadCompanyDocumentParams, UploadedCompanyDocument, UploadFile, WebhookEndpoint, WebhookEndpointParams, WebhookEvent,
} from './types.js';

export interface ResponseInfo {
  requestId: string | null;
  status: number;
  headers: Record<string, string>;
}

/** Objects returned by the SDK carry a non-enumerable `lastResponse` (request id, status, headers). */
export type WithResponse<T> = T & { readonly lastResponse?: ResponseInfo };

type Obj = SureformationObject;

const enc = encodeURIComponent;

/**
 * Every write method takes a last `opts` argument: `{ idempotencyKey }` to set your own key (default: a new UUID per POST,
 * reused across the SDK's retries), `headers`, `signal`.
 */
export abstract class Resource {
  constructor(protected readonly transport: Transport) {}

  protected async call<T>(method: string, path: string, body?: unknown, opts?: RequestOptions, query?: Query): Promise<WithResponse<T>> {
    const res = await this.transport.request<{ data?: T; meta?: Meta }>(method, path, query, body, opts);
    const data = (res.body?.data ?? res.body) as T;
    if (data && typeof data === 'object') {
      Object.defineProperty(data, 'lastResponse', {
        value: { requestId: res.headers['request-id'] ?? null, status: res.status, headers: res.headers },
        enumerable: false,
      });
    }
    return data as WithResponse<T>;
  }

  protected get<T = Obj>(path: string, query?: Query, opts?: RequestOptions): Promise<WithResponse<T>> {
    return this.call<T>('GET', path, undefined, opts, query);
  }

  protected post<T = Obj>(path: string, body: unknown = {}, opts?: RequestOptions): Promise<WithResponse<T>> {
    return this.call<T>('POST', path, body, opts);
  }

  protected patch<T = Obj>(path: string, body: unknown, opts?: RequestOptions): Promise<WithResponse<T>> {
    return this.call<T>('PATCH', path, body, opts);
  }

  protected put<T = Obj>(path: string, body: unknown, opts?: RequestOptions): Promise<WithResponse<T>> {
    return this.call<T>('PUT', path, body, opts);
  }

  protected del<T = Obj>(path: string, opts?: RequestOptions): Promise<WithResponse<T>> {
    return this.call<T>('DELETE', path, undefined, opts);
  }

  protected async upload<T = Obj>(path: string, fields: Record<string, string>, file: UploadFile, opts?: RequestOptions): Promise<WithResponse<T>> {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    if (file instanceof Blob) {
      form.append('file', file, (file as File).name ?? 'file');
    } else {
      const part = file.data instanceof Blob ? file.data : new Blob([file.data as BlobPart], file.contentType ? { type: file.contentType } : {});
      form.append('file', part, file.filename);
    }
    const res = await this.transport.request<{ data?: T }>('POST', path, undefined, undefined, { ...opts, formData: form });
    return (res.body?.data ?? res.body) as WithResponse<T>;
  }

  protected async page<T = Obj>(path: string, params: ListParams = {}, opts?: RequestOptions): Promise<Page<T>> {
    const res = await this.transport.request<{ data?: T[]; meta?: Meta }>('GET', path, params, undefined, opts);
    const data = Array.isArray(res.body?.data) ? res.body.data : [];
    return new Page<T>(data, res.body?.meta ?? {}, (next) => this.page<T>(path, next, opts), params);
  }
}

export class Partners extends Resource {
  retrieve(opts?: RequestOptions) { return this.get<Partner>('partner', undefined, opts); }
}

export class Formations extends Resource {
  list(params: ResourceListParams = {}, opts?: RequestOptions) { return this.page<Formation>('formations', params, opts); }
  create(params: CreateFormationParams, opts?: RequestOptions) { return this.post<Formation>('formations', params, opts); }
  retrieve(id: string, opts?: RequestOptions) { return this.get<Formation>(`formations/${enc(id)}`, undefined, opts); }
  update(id: string, params: UpdatePartnerFieldsParams, opts?: RequestOptions) { return this.patch<Formation>(`formations/${enc(id)}`, params, opts); }
  /** Pay for the formation and send it for review. billing_method defaults to your default for the market. */
  submit(id: string, params: { billing_method?: BillingMethod | null } = {}, opts?: RequestOptions) { return this.post<Formation>(`formations/${enc(id)}/submit`, params, opts); }
  cancel(id: string, opts?: RequestOptions) { return this.post<Formation>(`formations/${enc(id)}/cancel`, {}, opts); }
  events(id: string, params: ListParams = {}, opts?: RequestOptions) { return this.page<WebhookEvent>(`formations/${enc(id)}/events`, params, opts); }
  documents(id: string, opts?: RequestOptions) { return this.page<DocumentInfo>(`formations/${enc(id)}/documents`, {}, opts); }
  uploadDocument(id: string, type: string, file: UploadFile, opts?: RequestOptions) { return this.upload<DocumentInfo>(`formations/${enc(id)}/documents`, { type }, file, opts); }
  /** Upload the signed CRO signature pages (Irish formations, PDF). */
  uploadSignedSignaturePages(id: string, file: UploadFile, opts?: RequestOptions) { return this.uploadDocument(id, 'signed_signature_pages', file, opts); }
  /** Who still has to sign the CRO signature pages (Irish formations only; a UK formation answers 404). */
  signatures(id: string, opts?: RequestOptions) { return this.get<FormationSignatures>(`formations/${enc(id)}/signatures`, undefined, opts); }
  updateCompany(id: string, params: Params, opts?: RequestOptions) { return this.put(`formations/${enc(id)}/company`, params, opts); }
  updateRegisteredOffice(id: string, params: Params, opts?: RequestOptions) { return this.put(`formations/${enc(id)}/registered-office`, params, opts); }
  addPerson(id: string, params: Params, opts?: RequestOptions) { return this.post(`formations/${enc(id)}/people`, params, opts); }
  updatePerson(id: string, personId: string, params: Params, opts?: RequestOptions) { return this.put(`formations/${enc(id)}/people/${enc(personId)}`, params, opts); }
  removePerson(id: string, personId: string, opts?: RequestOptions) { return this.del(`formations/${enc(id)}/people/${enc(personId)}`, opts); }
  addShareClass(id: string, params: Params, opts?: RequestOptions) { return this.post(`formations/${enc(id)}/share-classes`, params, opts); }
  removeShareClass(id: string, shareClassId: string, opts?: RequestOptions) { return this.del(`formations/${enc(id)}/share-classes/${enc(shareClassId)}`, opts); }
  addShareholding(id: string, params: Params, opts?: RequestOptions) { return this.post(`formations/${enc(id)}/shareholdings`, params, opts); }
  removeShareholding(id: string, shareholdingId: string, opts?: RequestOptions) { return this.del(`formations/${enc(id)}/shareholdings/${enc(shareholdingId)}`, opts); }
  updateGuarantees(id: string, params: { guarantees: Array<{ person_id: string; amount: number }> }, opts?: RequestOptions) { return this.put(`formations/${enc(id)}/guarantees`, params, opts); }
  updateCompliance(id: string, params: Params, opts?: RequestOptions) { return this.put(`formations/${enc(id)}/compliance`, params, opts); }
  updateDeclarations(id: string, params: Params, opts?: RequestOptions) { return this.put(`formations/${enc(id)}/declarations`, params, opts); }
}

export class Companies extends Resource {
  list(params: ResourceListParams = {}, opts?: RequestOptions) { return this.page<Company>('companies', params, opts); }
  /** Import an existing company with its authentication code. */
  create(params: ImportCompanyParams, opts?: RequestOptions) { return this.post<Company>('companies', params, opts); }
  retrieve(id: string, opts?: RequestOptions) { return this.get<Company>(`companies/${enc(id)}`, undefined, opts); }
  update(id: string, params: UpdatePartnerFieldsParams, opts?: RequestOptions) { return this.patch<Company>(`companies/${enc(id)}`, params, opts); }
  /** The filing and service types you can start for the company, with their fields. */
  /** Re-read the company from Companies House or the CRO (once per company every 10 minutes); `company.updated` lists what changed. */
  refresh(id: string, opts?: RequestOptions) { return this.post<Company>(`companies/${enc(id)}/refresh`, {}, opts); }
  /** Irish companies: what a new B1 (annual return) starts from, read fresh from the CRO, keyed by the B1 `data` fields. */
  b1Prefill(id: string, opts?: RequestOptions) { return this.get<B1Prefill>(`companies/${enc(id)}/filings/B1/prefill`, undefined, opts); }
  services(id: string, opts?: RequestOptions) { return this.page(`companies/${enc(id)}/services`, {}, opts); }
  documents(id: string, opts?: RequestOptions) { return this.page<DocumentInfo>(`companies/${enc(id)}/documents`, {}, opts); }
  /** Keep a historic document with the company (PDF, PNG or JPG up to 10 MB). */
  uploadDocument(id: string, params: UploadCompanyDocumentParams, file: UploadFile, opts?: RequestOptions) {
    const fields: Record<string, string> = { type: params.type };
    if (params.title) fields.title = params.title;
    for (const [key, value] of Object.entries(params.metadata ?? {})) fields[`metadata[${key}]`] = String(value);
    return this.upload<UploadedCompanyDocument>(`companies/${enc(id)}/documents`, fields, file, opts);
  }
  filings(id: string, params: ListParams & { status?: string } = {}, opts?: RequestOptions) { return this.page<Filing>(`companies/${enc(id)}/filings`, params, opts); }
  createFiling(id: string, params: { type: string; data?: Params | null }, opts?: RequestOptions) { return this.post<Filing>(`companies/${enc(id)}/filings`, params, opts); }
  serviceRequests(id: string, params: ListParams = {}, opts?: RequestOptions) { return this.page<ServiceRequest>(`companies/${enc(id)}/service-requests`, params, opts); }
  createServiceRequest(id: string, params: { type: string; answers?: Params | null; files?: Params | null }, opts?: RequestOptions) { return this.post<ServiceRequest>(`companies/${enc(id)}/service-requests`, params, opts); }
}

export class Filings extends Resource {
  retrieve(id: string, opts?: RequestOptions) { return this.get<Filing>(`filings/${enc(id)}`, undefined, opts); }
  update(id: string, params: { data: Params }, opts?: RequestOptions) { return this.put<Filing>(`filings/${enc(id)}`, params, opts); }
  submit(id: string, params: { billing_method?: BillingMethod | null } = {}, opts?: RequestOptions) { return this.post<Filing>(`filings/${enc(id)}/submit`, params, opts); }
  cancel(id: string, opts?: RequestOptions) { return this.post<Filing>(`filings/${enc(id)}/cancel`, {}, opts); }
  /** Attach a file to one of the filing type's file fields. */
  uploadFile(id: string, field: string, file: UploadFile, opts?: RequestOptions) { return this.upload<Filing>(`filings/${enc(id)}/files`, { field }, file, opts); }
  /** Attach the signed CRO signature pages (PDF) to an Irish filing. */
  uploadSignedSignaturePages(id: string, file: UploadFile, opts?: RequestOptions) { return this.uploadFile(id, 'signed_signature_pages', file, opts); }
  /** The PDF bytes of an Irish filing's CRO signature pages, once it is awaiting_signature. */
  async signaturePages(id: string, opts?: RequestOptions): Promise<ArrayBuffer> {
    const res = await this.transport.request<ArrayBuffer>('GET', `filings/${enc(id)}/signature-pages`, undefined, undefined, { ...opts, binary: true });
    return res.body;
  }
  /** Pay an Irish filing's CRO late filing fee. */
  payLateFee(id: string, params: { billing_method?: BillingMethod | null } = {}, opts?: RequestOptions) { return this.post<Filing>(`filings/${enc(id)}/late-fee/pay`, params, opts); }
}

export class ServiceRequests extends Resource {
  retrieve(id: string, opts?: RequestOptions) { return this.get<ServiceRequest>(`service-requests/${enc(id)}`, undefined, opts); }
  submit(id: string, params: { billing_method?: BillingMethod | null } = {}, opts?: RequestOptions) { return this.post<ServiceRequest>(`service-requests/${enc(id)}/submit`, params, opts); }
}

export class Documents extends Resource {
  /** The raw file bytes of a document. */
  async download(id: string, opts?: RequestOptions): Promise<ArrayBuffer> {
    const res = await this.transport.request<ArrayBuffer>('GET', `documents/${enc(id)}/download`, undefined, undefined, { ...opts, binary: true });
    return res.body;
  }
}

export class Products extends Resource {
  list(params: { market?: Market } = {}, opts?: RequestOptions) { return this.page<Product>('products', params, opts); }
}

/** The UK registered office and service addresses supplied with our address products. */
export class OfficeAddresses extends Resource {
  /** Pass an `id` as `office_address_id` (registered office) or `service_address_id` (a person) after ordering a product that supplies it. */
  list(params: { product?: string; jurisdiction?: string } = {}, opts?: RequestOptions) { return this.page<OfficeAddress>('office-addresses', params, opts); }
}

export class NameChecks extends Resource {
  /** `company_type` is UK only and checks the name ending against the type; the API rejects it for `ie`. */
  check(market: Market, name: string, opts?: RequestOptions & { company_type?: NameCheckCompanyType }) {
    const { company_type, ...requestOptions } = opts ?? {};
    return this.get<NameCheck>('name-check', { market, name, ...(company_type ? { company_type } : {}) }, requestOptions);
  }
}

export class Balance extends Resource {
  /** The balance, billing method and saved card in one market (`uk` or `ie`): each market has its own balance. */
  retrieve(market: Market, opts?: RequestOptions) { return this.get('balance', { market }, opts); }
  /** The balance ledger in one market, newest first. */
  entries(market: Market, params: ListParams = {}, opts?: RequestOptions) { return this.page('balance/entries', { market, ...params }, opts); }
}

export class Customers extends Resource {
  list(params: ListParams & { external_reference?: string; created_from?: string; created_to?: string; q?: string } = {}, opts?: RequestOptions) { return this.page<Customer>('customers', params, opts); }
  create(params: CreateCustomerParams, opts?: RequestOptions) { return this.post<Customer>('customers', params, opts); }
  retrieve(id: string, opts?: RequestOptions) { return this.get<Customer>(`customers/${enc(id)}`, undefined, opts); }
  update(id: string, params: UpdateCustomerParams, opts?: RequestOptions) { return this.patch<Customer>(`customers/${enc(id)}`, params, opts); }
}

export class WebhookEndpoints extends Resource {
  list(opts?: RequestOptions) { return this.page<WebhookEndpoint>('webhook-endpoints', {}, opts); }
  create(params: WebhookEndpointParams & { url: string }, opts?: RequestOptions) { return this.post<WebhookEndpoint>('webhook-endpoints', params, opts); }
  retrieve(id: string, opts?: RequestOptions) { return this.get<WebhookEndpoint>(`webhook-endpoints/${enc(id)}`, undefined, opts); }
  update(id: string, params: WebhookEndpointParams, opts?: RequestOptions) { return this.patch<WebhookEndpoint>(`webhook-endpoints/${enc(id)}`, params, opts); }
  delete(id: string, opts?: RequestOptions) { return this.del(`webhook-endpoints/${enc(id)}`, opts); }
  rotateSecret(id: string, opts?: RequestOptions) { return this.post<WebhookEndpoint>(`webhook-endpoints/${enc(id)}/rotate-secret`, {}, opts); }
}

export class Events extends Resource {
  list(params: ListParams & { type?: string } = {}, opts?: RequestOptions) { return this.page<WebhookEvent>('events', params, opts); }
  retrieve(id: string, opts?: RequestOptions) { return this.get<WebhookEvent>(`events/${enc(id)}`, undefined, opts); }
}

/** Sandbox simulator (sf_test_ keys only). */
export class Sandbox extends Resource {
  /**
   * `params` is the note (the reason for changes_requested and rejected) or `{ note, incorporated_on }`;
   * `incorporated_on` (YYYY-MM-DD, up to 3 years ago, with `incorporated` only) backdates the company.
   */
  simulateFormation(id: string, outcome: FormationSimulationOutcome, params?: string | FormationSimulationParams | null, opts?: RequestOptions) {
    const extra: FormationSimulationParams = typeof params === 'string' ? { note: params } : (params ?? {});
    const body = Object.fromEntries(Object.entries({ outcome, ...extra }).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    return this.post<Formation>(`sandbox/formations/${enc(id)}/simulate`, body, opts);
  }
  /**
   * Play our team's check on an Irish company added by number while its `claim_status` is "pending":
   * `claim_verified` returns the company, `claim_rejected` removes it.
   */
  simulateCompany(id: string, outcome: CompanySimulationOutcome, opts?: RequestOptions) {
    return this.post<Company>(`sandbox/companies/${enc(id)}/simulate`, { outcome }, opts);
  }
  simulateFiling(id: string, outcome: FilingSimulationOutcome, note?: string | null, opts?: RequestOptions) {
    return this.post<Filing>(`sandbox/filings/${enc(id)}/simulate`, note ? { outcome, note } : { outcome }, opts);
  }
  /** Add test credit to your sandbox balance. `amount` is in minor units (100 to 1,000,000). */
  topUp(market: Market, amount: number, opts?: RequestOptions) { return this.post('sandbox/balance/top-up', { market, amount }, opts); }
}
