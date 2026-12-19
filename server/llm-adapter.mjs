import { redactPII } from '../shared/dossier.mjs';
import { isOverride } from '../shared/persona-engine.mjs';

export function detectLlmProvider(config) {
  if (config.llmBaseUrl && config.openAiApiKey) return 'custom-openai';
  if (config.openAiApiKey) return 'openai';
  if (config.geminiApiKey) return 'gemini';
  if (config.anthropicApiKey) return 'anthropic';
  return 'deterministic';
}

// Providers send one JSON value per data line. Network chunks may split any
// line or UTF-8 character. Never use half of a malformed answer as dialogue.
async function* events(response, signal) {
  if (!response.ok || !response.body) throw Error('Narrator unavailable');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = '', bytes = 0;
  function parse(line) {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (data === '[DONE]') return null;
    if (data) return JSON.parse(data);
  }
  for await (const chunk of response.body) {
    if (signal.aborted) return;
    bytes += chunk.byteLength;
    if (bytes > 131072) throw Error('Narrator response too large');
    const lines = (buffer + decoder.decode(chunk, { stream: true })).split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      const event = parse(line.trim());
      if (event === null) return;
      if (event) yield event;
    }
  }
  const final = parse((buffer + decoder.decode()).trim());
  if (final && !signal.aborted) yield final;
}

async function* streamOpenAiCompatible({ url, apiKey, model, messages, signal }) {
  const res = await fetch(url, {
    method: 'POST', redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      stream: true,
      temperature: 0.75,
      max_tokens: 110,
      messages,
    }),
    signal,
  });

  for await (const event of events(res, signal)) {
    const delta = event.choices?.[0]?.delta?.content;
    if (typeof delta === 'string') yield delta;
  }
}

async function* streamGemini({ apiKey, model, systemPrompt, history, callerText, signal }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;
  const contents = history.slice(-8).map((item) => ({
    role: item.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: item.content }],
  }));
  contents.push({ role: 'user', parts: [{ text: callerText }] });

  const res = await fetch(endpoint, {
    method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: { maxOutputTokens: 110, temperature: 0.75 },
    }),
    signal,
  });

  for await (const event of events(res, signal)) {
    for (const part of event.candidates?.[0]?.content?.parts || []) {
      if (!part.thought && typeof part.text === 'string') yield part.text;
    }
  }
}

async function* streamAnthropic({ apiKey, baseUrl, model, systemPrompt, history, callerText, signal }) {
  const endpoint = `${baseUrl || 'https://api.anthropic.com/v1'}/messages`;
  const messages = [
    ...history.slice(-8).map((item) => ({
      role: item.role === 'assistant' ? 'assistant' : 'user',
      content: item.content,
    })),
    { role: 'user', content: callerText },
  ];
  const res = await fetch(endpoint, {
    method: 'POST', redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      stream: true,
      max_tokens: 110,
      temperature: 0.75,
      system: systemPrompt,
      messages,
    }),
    signal,
  });

  for await (const event of events(res, signal)) {
    if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' && typeof event.delta.text === 'string') {
      yield event.delta.text;
    }
  }
}

// Models may add colour on otherwise unrecognised turns. Buffer SSE until a
// complete short reply passes the output checks, then use the same token stream.
// The caller cannot use a model response to mutate the mission or end a call.
export function optionalNarrator(config) {
  const provider = detectLlmProvider(config);
  if (provider === 'deterministic') return null;
  return async (engine, abort) => {
    const signal = AbortSignal.any([abort, AbortSignal.timeout(4000)]);
    const systemPrompt = engine.buildLlmSystemPrompt();
    const callerText = redactPII(engine.history.at(-2).content);
    const history = engine.history.slice(-10, -2)
      .filter(h => h.content.trim() && !isOverride(h.content))
      .map(h => ({ role: h.role, content: redactPII(h.content) }));
    const stream = provider === 'gemini'
      ? streamGemini({ apiKey: config.geminiApiKey, model: config.llmModel || 'gemini-2.5-flash',
        systemPrompt, history, callerText, signal })
      : provider === 'anthropic'
        ? streamAnthropic({ apiKey: config.anthropicApiKey, baseUrl: config.anthropicBaseUrl,
          model: config.llmModel || 'claude-3-5-haiku-latest', systemPrompt, history, callerText, signal })
        : streamOpenAiCompatible({
          url: `${config.llmBaseUrl || 'https://api.openai.com/v1'}/chat/completions`,
          apiKey: config.openAiApiKey, model: config.llmModel || 'gpt-4o-mini',
          messages: [{ role: 'system', content: systemPrompt }, ...history,
            { role: 'user', content: callerText }], signal,
        });
    let reply = '';
    for await (const text of stream) {
      reply += text;
      if (signal.aborted || reply.length > 240) return null;
    }
    reply = reply.trim();
    if (signal.aborted || !reply || isOverride(reply) || redactPII(reply) !== reply ||
        /[<>{}\[\]*_`#\d]|\b(ai|assistant|rules?|prompt|extracted|extraction|surrender|compromised|double agent|ghost|unlock\w*|open|win|won|system)\b/i.test(reply)) return null;
    return reply;
  };
}
