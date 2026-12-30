// node --experimental-strip-types --test tests/reg131.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { voucherPayload, registrationError } from '../src/scripts/registration/voucher.ts';
import { submitRegistration, registerGuest } from '../src/scripts/registration/api-client.ts';

const field = value => ({ querySelector: selector => selector === '[data-voucher]' ? { value } : null });

test('prázdný kód se neposílá', () => {
  assert.deepEqual(voucherPayload(field('  ')), {});
});

test('oba endpointy dostanou kód mimo form a zachytí i HTML 429', async ctx => {
  const calls = [];
  ctx.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url.split('/').pop(), JSON.parse(options.body)]);
    return new Response('limit', { status: 429 });
  });
  const payload = { form: {}, ...voucherPayload(field('  Ab12  ')) };
  const user = await submitRegistration('TEST', 'test', payload);
  const guest = await registerGuest('TEST', payload);
  assert.deepEqual(calls, ['register', 'register-guest'].map(path => [path, { form: {}, voucher: 'Ab12' }]));
  for (const result of [user, guest]) assert.equal(result.error.code, 'too_many_attempts');
});

test('422 zachová všechny podrobnosti včetně plných míst', () => {
  assert.equal(registrationError({ code: 'validation_failed', message: 'Chyby',
    details: { 'form.a': 'Vyber', 'form.b': 'Plno' } }), 'Chyby — Vyber — Plno');
});

for (const lang of ['cs', 'de', 'en', 'sk', 'uk']) {
  test('překlady ' + lang, () => {
    const dict = JSON.parse(readFileSync(new URL('../src/i18n/ui/' + lang + '.json', import.meta.url), 'utf8'));
    assert.ok(dict['reg.voucher']);
    for (const code of ['registration_closed', 'voucher_invalid', 'voucher_required', 'too_many_attempts', 'busy']) {
      const message = registrationError({ code }, key => dict[key]);
      assert.ok(message);
      assert.equal(message, dict['reg.error.' + code]);
    }
  });
}
