import { describe, expect, it, vi } from 'vitest';
import {
  ApiConnectionError, AuthenticationError, ConflictError, IdempotencyError, InvalidRequestError, NotFoundError, PaymentFailedError,
  PermissionError, RateLimitError, Sureformation, ValidationError, ApiError,
} from '../src/index.js';

type Call = { url: string; init: RequestInit };

function mockFetch(responses: Array<Response | Error>) {
  const calls: Call[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error('No more mocked responses');
    if (next instanceof Error) throw next;
    return next;
  });
  return { fetch, calls };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json', ...headers } });

const problem = (status: number, code: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  json(status, { type: `https://developers.sureformation.co.uk/errors#${code}`, code, title: `Title ${code}`, status, detail: 'Detail', request_id: 'req_1', ...extra }, headers);

const header = (call: Call, name: string) => (call.init.headers as Record<string, string>)[name];

function client(responses: Array<Response | Error>, key = 'sf_test_abc') {
  const mock = mockFetch(responses);
  const sleeps: number[] = [];
  const sf = new Sureformation(key, { fetch: mock.fetch, sleep: async (ms) => { sleeps.push(ms); } });
  return { sf, sleeps, ...mock };
}

describe('Sureformation client', () => {
  it('picks the base URL from the key prefix', () => {
    expect(client([]).sf.baseUrl).toBe('https://api-sandbox.sureformation.co.uk/v1');
    expect(client([], 'sf_live_abc').sf.baseUrl).toBe('https://api.sureformation.co.uk/v1');
    expect(new Sureformation('sf_live_x', { baseUrl: 'http://localhost/v1/' }).baseUrl).toBe('http://localhost/v1');
    expect(client([]).sf.isTest).toBe(true);
    expect(() => new Sureformation('nope')).toThrow();
  });

  it('sends company_type on a name check only when given', async () => {
    const { sf, calls } = client([json(200, { data: { can_proceed: true } }), json(200, { data: { can_proceed: true } })]);

    await sf.nameCheck.check('uk', 'Acme Ltd');
    await sf.nameCheck.check('uk', 'Acme LLP', { company_type: 'llp' });

    expect(new URL(calls[0]!.url).searchParams.has('company_type')).toBe(false);
    expect(new URL(calls[1]!.url).searchParams.get('company_type')).toBe('llp');
  });

  it('creates a formation with auth, JSON and an automatic Idempotency-Key', async () => {
    const { sf, calls } = client([json(201, { data: { id: 'frm_1', status: 'draft' } }, { 'Request-Id': 'req_9' })]);

    const formation = await sf.formations.create({ market: 'uk', package: 'basic', company_name: 'Acme Ltd', external_reference: 'ORDER-1' });

    expect(formation.id).toBe('frm_1');
    expect(formation.lastResponse?.requestId).toBe('req_9');
    expect(calls[0]!.url).toBe('https://api-sandbox.sureformation.co.uk/v1/formations');
    expect(calls[0]!.init.method).toBe('POST');
    expect(header(calls[0]!, 'Authorization')).toBe('Bearer sf_test_abc');
    expect(header(calls[0]!, 'Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    expect(header(calls[0]!, 'User-Agent')).toMatch(/^sureformation-node\//);
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ market: 'uk', package: 'basic', company_name: 'Acme Ltd', external_reference: 'ORDER-1' });
  });

  it('reuses the Idempotency-Key across retries and honours a custom key', async () => {
    const { sf, calls, sleeps } = client([problem(503, 'server_error'), json(200, { data: { id: 'frm_1' } }), json(200, { data: {} })]);

    await sf.formations.submit('frm_1', { billing_method: 'balance' });
    await sf.formations.cancel('frm_1', { idempotencyKey: 'mine' });

    expect(calls).toHaveLength(3);
    expect(header(calls[0]!, 'Idempotency-Key')).toBe(header(calls[1]!, 'Idempotency-Key'));
    expect(header(calls[2]!, 'Idempotency-Key')).toBe('mine');
    expect(sleeps).toHaveLength(1);
  });

  it('does not send an Idempotency-Key on GET or PATCH', async () => {
    const { sf, calls } = client([json(200, { data: { id: 'frm_1' } }), json(200, { data: { id: 'frm_1' } })]);

    await sf.formations.retrieve('frm_1');
    await sf.formations.update('frm_1', { customer_id: 'cus_1', metadata: { a: 1 } });

    expect(header(calls[0]!, 'Idempotency-Key')).toBeUndefined();
    expect(calls[1]!.init.method).toBe('PATCH');
    expect(header(calls[1]!, 'Idempotency-Key')).toBeUndefined();
  });

  it('honours Retry-After and throws RateLimitError when retries run out', async () => {
    const limited = () => problem(429, 'rate_limited', {}, { 'Retry-After': '3' });
    const { sf, sleeps } = client([limited(), limited(), limited()]);

    const error = await sf.partner.retrieve().catch((e) => e);

    expect(error).toBeInstanceOf(RateLimitError);
    expect((error as RateLimitError).retryAfter).toBe(3);
    expect(sleeps).toEqual([3000, 3000]);
  });

  it('retries network errors, then wraps them', async () => {
    const { sf, calls } = client([new Error('a'), new Error('b'), new Error('c')]);

    await expect(sf.partner.retrieve()).rejects.toBeInstanceOf(ApiConnectionError);
    expect(calls).toHaveLength(3);
  });

  it('does not retry a 4xx', async () => {
    const { sf, calls } = client([problem(404, 'not_found')]);

    await expect(sf.formations.retrieve('x')).rejects.toBeInstanceOf(NotFoundError);
    expect(calls).toHaveLength(1);
  });

  it.each([
    [401, 'unauthenticated', AuthenticationError],
    [402, 'insufficient_balance', PaymentFailedError],
    [403, 'missing_scope', PermissionError],
    [404, 'not_found', NotFoundError],
    [409, 'formation_not_editable', ConflictError],
    [409, 'idempotency_in_progress', IdempotencyError],
    [422, 'idempotency_key_reused', IdempotencyError],
    [422, 'formation_not_ready', InvalidRequestError],
    [500, 'server_error', ApiError],
  ])('maps %i %s to its error class', async (status, code, Class) => {
    const mock = mockFetch([problem(status, code)]);
    const noRetry = new Sureformation('sf_test_abc', { fetch: mock.fetch, maxRetries: 0 });

    const error = await noRetry.partner.retrieve().catch((e) => e);

    expect(error).toBeInstanceOf(Class);
    expect(error.code).toBe(code);
    expect(error.status).toBe(status);
    expect(error.requestId).toBe('req_1');
    expect(error.type).toBe(`https://developers.sureformation.co.uk/errors#${code}`);
    expect(error.message).toContain(`Title ${code}`);
  });

  it('exposes field errors on a ValidationError', async () => {
    const { sf } = client([problem(422, 'validation_failed', { errors: { company_name: ['Required.'] } })]);

    const error = await sf.formations.create({} as never).catch((e) => e);

    expect(error).toBeInstanceOf(ValidationError);
    expect(error.errors).toEqual({ company_name: ['Required.'] });
  });

  it('walks every page with the cursor', async () => {
    const { sf, calls } = client([
      json(200, { data: [{ id: 'a' }, { id: 'b' }], meta: { next_cursor: 'c1' } }),
      json(200, { data: [{ id: 'c' }], meta: { next_cursor: null } }),
    ]);

    const ids: string[] = [];
    for await (const f of (await sf.formations.list({ limit: 2, status: 'draft' })).autoPagingIterator()) ids.push(f.id);

    expect(ids).toEqual(['a', 'b', 'c']);
    const second = new URL(calls[1]!.url);
    expect(Object.fromEntries(second.searchParams)).toEqual({ limit: '2', status: 'draft', cursor: 'c1' });
  });

  it('sends the new list filters and customer calls', async () => {
    const { sf, calls } = client([json(200, { data: [], meta: {} }), json(201, { data: { id: 'cus_1', object: 'customer', notifications: 'partner' } })]);

    await sf.companies.list({ customer_id: 'cus_1', external_reference: 'A-1', created_from: '2026-01-01', created_to: '2026-02-01', q: 'acme', status: 'active' });
    const customer = await sf.customers.create({ name: 'Ada', email: 'ada@example.com', notifications: 'partner' });

    expect(Object.fromEntries(new URL(calls[0]!.url).searchParams)).toMatchObject({ customer_id: 'cus_1', q: 'acme', created_to: '2026-02-01' });
    expect(calls[1]!.url).toMatch(/\/v1\/customers$/);
    expect(customer.notifications).toBe('partner');
  });

  it('downloads a document as bytes', async () => {
    const { sf, calls } = client([new Response(new Uint8Array([37, 80, 68, 70]), { status: 200, headers: { 'Content-Type': 'application/pdf' } })]);

    const bytes = await sf.documents.download('doc_1');

    expect(new Uint8Array(bytes)).toEqual(new Uint8Array([37, 80, 68, 70]));
    expect(calls[0]!.url).toMatch(/\/documents\/doc_1\/download$/);
  });

  it('uploads a file as multipart', async () => {
    const { sf, calls } = client([json(201, { data: { id: 'doc_1' } })]);

    await sf.formations.uploadDocument('frm_1', 'id_proof', { data: 'abc', filename: 'id.pdf', contentType: 'application/pdf' });

    const form = calls[0]!.init.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('type')).toBe('id_proof');
    expect((form.get('file') as File).name).toBe('id.pdf');
    expect(header(calls[0]!, 'Content-Type')).toBeUndefined();
    expect(header(calls[0]!, 'Idempotency-Key')).toBeTruthy();
  });

  it('covers the Irish signature endpoints', async () => {
    const { sf, calls } = client([
      json(200, { data: { formation_id: 'frm_1', status: 'pending', signers: [] } }),
      json(201, { data: { id: 'doc_1' } }),
      new Response(new Uint8Array([37, 80, 68, 70]), { status: 200, headers: { 'Content-Type': 'application/pdf' } }),
      json(200, { data: { id: 'fil_1' } }),
      json(201, { data: { id: 'doc_2' } }),
      problem(409, 'filing_not_awaiting_signature'),
    ]);
    const file = { data: 'abc', filename: 's.pdf', contentType: 'application/pdf' };

    expect((await sf.formations.signatures('frm_1')).status).toBe('pending');
    expect(calls[0]!.url).toMatch(/\/formations\/frm_1\/signatures$/);

    await sf.formations.uploadSignedSignaturePages('frm_1', file);
    expect((calls[1]!.init.body as FormData).get('type')).toBe('signed_signature_pages');

    expect(new Uint8Array(await sf.filings.signaturePages('fil_1'))).toEqual(new Uint8Array([37, 80, 68, 70]));
    expect(calls[2]!.url).toMatch(/\/filings\/fil_1\/signature-pages$/);

    await sf.filings.uploadSignedSignaturePages('fil_1', file);
    expect((calls[3]!.init.body as FormData).get('field')).toBe('signed_signature_pages');

    await sf.companies.uploadDocument('cmp_1', { type: 'minutes', title: 'AGM', metadata: { year: '2025' } }, file);
    const form = calls[4]!.init.body as FormData;
    expect(calls[4]!.url).toMatch(/\/companies\/cmp_1\/documents$/);
    expect([form.get('type'), form.get('title'), form.get('metadata[year]')]).toEqual(['minutes', 'AGM', '2025']);
    expect(header(calls[4]!, 'Idempotency-Key')).toBeTruthy();

    await expect(sf.filings.signaturePages('fil_2')).rejects.toMatchObject({ code: 'filing_not_awaiting_signature' });
  });

  it('simulates in the sandbox', async () => {
    const { sf, calls } = client([json(200, { data: {} }), json(200, { data: {} })]);

    await sf.sandbox.simulateFormation('frm_1', 'rejected', 'Name clash');
    await sf.sandbox.topUp('uk', 50000);

    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ outcome: 'rejected', note: 'Name clash' });
    expect(calls[1]!.url).toMatch(/\/sandbox\/balance\/top-up$/);
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({ market: 'uk', amount: 50000 });
  });

  it('refreshes a company and reads the B1 prefill', async () => {
    const { sf, calls } = client([json(200, { data: { id: 'co_1' } }), json(200, { data: { register_loaded: true } })]);

    await sf.companies.refresh('co_1');
    const prefill = await sf.companies.b1Prefill('co_1');

    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.url).toMatch(/\/companies\/co_1\/refresh$/);
    expect(calls[1]!.url).toMatch(/\/companies\/co_1\/filings\/B1\/prefill$/);
    expect(prefill.register_loaded).toBe(true);
  });

  it('backdates a sandbox incorporation and simulates a claim', async () => {
    const { sf, calls } = client([json(200, { data: {} }), json(200, { data: {} })]);

    await sf.sandbox.simulateFormation('frm_1', 'incorporated', { incorporated_on: '2025-01-15' });
    await sf.sandbox.simulateCompany('co_1', 'claim_verified');

    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ outcome: 'incorporated', incorporated_on: '2025-01-15' });
    expect(calls[1]!.url).toMatch(/\/sandbox\/companies\/co_1\/simulate$/);
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({ outcome: 'claim_verified' });
  });

  it('lists office addresses with filters', async () => {
    const { sf, calls } = client([json(200, { data: [{ id: 7, label: 'London office', is_default: true }] })]);

    const page = await sf.officeAddresses.list({ product: 'registered-office', jurisdiction: 'england-wales' });

    expect(calls[0]!.url).toMatch(/\/office-addresses\?/);
    expect(calls[0]!.url).toContain('product=registered-office');
    expect(calls[0]!.url).toContain('jurisdiction=england-wales');
    expect(page.data[0]!.id).toBe(7);
  });

  it('reads the balance and its ledger per market', async () => {
    const { sf, calls } = client([json(200, { data: { balance: 0 } }), json(200, { data: [], meta: { next_cursor: null } })]);

    await sf.balance.retrieve('ie');
    await sf.balance.entries('uk', { limit: 10 });

    expect(calls[0]!.url).toMatch(/\/balance\?market=ie$/);
    expect(calls[1]!.url).toContain('market=uk');
    expect(calls[1]!.url).toContain('limit=10');
  });
});
