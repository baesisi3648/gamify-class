/** 짧은 게임 효과음. 재생은 각 기기에서 직접 켠 뒤에만 시작한다. */
import type { Moment } from './moments.ts';

type Cue = 'phase' | 'move' | 'correct' | 'wrong' | 'trap' | 'hidden' | 'oasis' | 'spin';
const FILES: Record<Cue, string> = {
  phase: '/audio/coin.mp3', move: '/audio/dice-roll.mp3', correct: '/audio/correct.mp3',
  wrong: '/audio/wrong.mp3', trap: '/audio/jail.mp3', hidden: '/audio/golden-key.mp3',
  oasis: '/audio/coin.mp3', spin: '/audio/dice-roll.mp3'
};
const PRIORITY = { trap: 8, danger: 8, clear: 7, hidden: 6, oasis: 5, bonus: 4, spin: 3, zone: 2 } as const;
const CUE: Record<Moment['kind'], Cue> = { trap: 'trap', danger: 'wrong', clear: 'correct', hidden: 'hidden', oasis: 'oasis', bonus: 'hidden', spin: 'spin', zone: 'oasis' };

export class SoundPlayer {
  enabled = false;
  volume: number;
  private clips = new Map<Cue, HTMLAudioElement>();
  private context: AudioContext | null = null;
  private lastTick = '';

  constructor(private storageKey: string, initialVolume: number) {
    let saved: { enabled?: boolean; volume?: number } = {};
    try { saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}') ?? {}; } catch { /* 사생활 보호 모드 */ }
    this.enabled = saved.enabled === true;
    this.volume = typeof saved.volume === 'number' && Number.isFinite(saved.volume) ? Math.max(0, Math.min(1, saved.volume)) : initialVolume;
  }

  private save() { try { localStorage.setItem(this.storageKey, JSON.stringify({ enabled: this.enabled, volume: this.volume })); } catch { /* 저장 불가 */ } }
  toggle() {
    this.enabled = !this.enabled;
    this.save();
    if (this.enabled) { void this.unlock(); this.play('phase'); }
    return this.enabled;
  }
  setVolume(value: number) { this.volume = Math.max(0, Math.min(1, value)); this.save(); }
  arm() { if (this.enabled) void this.unlock(); }
  private async unlock() {
    try { this.context ??= new AudioContext(); await this.context.resume(); } catch { /* 브라우저 자동재생 제한 */ }
  }
  play(cue: Cue) {
    if (!this.enabled || this.volume <= 0) return;
    let source = this.clips.get(cue);
    if (!source) { source = new Audio(FILES[cue]); source.preload = 'auto'; this.clips.set(cue, source); }
    const sound = source.cloneNode() as HTMLAudioElement;
    sound.volume = this.volume * (cue === 'move' ? .55 : cue === 'trap' ? .7 : .8);
    void sound.play().catch(() => {});
  }
  playMoments(fresh: readonly Moment[]) {
    const event = [...fresh].sort((a, b) => PRIORITY[b.kind] - PRIORITY[a.kind])[0];
    if (event) this.play(CUE[event.kind]);
  }
  tick(key: string, seconds: number) {
    if (!this.enabled || this.volume <= 0 || key === this.lastTick) return;
    this.lastTick = key;
    if (seconds > 5 || seconds < 1 || !this.context || this.context.state !== 'running') return;
    const osc = this.context.createOscillator(), gain = this.context.createGain();
    osc.type = 'sine'; osc.frequency.value = seconds <= 2 ? 1050 : 760;
    gain.gain.setValueAtTime(0, this.context.currentTime);
    gain.gain.linearRampToValueAtTime(this.volume * .13, this.context.currentTime + .01);
    gain.gain.exponentialRampToValueAtTime(.001, this.context.currentTime + .11);
    osc.connect(gain).connect(this.context.destination);
    osc.start(); osc.stop(this.context.currentTime + .12);
  }
}
