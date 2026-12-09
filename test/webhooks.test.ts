import { describe, expect, it } from 'vitest';
import { SignatureVerificationError, constructEvent, generateTestHeader, isValidSignature, webhooks } from '../src/index.js';
import { createHmac } from 'node:crypto';

const SECRET = 'whsec_test';
const BODY = '{"id":"evt_1","type":"formation.incorporated","environment":"test","created_at":"2026-12-09T10:00:00+00:00","data":{"id":"frm_1"}}';
const NOW = 1_800_000_000;

describe('webhook signatures', () => {
  it('matches the server scheme: t=<unix>,v1=<hmac-sha256 of "t.body">', async () => {
    const expected = createHmac('sha256', SECRET).update(`${NOW}.${BODY}`).digest('hex');

    expect(await generateTestHeader(BODY, SECRET, NOW)).toBe(`t=${NOW},v1=${expected}`);
  });

  it('builds the event from a valid signature', async () => {
    const event = await constructEvent(BODY, await generateTestHeader(BODY, SECRET, NOW), SECRET, { now: NOW + 5 });

    expect(event.type).toBe('formation.incorporated');
    expect((event.data as { id: string }).id).toBe('frm_1');
  });

  it('accepts raw bytes', async () => {
    const header = await generateTestHeader(BODY, SECRET, NOW);

    expect(await isValidSignature(new TextEncoder().encode(BODY), header, SECRET, { now: NOW })).toBe(true);
  });

  it('rejects a stale timestamp at the 300 s edge, a tampered body and a wrong secret', async () => {
    const header = await generateTestHeader(BODY, SECRET, NOW);

    expect(await isValidSignature(BODY, header, SECRET, { now: NOW + 300 })).toBe(true);
    expect(await isValidSignature(BODY, header, SECRET, { now: NOW + 301 })).toBe(false);
    expect(await isValidSignature(BODY + ' ', header, SECRET, { now: NOW })).toBe(false);
    expect(await isValidSignature(BODY, header, 'other', { now: NOW })).toBe(false);
  });

  it('accepts any matching v1 during a secret rotation', async () => {
    const old = await webhooks.sign(BODY, 'old_secret', NOW);
    const current = await webhooks.sign(BODY, SECRET, NOW);

    expect(await isValidSignature(BODY, `t=${NOW},v1=${old},v1=${current}`, SECRET, { now: NOW })).toBe(true);
  });

  it('throws on a missing or malformed header', async () => {
    await expect(constructEvent(BODY, 'garbage', SECRET)).rejects.toBeInstanceOf(SignatureVerificationError);
    await expect(constructEvent(BODY, undefined, SECRET)).rejects.toBeInstanceOf(SignatureVerificationError);
  });
});
