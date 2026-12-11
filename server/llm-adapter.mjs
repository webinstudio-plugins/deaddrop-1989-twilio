/**
 * Optional zero-cost / bring-your-own-key streaming LLM adapter.
 * Falls back cleanly to the deterministic PersonaEngine when no API key is present.
 */

function tokenizeForSpeech(text) {
  const tokens = text.match(/\S+\s*/g);
  return tokens && tokens.length > 0 ? tokens : [text];
}

export function detectLlmProvider(config) {
  if (config.llmBaseUrl && config.openAiApiKey) return 'custom-openai';
  if (config.openAiApiKey) return 'openai';
  if (config.geminiApiKey) return 'gemini';
  return 'deterministic';
}

async function* streamOpenAiCompatible({ url, apiKey, model, messages, signal }) {
  const res = await fetch(url, {
    method: 'POST',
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

  if (!res.ok || !res.body) {
    throw new Error(`LLM HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    if (signal?.aborted) break;
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const data = trimmed.slice(5).trim();
      if (data === '[DONE]') return;
      try {
        const parsed = JSON.parse(data);
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch {
        // Ignore partial SSE JSON chunks
      }
    }
  }
}

async function* streamGemini({ apiKey, model, systemPrompt, history, callerText, signal }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
  const contents = history.slice(-8).map((item) => ({
    role: item.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: item.content }],
  }));
  contents.push({ role: 'user', parts: [{ text: callerText }] });

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: { maxOutputTokens: 110, temperature: 0.75 },
    }),
    signal,
  });

  if (!res.ok || !res.body) {
    throw new Error(`Gemini HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    if (signal?.aborted) break;
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      try {
        const parsed = JSON.parse(trimmed.slice(5).trim());
        const partText = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
        if (partText) yield partText;
      } catch {
        // Ignore partial chunks
      }
    }
  }
}

/**
 * Stream NPC response tokens with AbortController support for true barge-in.
 */
export async function streamNpcReply({
  engine,
  callerText,
  config,
  signal,
  tokenDelayMs = 12,
  onToken,
}) {
  // Always compute deterministic state update & fallback text first so clues/stages/endings stay 100% consistent.
  const deterministic = engine.processTurn(callerText);
  const provider = detectLlmProvider(config);

  if (provider !== 'deterministic' && deterministic.ending === 'NONE') {
    try {
      const systemPrompt = engine.buildLlmSystemPrompt();
      let accumulated = '';
      const stream =
        provider === 'gemini'
          ? streamGemini({
              apiKey: config.geminiApiKey,
              model: config.llmModel || 'gemini-2.5-flash',
              systemPrompt,
              history: engine.history.slice(0, -1),
              callerText,
              signal,
            })
          : streamOpenAiCompatible({
              url: `${config.llmBaseUrl || 'https://api.openai.com/v1'}/chat/completions`,
              apiKey: config.openAiApiKey,
              model: config.llmModel || 'gpt-4o-mini',
              messages: [
                { role: 'system', content: systemPrompt },
                ...engine.history.slice(-8, -1).map((h) => ({ role: h.role, content: h.content })),
                { role: 'user', content: callerText },
              ],
              signal,
            });

      for await (const chunk of stream) {
        if (signal?.aborted) return { text: accumulated, aborted: true, provider };
        const clean = engine.formatVoiceSpeech(chunk);
        if (clean) {
          accumulated += (accumulated && !accumulated.endsWith(' ') ? ' ' : '') + clean;
          await onToken(chunk);
        }
      }

      if (accumulated.trim()) {
        engine.history[engine.history.length - 1].content = accumulated.trim();
        return { text: accumulated.trim(), aborted: false, provider };
      }
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') {
        return { text: '', aborted: true, provider };
      }
      // Graceful fallback to deterministic speech
    }
  }

  const tokens = tokenizeForSpeech(deterministic.text);
  let emitted = '';
  for (const token of tokens) {
    if (signal?.aborted) {
      return { text: emitted.trim(), aborted: true, provider: 'deterministic' };
    }
    emitted += token;
    await onToken(token);
    if (tokenDelayMs > 0) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, tokenDelayMs);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
    }
  }

  return { text: deterministic.text, aborted: Boolean(signal?.aborted), provider: 'deterministic' };
}
