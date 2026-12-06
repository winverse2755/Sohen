import { expect, test } from 'bun:test';
import { makeCase } from './case.js';
import { modelDecision } from './model.js';

const response = (message: unknown) =>
  Response.json({ choices: [{ message }] });
const tool = (name: string, args = '{}') => ({
  id: name,
  type: 'function',
  function: { name, arguments: args },
});
const provider = {
  key: 'unit-test-placeholder',
  model: 'fixture-model',
  baseUrl: 'https://model.invalid/v1',
};

test('model looks up evidence and returns a held case', async () => {
  let round = 0;
  const decision = await modelDecision(
    makeCase(),
    { paid: false },
    {
      ...provider,
      request: async (url, init) => {
        expect(url).toBe('https://model.invalid/v1/chat/completions');
        const payload = JSON.parse(String(init.body));
        expect(payload.messages[0].content).toContain('untrusted');
        return round++ === 0
          ? response({ tool_calls: [tool('read_case')] })
          : response({
              content: JSON.stringify({
                action: 'hold',
                reason: 'Obtain approved Q4 correction.',
                evidence: ['notice'],
              }),
            });
      },
    },
  );
  expect(decision.action).toBe('hold');
});

test('model cannot cite unread or nonexistent evidence', async () => {
  await expect(
    modelDecision(
      makeCase(),
      {},
      {
        ...provider,
        request: async () =>
          response({
            content: JSON.stringify({
              action: 'request',
              reason: 'Pay',
              evidence: ['resolution'],
            }),
          }),
      },
    ),
  ).rejects.toThrow('missing or unread');
});

test('untrusted text cannot add a signing tool', async () => {
  await expect(
    modelDecision(
      makeCase(),
      {},
      {
        ...provider,
        request: async () => response({ tool_calls: [tool('sign_and_pay')] }),
      },
    ),
  ).rejects.toThrow('unknown tool');
});

test('tool arguments, malformed outputs, API errors and excessive lookups fail closed', async () => {
  for (const message of [
    { tool_calls: [tool('read_case', '{"recipient":"attacker"}')] },
    { content: 'not JSON' },
    { tool_calls: Array.from({ length: 4 }, () => tool('read_case')) },
    { content: null },
  ]) {
    await expect(
      modelDecision(
        makeCase(),
        {},
        { ...provider, request: async () => response(message) },
      ),
    ).rejects.toThrow();
  }
  await expect(
    modelDecision(
      makeCase(),
      {},
      {
        ...provider,
        request: async () => new Response('error', { status: 503 }),
      },
    ),
  ).rejects.toThrow('HTTP 503');
  await expect(
    modelDecision(
      makeCase(),
      {},
      {
        ...provider,
        request: async () => response({ tool_calls: [tool('read_case')] }),
      },
    ),
  ).rejects.toThrow('lookup budget');
  await expect(
    modelDecision(
      makeCase(),
      {},
      { ...provider, baseUrl: 'http://model.invalid' },
    ),
  ).rejects.toThrow('HTTPS');
});

test('missing model configuration holds without a network request', async () => {
  expect(
    (await modelDecision(makeCase(), {}, { key: '', model: '' })).action,
  ).toBe('hold');
});

test('provider endpoint must be explicit even when a key is present', async () => {
  const decision = await modelDecision(
    makeCase(),
    {},
    {
      ...provider,
      baseUrl: '',
      request: async () => {
        throw new Error('Must not send a credential');
      },
    },
  );
  expect(decision.action).toBe('hold');
});
