// Runs unchanged in Node and in a real Chromium page via Playwright. No clock
// substitution or warm-up. Only deterministic inputs vary between the trials.
export async function measureInterrupts() {
  const { RelaySession } = await import(typeof window === 'undefined' ? '../shared/relay.mjs' : './relay.mjs');
  const prompts = ['What can you see?', 'Stay calm, Sparrow sent me. Check the microfiche.',
    'Tell me the cipher.', 'What do you know about your sister?'];
  function stats(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const at = p => Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(6));
    return { p50: at(0.5), p95: at(0.95), max: at(1) };
  }

  const aborts = [], repairs = [];
  for (let i = 0; i < 200; i++) {
    const cutAt = 1 + (i * 7 % 9);
    const frames = [];
    let reached;
    const checkpoint = new Promise(resolve => { reached = resolve; });
    const session = new RelaySession({ tokenDelayMs: 1, send(frame) {
      frames.push(frame);
      if (frames.length === cutAt) reached();
    } });
    session.receive({ type: 'setup', sessionId: `trial-${i}` });
    const generation = session.receive({
      type: 'prompt', voicePrompt: prompts[i % prompts.length], last: true, lang: 'en-US',
    });
    // Resume after the token has been committed and a real timer is pending.
    await checkpoint;
    const { controller, planned } = session.active;
    const delivered = frames.map(f => f.token).join('');
    const prefix = i % 17 === 0 ? '' : delivered.slice(0, delivered.length - (i % 3));
    const interrupt = { type: 'interrupt', utteranceUntilInterrupt: prefix, durationUntilInterruptMs: 65 * cutAt };
    const start = performance.now();
    const cut = session.receive(interrupt);
    repairs.push(performance.now() - start);
    await generation;
    function check(good, reason) {
      if (!good) throw Error(`Trial ${i + 1} failed at token ${cutAt}: ${reason}`);
    }
    check(controller.signal.aborted && controller.signal.reason === 'barge-in' && cut.aborted, 'abort signal');
    check(cut.utteranceUntilInterrupt === prefix && cut.durationUntilInterruptMs === interrupt.durationUntilInterruptMs, 'wire fields');
    check(session.engine.history.at(-1).content === prefix, 'exact committed prefix');
    check(prefix + cut.discardedContinuation === planned, 'original continuation');
    check(frames.length === cutAt && frames.every(f => !f.last), 'stale token or false completion');
    check(Number.isFinite(cut.bargeInAbortMs) && cut.bargeInAbortMs >= 0, 'invalid local timing');
    aborts.push(cut.bargeInAbortMs);
  }
  return { exact: aborts.length, trials: 200, localAbortMs: stats(aborts), localRepairMs: stats(repairs) };
}
