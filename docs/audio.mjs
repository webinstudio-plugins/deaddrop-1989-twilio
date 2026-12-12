// No audio context, speaker or recognition session starts at boot.
export const tones = digit => {
  const index = '123456789*0#'.indexOf(digit);
  return index < 0 ? [] : [[697, 770, 852, 941][Math.floor(index / 3)], [1209, 1336, 1477][index % 3]];
};

export class PayphoneAudio {
  constructor(notify) {
    this.notify = notify;
    this.tonesOn = this.voiceOn = false;
    this.hasVoice = !!(window.speechSynthesis && window.SpeechSynthesisUtterance);
    this.Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.Context = window.AudioContext || window.webkitAudioContext;
    this.playing = null;
  }

  async enableTones(enabled) {
    this.tonesOn = enabled;
    if (!enabled) return;
    try {
      this.context ??= new this.Context();
      await this.context.resume();
    } catch {
      this.tonesOn = false;
      this.notify('Touch tones unavailable. The keypad still works.');
    }
  }

  tone(digit) {
    if (!this.tonesOn || !this.context) return;
    const ac = this.context;
    const gain = ac.createGain();
    const t = ac.currentTime;
    gain.connect(ac.destination);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(.045, t + .008);
    gain.gain.setValueAtTime(.045, t + .11);
    gain.gain.linearRampToValueAtTime(0, t + .14);
    for (const frequency of tones(digit)) {
      const oscillator = ac.createOscillator();
      oscillator.frequency.value = frequency;
      oscillator.connect(gain);
      oscillator.start(t);
      oscillator.stop(t + .145);
    }
  }

  cancel() {
    this.playing = null;
    if (this.hasVoice) window.speechSynthesis.cancel();
  }

  speak(text, id) {
    if (!this.voiceOn || !this.hasVoice || !text) return;
    this.cancel();
    const unavailable = () => {
      this.playing = null;
      this.voiceOn = false;
      this.notify('Browser voice unavailable. Follow Maren in the transcript.');
    };
    try {
      const utterance = new SpeechSynthesisUtterance(text);
      const track = this.playing = { id, text, prefix: null, start: performance.now() };
      utterance.lang = 'en-US';
      utterance.rate = .96;
      utterance.onboundary = e => {
        if (e.name === 'word') track.prefix = text.slice(0, e.charIndex);
      };
      utterance.onend = () => { if (this.playing === track) this.playing = null; };
      utterance.onerror = () => { if (this.playing === track) unavailable(); };
      window.speechSynthesis.speak(utterance);
    } catch { unavailable(); }
  }

  listen(onText, onStatus) {
    if (this.recognition) return this.stop();
    if (!this.Recognition) return this.notify('No speech recognition here. Use the message box.');
    this.cancel();
    try {
      const recognition = this.recognition = new this.Recognition();
      recognition.lang = 'en-US';
      recognition.interimResults = false;
      recognition.continuous = false;
      recognition.onresult = e => {
        if (recognition !== this.recognition) return;
        this.recognition = null;
        onStatus(false);
        const text = e.results?.[0]?.[0]?.transcript;
        if (text) onText(text);
      };
      recognition.onerror = e => {
        if (recognition !== this.recognition) return;
        this.recognition = null;
        onStatus(false);
        if (e.error !== 'aborted') this.notify('Mic unavailable. Type your message instead.');
      };
      recognition.onend = () => {
        if (recognition === this.recognition) {
          this.recognition = null;
          onStatus(false);
        }
      };
      onStatus(true);
      recognition.start();
    } catch {
      this.recognition = null;
      onStatus(false);
      this.notify('Mic unavailable. Type your message instead.');
    }
  }

  stop() {
    const current = this.recognition;
    this.recognition = null;
    current?.abort();
  }
}

// A visual activity indicator driven by text tokens, cuts and keypad presses.
// This does not record or claim to display the caller's raw audio.
export function waveform(canvas, activity) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let last = -100;
  function draw(now) {
    if (document.hidden || !canvas.offsetWidth) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const { speaking, cut, ended, tone } = activity(now);
    const time = reduced.matches ? 0 : now * (speaking ? .005 : .0009);
    const color = cut ? '#ff6861' : tone ? '#52c8ff' : ended ? '#5b6e78' : '#ffb039';
    ctx.fillStyle = color;
    ctx.globalAlpha = .55;
    ctx.fillRect(0, Math.floor(h / 2), w, 1);
    ctx.globalAlpha = 1;
    const n = Math.floor(w / 3.6);
    for (let i = 0; i < n; i++) {
      const x = i / n;
      const envelope = Math.pow(Math.sin(x * Math.PI), .54) * (.26 + .7 * Math.cos(12 * x - time * .6) ** 4);
      const fuzz = Math.abs(.43 * Math.sin(i * 7.7 + time) + .37 * Math.cos(17.4 * i - time * 2.2) + .37 * Math.sin(i * 1.8 + time * 1.5));
      const level = ended ? 1 : tone ? .7 * h : (speaking || cut ? 1.28 : .88) * h * envelope * (.2 + fuzz);
      const size = Math.max(2, Math.min(h - 2, Math.round(level)));
      ctx.fillRect(Math.round(x * w), Math.floor((h - size) / 2), 2, size);
    }
  }
  const tick = now => {
    if (now - last > (reduced.matches ? 350 : 45)) {
      draw(now);
      last = now;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
