/** Money is an integer in minor units (pence for GBP, cent for EUR). Times are ISO 8601 strings. */
export type MinorUnits = number;

export type Market = 'uk' | 'ie';
export type BillingMethod = 'balance' | 'card';

export interface Meta {
  next_cursor?: string | null;
  [key: string]: unknown;
}

/** Every resource carries at least these; unknown fields are kept. */
export interface SureformationObject {
  id: string;
  object?: string;
  [key: string]: unknown;
}

/** A free-form bag of fields (a sub-resource body, a filing's data, ...). */
export type Params = Record<string, unknown>;

/** Filters shared by list calls. `limit` is 1 to 100. */
export interface ListParams {
  limit?: number;
  cursor?: string;
  [key: string]: string | number | boolean | null | undefined;
}

/** Extra filters on formations and companies. */
export interface ResourceListParams extends ListParams {
  market?: Market;
  status?: string;
  customer_id?: string;
  external_reference?: string;
  /** ISO 8601 date or time. */
  created_from?: string;
  created_to?: string;
  /** Free-text search. */
  q?: string;
}

export type FormationStatus =
  | 'draft' | 'paid' | 'submitted' | 'in_review' | 'changes_requested' | 'approved' | 'filed'
  | 'incorporated' | 'registry_rejected' | 'cancelled' | 'refunded';

export type Channel = 'api' | 'web';

/** Fields every formation, company and filing resource carries since customers were added. */
export interface PartnerFields {
  customer_id?: string | null;
  external_reference?: string | null;
  metadata?: Record<string, unknown>;
  channel?: Channel;
}

export type SignatureCollection = 'sure_formation' | 'partner';

export interface Formation extends SureformationObject, PartnerFields {
  reference: string;
  market: Market;
  status: FormationStatus;
  company_name: string;
  name: string;
  name_ending?: string | null;
  company_type?: string | null;
  company_number?: string | null;
  order?: Record<string, unknown> | null;
  submitted_at?: string | null;
  incorporated_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  /** On a single formation only. */
  /** Includes `office_address_id` (number or null) when the registered office is one of ours. */
  company?: Record<string, unknown>;
  /** Each person includes `service_address_id` (number or null). */
  people?: Array<Record<string, unknown>>;
  share_classes?: Array<Record<string, unknown>>;
  shareholdings?: Array<Record<string, unknown>>;
  declarations?: Array<Record<string, unknown>>;
  readiness?: Record<string, unknown>;
  changes_requested_reason?: string | null;
  /** Irish formations: who collects the CRO signatures. Null for UK. */
  signature_collection?: SignatureCollection | null;
}

export interface CreateFormationParams {
  market: Market;
  package: string;
  company_name: string;
  services?: string[];
  same_name_consent?: boolean;
  /** Irish only. */
  signature_collection?: SignatureCollection;
  customer_id?: string;
  external_reference?: string;
  metadata?: Record<string, unknown>;
}

export interface UpdatePartnerFieldsParams {
  customer_id?: string | null;
  external_reference?: string | null;
  metadata?: Record<string, unknown>;
}

export interface Product {
  id: string;
  /** Ids of the office addresses this product supplies (see `officeAddresses.list()`), or null. */
  addresses: number[] | null;
  [key: string]: unknown;
}

export interface OfficeAddress {
  id: number;
  label: string;
  address: { line_1: string; line_2: string | null; town: string; county: string | null; postcode: string; country: string };
  jurisdictions: string[];
  is_default: boolean;
  registered_office: { supplied: boolean; products: string[] };
  service_address: { supplied: boolean; products: string[] };
}

/** A current officer as the register shows it. */
export interface CompanyOfficer {
  name: string;
  role: string;
  appointed_on: string | null;
  /** Ireland: the CRO relationship id, sent as B10's `officer_id` and `signatory_id` (null until the next register sync). */
  relationship_id?: string | null;
  /** UK: as Companies House publishes them, when known. */
  birth_month?: number | null;
  birth_year?: number | null;
}

export interface Company extends SureformationObject, PartnerFields {
  market: Market;
  company_number: string;
  name: string;
  status: string;
  company_type?: string | null;
  incorporated_on?: string | null;
  formation_id?: string | null;
  registered_office?: Record<string, unknown> | null;
  officers?: CompanyOfficer[];
  next_confirmation_statement_due?: string | null;
  next_accounts_due?: string | null;
  next_annual_return_due?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface ImportCompanyParams {
  market: Market;
  company_number: string;
  authentication_code: string;
  company_name?: string | null;
}

export interface Filing extends SureformationObject, PartnerFields {
  company_id: string | null;
  market: Market;
  type: string;
  form_code: string;
  name: string;
  status: string;
  reference?: string | null;
  rejection_reason?: string | null;
  editable: boolean;
  paid: boolean;
  order?: Record<string, unknown> | null;
  late_fee_due?: Record<string, unknown> | null;
  /** Irish filings awaiting a signature: the CRO signature pages PDF. */
  signature_pages_url?: string | null;
  files?: Record<string, unknown>;
  submitted_at?: string | null;
  filed_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface ServiceRequest extends SureformationObject, PartnerFields {
  company_id: string | null;
  market: Market;
  type: string;
  name: string;
  status: string;
  answers?: Record<string, unknown>;
  message?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
}

export type CustomerNotifications = 'partner' | 'customer';

export interface Customer extends SureformationObject {
  object: 'customer';
  name: string;
  email: string;
  phone?: string | null;
  external_reference?: string | null;
  metadata: Record<string, unknown>;
  notifications: CustomerNotifications;
}

export interface CreateCustomerParams {
  name: string;
  email: string;
  phone?: string | null;
  external_reference?: string | null;
  metadata?: Record<string, unknown>;
  notifications?: CustomerNotifications;
}

export type UpdateCustomerParams = Partial<CreateCustomerParams>;

export interface DocumentInfo extends SureformationObject {
  type: string;
  name: string;
  mime_type: string | null;
  size: number | null;
  download_url: string;
  metadata?: Record<string, string> | unknown[] | null;
  created_at?: string | null;
}

export type CompanyDocumentType =
  | 'certificate_of_incorporation' | 'articles' | 'constitution' | 'register' | 'minutes' | 'annual_return' | 'accounts' | 'other';

export interface UploadCompanyDocumentParams {
  type: CompanyDocumentType;
  title?: string | null;
  metadata?: Record<string, string> | null;
}

export interface UploadedCompanyDocument extends SureformationObject {
  type: string;
  name: string;
  filing_id: string | null;
  mime_type: string | null;
  size: number | null;
  metadata: Record<string, string> | unknown[] | null;
  created_at: string | null;
}

export type SignatureStatus = 'not_requested' | 'pending' | 'signed';

export interface SignaturePagesFile {
  id: string;
  download_url: string;
}

export interface SignedPagesFile extends SignaturePagesFile {
  uploaded: boolean;
  created_at: string | null;
}

export interface FormationSigner {
  person_id: string;
  name: string;
  role: 'director' | 'secretary' | 'subscriber';
  signs: Array<'declaration' | 'consent' | 'subscriber'>;
  status: 'pending' | 'signed';
  method: 'e_sign' | 'uploaded' | null;
  signed_at: string | null;
}

/** GET /v1/formations/{id}/signatures (Irish formations). */
export interface FormationSignatures {
  formation_id: string;
  status: SignatureStatus;
  collection: SignatureCollection;
  signature_pages: SignaturePagesFile | null;
  signed_pages: SignedPagesFile[];
  signers: FormationSigner[];
}

export interface Partner extends SureformationObject {
  name: string;
  environment: 'test' | 'live';
  markets: Array<{ market: Market; currency: string }>;
  key: { id: string | null; name: string | null; scopes: string[]; expires_at: string | null };
}

export type NameCheckCompanyType = 'private_shares' | 'private_guarantee' | 'plc' | 'llp';

export interface NameCheck {
  market: Market;
  name: string;
  base_name: string;
  ending: string | null;
  status: string;
  checked: boolean;
  can_proceed: boolean;
  same_name_allowed?: boolean;
  message: string;
  matches: Array<{ name: string; number?: string | null; status?: string | null }>;
  restricted_words: Array<{ word: string; consent_from: string | null }>;
}

export interface WebhookEndpointParams {
  url?: string;
  events?: WebhookEventType[];
  description?: string | null;
  enabled?: boolean;
}

export interface WebhookEndpoint extends SureformationObject {
  url: string;
  events: string[];
  description: string | null;
  enabled: boolean;
  /** Returned only by create and rotateSecret. */
  secret?: string;
}

export type WebhookEventType =
  | 'formation.submitted' | 'formation.changes_requested' | 'formation.approved' | 'formation.filed'
  | 'formation.incorporated' | 'formation.rejected' | 'formation.cancelled' | 'formation.documents_ready'
  | 'filing.updated' | 'filing.late_fee_due' | 'service_request.updated' | 'payment.failed' | 'balance.low'
  | 'company.status_changed' | 'company.confirmation_statement_due' | 'company.accounts_due'
  | 'formation.signatures_required' | 'formation.signatures_completed' | 'filing.awaiting_signature'
  | 'company.claim_verified' | 'company.claim_rejected' | 'company.updated';

/** GET /companies/{id}/filings/B1/prefill: every B1 `data` field with the value a new B1 starts from. */
export interface B1Prefill {
  register_loaded: boolean;
  register_directors: string[];
  register_secretaries: string[];
  register_office: string;
  has_register_members: boolean;
  members: Array<{ first_name: string; last_name: string; address: string; share_class: string; shares: string; past: boolean }>;
  annual_return_date: string;
  made_up_to: string;
  last_return_date: string;
  financial_year_from: string;
  financial_year_to: string;
  [field: string]: unknown;
}

/** A webhook event, as sent to your endpoint and listed by GET /v1/events. `data` is the resource it is about. */
export interface WebhookEvent<T = Record<string, unknown>> {
  id: string;
  type: WebhookEventType | (string & {});
  environment: 'test' | 'live';
  created_at: string;
  data: T;
}

export type FormationSimulationOutcome = 'approved' | 'changes_requested' | 'incorporated' | 'rejected';
export type FilingSimulationOutcome = 'accepted' | 'rejected';
export type CompanySimulationOutcome = 'claim_verified' | 'claim_rejected';

export interface FormationSimulationParams {
  note?: string | null;
  /** YYYY-MM-DD, up to 3 years ago; with outcome `incorporated` only. */
  incorporated_on?: string | null;
}

/** A file to upload: a Blob/File, or raw data with a filename. */
export type UploadFile = Blob | { data: Blob | Uint8Array | ArrayBuffer | string; filename: string; contentType?: string };
