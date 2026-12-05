/**
 * Round music: the tracks in src/music, one per round, in order, then back to
 * the first. A track starts with the countdown, drops back under the results
 * and stops on the menu. Plain <audio> elements, bundled by Vite.
 */
import hype from '../music/hitslab-trap-trap-hype-beat.mp3';
import trap from '../music/playstarz_music-trap-basketball-beat-music.mp3';
import vlog from '../music/tatamusic-vlog-hip-hop-basketball-music.mp3';

const TRACKS = [hype, trap, vlog];
const LEVEL_ROUND = 0.55;
const LEVEL_RESULTS = 0.3;

let round = -1;
let el: HTMLAudioElement | null = null;
let fadeTimer = 0;
let muted = false;

function fadeTo(target: number, secs: number, then?: () => void) {
  clearInterval(fadeTimer);
  const a = el;
  if (!a) return;
  const from = a.volume, t0 = performance.now();
  fadeTimer = window.setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / (secs * 1000));
    a.volume = from + (target - from) * k;
    if (k >= 1) { clearInterval(fadeTimer); then?.(); }
  }, 30);
}

export const Music = {
  /** the music toggle */
  setMuted(m: boolean) { muted = m; if (el) el.muted = m; },
  /** a round is starting: the next track, from the top */
  nextRound() {
    clearInterval(fadeTimer);
    el?.pause();
    round = (round + 1) % TRACKS.length;
    el = new Audio(TRACKS[round]);
    el.loop = true;          // a track shorter than a round just carries on
    el.volume = LEVEL_ROUND;
    el.muted = muted;
    void el.play().catch(() => { /* no gesture yet: stays silent */ });
  },
  /** the round is over: sit under the results */
  results() { fadeTo(LEVEL_RESULTS, 1.2); },
  /** back to the menu: fade out and stop */
  stop() {
    const a = el;
    if (!a) return;
    fadeTo(0, 0.6, () => { a.pause(); if (el === a) el = null; });
  },
};
