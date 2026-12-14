# @sureformation/node

[![npm](https://img.shields.io/npm/v/@sureformation/node.svg)](https://www.npmjs.com/package/@sureformation/node) [![CI](https://github.com/Sureformation/sureformation-node/actions/workflows/ci.yml/badge.svg)](https://github.com/Sureformation/sureformation-node/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

The official Node.js and TypeScript library for the Sure Formation Partner API. Form UK and Irish companies, file for them, and follow their progress by webhook.

- No runtime dependencies. It uses native `fetch` and Web Crypto, so it runs on Node 20+, Bun, Deno, Cloudflare Workers and Vercel Edge.
- ESM and CommonJS builds with full TypeScript types.
- The base URL comes from the key: `sf_test_…` uses `https://api-sandbox.sureformation.co.uk/v1`, `sf_live_…` uses `https://api.sureformation.co.uk/v1`. Pass `baseUrl` to override.
- Retries 429, 5xx and network errors with backoff and honours `Retry-After`.
- Sends an `Idempotency-Key` on every POST automatically and reuses it across retries.
- One error class per error type; each error carries `code`, `title`, `detail`, `requestId` and (on 422) `errors`.
- Async cursor pagination and webhook signature verification.

## Install

```bash
npm install @sureformation/node
```

## Quickstart: a UK formation, end to end

```ts
import Sureformation from '@sureformation/node'; // or: const { Sureformation } = require('@sureformation/node')

const sf = new Sureformation(process.env.SUREFORMATION_API_KEY!); // sf_test_...

const check = await sf.nameCheck.check('uk', 'Acme Widgets Ltd');
// Optional, UK only: check the ending against the company type
// await sf.nameCheck.check('uk', 'Acme Widgets Ltd', { company_type: 'private_shares' });
if (!check.can_proceed) throw new Error(check.message);

const formation = await sf.formations.create(
  { market: 'uk', package: 'basic', company_name: 'Acme Widgets Ltd', external_reference: 'ORDER-1001', metadata: { source: 'checkout' } },
  { idempotencyKey: 'order-1001' }, // optional: your own key makes retries safe across processes
);

await sf.formations.updateRegisteredOffice(formation.id, { /* address */ });
await sf.formations.addPerson(formation.id, { /* director */ });
await sf.formations.updateDeclarations(formation.id, { /* declarations */ });

await sf.formations.submit(formation.id, { billing_method: 'balance' });

// When it is incorporated, download the documents.
for await (const doc of (await sf.formations.documents(formation.id)).autoPagingIterator()) {
  const bytes = await sf.documents.download(doc.id); // ArrayBuffer
}
```

## An Irish formation

```ts
await sf.nameCheck.check('ie', 'Acme Widgets Limited');
const formation = await sf.formations.create({ market: 'ie', package: 'basic', company_name: 'Acme Widgets Limited' });

// A filing for a company you hold: see companies.services(id) for the types and their fields ("B1" is an annual return).
// Re-read a company from the register, or prefill an Irish annual return: companies.refresh(id), companies.b1Prefill(id).
const filing = await sf.companies.createFiling(companyId, { type: 'B1', data: { /* fields */ } });
await sf.filings.submit(filing.id, { billing_method: 'card' });
await sf.filings.payLateFee(filing.id); // after a filing.late_fee_due event

// Irish signatures: who still has to sign, then (signature_collection: 'partner') send the signed scan back.
const sig = await sf.formations.signatures(formation.id); // sig.status: not_requested | pending | signed
await sf.formations.uploadSignedSignaturePages(formation.id, { data: bytes, filename: 'signed.pdf', contentType: 'application/pdf' });
const pages = await sf.filings.signaturePages(filing.id); // ArrayBuffer, once filing.awaiting_signature fires
await sf.companies.uploadDocument(company.id, { type: 'minutes', title: 'AGM 2025' }, file);
```

## Webhook receiver

```ts
const endpoint = await sf.webhookEndpoints.create({
  url: 'https://example.com/hooks/sureformation',
  events: ['formation.incorporated', 'filing.updated', 'payment.failed'],
});
// store endpoint.secret: it is only returned here (and by rotateSecret)
```

```ts
import express from 'express';
import { constructEvent, SIGNATURE_HEADER, SignatureVerificationError } from '@sureformation/node';

const app = express();
app.post('/hooks/sureformation', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const event = await constructEvent(req.body, req.header(SIGNATURE_HEADER), process.env.SUREFORMATION_WEBHOOK_SECRET!);
    if (event.type === 'formation.incorporated') {
      // event.data is the formation
    }
    res.sendStatus(200);
  } catch (error) {
    if (error instanceof SignatureVerificationError) return res.sendStatus(400);
    throw error;
  }
});
```

The header is `Sureformation-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "t.body">`. Pass the RAW body. The check compares in constant time, rejects a timestamp more than 300 seconds old (`{ tolerance }`) and accepts any matching `v1`, so a secret rotation does not break it. Delivery is at least once: deduplicate on `event.id` (also the `Sureformation-Event-Id` header).

## Sandbox: simulate outcomes

```ts
await sf.sandbox.topUp('uk', 50000); // minor units
await sf.sandbox.simulateFormation(formation.id, 'incorporated'); // approved | changes_requested | incorporated | rejected
await sf.sandbox.simulateFiling(filing.id, 'accepted');           // accepted | rejected
await sf.sandbox.simulateFormation(formation.id, 'incorporated', { incorporated_on: '2025-01-15' }); // backdated
await sf.sandbox.simulateCompany(company.id, 'claim_verified');   // claim_verified | claim_rejected (Irish claims)
```

## Resources

`partner`, `formations`, `companies`, `filings`, `serviceRequests`, `documents`, `products`, `officeAddresses`, `nameCheck`, `balance`, `customers`, `webhookEndpoints`, `events` and `sandbox` have the same methods as the [PHP SDK](../php/README.md#resources), with `list()` in place of `all()` and `delete()` in place of `remove()`. `sf.request(method, path, { query, body })` calls any endpoint the SDK does not cover yet. Responses are plain objects; `formations`, `companies`, `filings`, `serviceRequests`, `customers`, `webhookEndpoints`, `partner` and `nameCheck` have TypeScript interfaces, and `lastResponse` (non-enumerable) carries the request id, status and headers.

List filters on formations and companies: `limit` (1 to 100), `customer_id`, `external_reference`, `created_from`, `created_to`, `q`, `status`. Money is an integer in minor units.

## Pagination

```ts
for await (const formation of (await sf.formations.list({ limit: 100, status: 'draft' })).autoPagingIterator()) {
  // fetches the next page with cursor = meta.next_cursor as you go
}
const first500 = await (await sf.formations.list()).toArray(500);
```

## Errors

```ts
import { PaymentFailedError, ValidationError, ConflictError, RateLimitError, SureformationError } from '@sureformation/node';

try {
  await sf.formations.submit(id);
} catch (error) {
  if (error instanceof PaymentFailedError) { /* 402 insufficient_balance, no_card, card_declined... */ }
  else if (error instanceof ValidationError) console.log(error.errors.company_name?.[0]);
  else if (error instanceof ConflictError) { /* 409 formation_not_editable, order_not_payable... */ }
  else if (error instanceof RateLimitError) console.log(error.retryAfter);
  else if (error instanceof SureformationError) console.log(error.code, error.requestId);
}
```

| Status / code | Class |
|---|---|
| 401 | `AuthenticationError` |
| 402 | `PaymentFailedError` |
| 403 | `PermissionError` |
| 404 | `NotFoundError` |
| 409 | `ConflictError` |
| `idempotency_*` | `IdempotencyError` |
| 422 `validation_failed` | `ValidationError` |
| other 4xx | `InvalidRequestError` |
| 429 | `RateLimitError` |
| 5xx | `ApiError` |
| no response | `ApiConnectionError` |

## Options

`baseUrl`, `timeout` (30000 ms), `maxRetries` (2), `maxRetryDelay` (30000 ms), `fetch`, `headers`, `userAgent`. Per request: `idempotencyKey`, `headers`, `signal`.

MIT licensed. Docs: https://developers.sureformation.co.uk
