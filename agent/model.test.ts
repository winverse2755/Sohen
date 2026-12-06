import { expect, test } from 'bun:test';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  evaluateCase,
  evidenceHash,
  idHash,
  makeCase,
  resolutionTypes,
} from './case.js';
import { modelDecision } from './model.js';
import type { Case } from './schema.js';

const response = (message: unknown, finishReason = 'stop') =>
  Response.json({ choices: [{ message, finish_reason: finishReason }] });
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
const allTools = () => ({
  content: null,
  reasoning: 'Separate reasoning is not decision JSON.',
  tool_calls: ['read_case', 'read_resolution', 'read_vault'].map((name) =>
    tool(name),
  ),
});
const held = {
  action: 'hold',
  reason: 'Obtain approved Q4 correction.',
  evidence: ['notice'],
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
          ? response(allTools(), 'tool_calls')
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
        request: async (url, init) => {
          expect(url).toBe('https://model.invalid/v1/chat/completions');
          const payload = JSON.parse(String(init.body));
          return payload.tools
            ? response(allTools(), 'tool_calls')
            : response({
                content: JSON.stringify({
                  action: 'request',
                  reason: 'Pay',
                  evidence: ['resolution'],
                }),
              });
        },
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
        request: async () =>
          response({ tool_calls: [tool('sign_and_pay')] }, 'tool_calls'),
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
        { ...provider, request: async () => response(message, 'tool_calls') },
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
        request: async () =>
          response({ tool_calls: [tool('read_case')] }, 'tool_calls'),
      },
    ),
  ).rejects.toThrow();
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

test('Groq gathers tools then returns a schema constrained JSON request without reasoning leakage', async () => {
  let calls = 0;
  const original = makeCase();
  const corrected: Case = {
    ...original,
    correction: {
      reference: 'SOHEN-Q4-001',
      period: '2026-Q4',
      excerpt: 'FICTIONAL approved correction.',
    },
  };
  const resolution = {
    caseId: idHash(corrected.id),
    version: '1',
    cashReference: idHash('cash-receipt-001'),
    couponId: idHash('2026-Q4'),
    token: '0x0000000000000000000000000000000000000001' as const,
    amount: '2000000000',
    registerHash: idHash('fixture-register'),
    evidenceHash: evidenceHash(corrected),
    expiry: '2000000000',
  };
  const signature = await privateKeyToAccount(
    generatePrivateKey(),
  ).signTypedData({
    domain: {
      name: 'Sohen',
      version: '1',
      chainId: 84532,
      verifyingContract: '0x0000000000000000000000000000000000000002',
    },
    types: resolutionTypes,
    primaryType: 'Resolution',
    message: {
      ...resolution,
      version: 1n,
      amount: 2000000000n,
      expiry: 2000000000n,
    },
  });
  const approved: Case = {
    ...corrected,
    resolution: { data: resolution, signature },
  };
  expect(evaluateCase(approved).action).toBe('request');
  const decision = await modelDecision(
    approved,
    { paid: false },
    {
      ...provider,
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'openai/gpt-oss-120b',
      request: async (url, init) => {
        expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
        const body = JSON.parse(String(init.body));
        expect(body.max_tokens).toBeUndefined();
        expect(body.max_completion_tokens).toBe(4096);
        expect(body.reasoning_effort).toBe('low');
        expect(body.include_reasoning).toBe(false);
        expect(body.reasoning_format).toBeUndefined();
        expect(init.signal).toBeInstanceOf(AbortSignal);
        calls++;
        if (calls === 1) {
          expect(body.response_format).toBeUndefined();
          expect(body.tool_choice).toBe('required');
          expect(body.tools).toHaveLength(3);
          return response(allTools(), 'tool_calls');
        }
        expect(body.tools).toBeUndefined();
        expect(body.response_format.type).toBe('json_schema');
        expect(body.response_format.json_schema.strict).toBe(true);
        expect(body.response_format.json_schema.schema.required).toEqual([
          'action',
          'reason',
          'evidence',
        ]);
        const results = body.messages.filter(
          (m: { role: string }) => m.role === 'tool',
        );
        expect(
          results.map((m: { tool_call_id: string }) => m.tool_call_id),
        ).toEqual(['read_case', 'read_resolution', 'read_vault']);
        expect(JSON.parse(results[0].content)).toEqual({
          id: approved.id,
          notice: approved.notice,
          correction: approved.correction,
        });
        expect(JSON.parse(results[1].content)).toEqual(approved.resolution);
        expect(JSON.parse(results[2].content)).toEqual({ paid: false });
        expect(
          body.messages.some((m: { reasoning?: string }) => m.reasoning),
        ).toBe(false);
        return response({
          content: JSON.stringify({
            ...held,
            action: 'request',
            evidence: ['correction', 'resolution', 'vault'],
          }),
          reasoning: 'Not JSON',
        });
      },
    },
  );
  expect(decision.action).toBe('request');
  expect(calls).toBe(2);
});

test('sequential tools have a four call and 16384 completion token upper bound', async () => {
  let calls = 0;
  let budget = 0;
  const decision = await modelDecision(
    makeCase(),
    {},
    {
      ...provider,
      request: async (url, init) => {
        expect(url).toStartWith(provider.baseUrl);
        const body = JSON.parse(String(init.body));
        budget += body.max_completion_tokens;
        expect(body.reasoning_effort).toBeUndefined();
        expect(body.include_reasoning).toBeUndefined();
        if (calls++ < 3) {
          expect(body.tools).toHaveLength(4 - calls);
          return response(
            { tool_calls: [tool(body.tools[0].function.name)] },
            'tool_calls',
          );
        }
        return response({ content: JSON.stringify(held) });
      },
    },
  );
  expect(decision.action).toBe('hold');
  expect(calls).toBe(4);
  expect(budget).toBe(16384);
});

test('truncation and refusal are rejected in tool and final phases without retry', async () => {
  for (const phase of ['tools', 'final']) {
    for (const finish of [
      'length',
      'content_filter',
      'stop',
      'tool_calls',
      'unknown',
      null,
    ]) {
      if (
        (phase === 'tools' && finish === 'tool_calls') ||
        (phase === 'final' && finish === 'stop')
      )
        continue;
      let calls = 0;
      await expect(
        modelDecision(
          makeCase(),
          {},
          {
            ...provider,
            request: async () => {
              calls++;
              if (phase === 'final' && calls === 1)
                return response(allTools(), 'tool_calls');
              return Response.json({
                choices: [
                  {
                    finish_reason: finish,
                    message:
                      phase === 'tools'
                        ? allTools()
                        : { content: JSON.stringify(held) },
                  },
                ],
              });
            },
          },
        ),
      ).rejects.toThrow();
      expect(calls).toBe(phase === 'tools' ? 1 : 2);
    }
  }
});

test('final malformed decisions and tool calls are rejected with no fallback', async () => {
  for (const final of [
    { content: '```json\n{}\n```' },
    { content: JSON.stringify({ ...held, recipient: 'attacker' }) },
    { content: JSON.stringify({ ...held, reason: '' }) },
    { content: JSON.stringify(held), refusal: 'Cannot comply' },
    { content: JSON.stringify(held), tool_calls: [tool('read_case')] },
    { content: null },
  ]) {
    let calls = 0;
    await expect(
      modelDecision(
        makeCase(),
        {},
        {
          ...provider,
          request: async () =>
            calls++ === 0
              ? response(allTools(), 'tool_calls')
              : response(final),
        },
      ),
    ).rejects.toThrow();
    expect(calls).toBe(2);
  }
});

test('oversized tool evidence stops before another provider request', async () => {
  let calls = 0;
  await expect(
    modelDecision(
      makeCase(),
      { oversized: 'x'.repeat(65_536) },
      {
        ...provider,
        request: async () => {
          calls++;
          return response(allTools(), 'tool_calls');
        },
      },
    ),
  ).rejects.toThrow('input budget');
  expect(calls).toBe(1);
});

test('transport errors and malformed provider envelopes fail without retry', async () => {
  for (const fail of ['transport', 'json', 'shape', 'refusal']) {
    let calls = 0;
    await expect(
      modelDecision(
        makeCase(),
        {},
        {
          ...provider,
          request: async () => {
            calls++;
            if (fail === 'transport')
              throw new Error('offline transport failure');
            if (fail === 'json') return new Response('not JSON');
            if (fail === 'shape') return Response.json({ choices: [] });
            return response(
              { ...allTools(), refusal: 'Cannot comply' },
              'tool_calls',
            );
          },
        },
      ),
    ).rejects.toThrow();
    expect(calls).toBe(1);
  }
});
