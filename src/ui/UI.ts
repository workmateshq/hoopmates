/**
 * Menus and HUD: title (name, solo, create, join), the room lobby, the live
 * score chips and toasts during a round, and the results.
 */
import './ui.css';
import { ACCENTS } from '../game/consts';
import type { Game, Standing } from '../game/Game';
import { online, avatarUrl } from '../net/Online';
import { Sfx } from '../audio/Sfx';

type Screen = 'title' | 'lobby' | 'results' | 'none';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

/** the Hoopmates logo (public/logo.svg) */
function mark(parent: HTMLElement, small = false) {
  const m = el('img', 'hm-logo' + (small ? ' sm' : ''), parent) as HTMLImageElement;
  m.src = `${import.meta.env.BASE_URL}logo.svg`;
  m.alt = 'Hoopmates';
  m.draggable = false;
  return m;
}

const css = (n: number) => '#' + n.toString(16).padStart(6, '0');

export class UI {
  private root = document.getElementById('ui')!;
  private screens: Record<Exclude<Screen, 'none'>, HTMLDivElement>;
  private screen: Screen = 'title';
  private nameInput!: HTMLInputElement;
  private codeInput!: HTMLInputElement;
  private status!: HTMLDivElement;
  private titleBtns: HTMLElement[] = [];
  private linkBtn!: HTMLDivElement;
  private lobbyCode!: HTMLDivElement;
  private copyBtn!: HTMLDivElement;
  private slots!: HTMLDivElement;
  private lobbyNote!: HTMLDivElement;
  private startBtn!: HTMLDivElement;
  private resList!: HTMLDivElement;
  private resBest!: HTMLDivElement;
  private resNote!: HTMLDivElement;
  private againBtn!: HTMLDivElement;
  private exitBtn!: HTMLDivElement;
  private hud!: HTMLDivElement;
  private chips!: HTMLDivElement;
  private toastEl!: HTMLDivElement;
  private chipKey = '';
  private standings: Standing[] = [];
  private linkRoom = '';

  constructor(private game: Game) {
    this.screens = { title: this.buildTitle(), lobby: this.buildLobby(), results: this.buildResults() };
    this.buildHud();
    online.onChange = () => this.syncOnline();
    online.onRound = (lineup) => {
      this.game.setupOnline(lineup);
      this.game.startCountdown();
      this.show('none');
    };
    game.onEnd = (s) => { this.standings = s; this.fillResults(); this.show('results'); };
    game.onToast = (t, big) => this.toast(t, big);

    // a /hoopmates/<room> link (404.html turns it into ?room=)
    const q = new URLSearchParams(location.search).get('room');
    if (q) {
      this.linkRoom = q;
      this.linkBtn.textContent = `Join room ${q.toUpperCase()}`;
      this.linkBtn.style.display = '';
      if (online.name) void online.enter(q, online.name);
    }
    this.show('title');
  }

  private show(s: Screen) {
    this.screen = s;
    for (const [k, e] of Object.entries(this.screens)) e.classList.toggle('on', k === s);
    this.hud.classList.toggle('on', s === 'none');
  }

  // ---------------------------------------------------------------- title

  private buildTitle() {
    const s = el('div', 'hm-screen', this.root);
    const p = el('div', 'hm-panel', s);
    mark(p);
    el('div', 'hm-tag', p, 'Arcade hoops with your mates');
    this.nameInput = el('input', 'hm-input', p) as HTMLInputElement;
    this.nameInput.placeholder = 'Your name';
    this.nameInput.maxLength = 14;
    this.nameInput.value = online.name;
    this.nameInput.addEventListener('input', () => this.nameInput.classList.remove('bad'));
    this.linkBtn = el('div', 'hm-btn primary', p, 'Join room');
    this.linkBtn.style.display = 'none';
    this.linkBtn.onclick = () => { const n = this.needName(); if (n) void online.enter(this.linkRoom, n); };
    const row = el('div', 'hm-row', p);
    const solo = el('div', 'hm-btn primary', row, 'Play solo');
    solo.onclick = () => {
      const n = this.nameInput.value.trim();
      if (n) online.name = n;
      Sfx.ui();
      this.game.setupSolo(n || 'You');
      this.game.startCountdown();
      this.show('none');
    };
    const create = el('div', 'hm-btn', row, 'Create room');
    create.onclick = () => { const n = this.needName(); if (n) void online.create(n); };
    const join = el('div', 'hm-join', p);
    this.codeInput = el('input', 'hm-input', join) as HTMLInputElement;
    this.codeInput.placeholder = 'CODE';
    this.codeInput.maxLength = 4;
    this.codeInput.addEventListener('input', () => { this.codeInput.value = this.codeInput.value.toUpperCase().replace(/[^A-Z]/g, ''); });
    const jb = el('div', 'hm-btn', join, 'Join room');
    jb.onclick = () => {
      const n = this.needName();
      if (!n) return;
      if (this.codeInput.value.length !== 4) { this.codeInput.classList.add('bad'); setTimeout(() => this.codeInput.classList.remove('bad'), 400); return; }
      void online.join(this.codeInput.value, n);
    };
    this.status = el('div', 'hm-status', p);
    el('div', 'hm-hint', p, 'Drag up & release, or click a ball and flick up');
    this.titleBtns = [solo, create, jb, this.linkBtn];
    return s;
  }

  private needName(): string {
    const n = this.nameInput.value.trim();
    if (!n) { this.nameInput.classList.add('bad'); this.nameInput.focus(); return ''; }
    online.name = n;
    Sfx.ui();
    return n;
  }

  // ---------------------------------------------------------------- lobby

  private buildLobby() {
    const s = el('div', 'hm-screen', this.root);
    const p = el('div', 'hm-panel', s);
    mark(p, true);
    const head = el('div', 'hm-head', p);
    el('span', 'lbl', head, 'Room code');
    this.lobbyCode = el('div', 'code', head, '----');
    this.copyBtn = el('div', 'hm-btn', head, 'Copy invite link');
    this.copyBtn.onclick = () => {
      void navigator.clipboard?.writeText(online.inviteUrl()).then(() => {
        this.copyBtn.textContent = 'Link copied';
        setTimeout(() => { this.copyBtn.textContent = 'Copy invite link'; }, 1600);
      });
    };
    this.slots = el('div', 'hm-slots', p);
    this.lobbyNote = el('div', 'hm-note', p);
    const row = el('div', 'hm-row', p);
    this.startBtn = el('div', 'hm-btn primary', row, 'Start game');
    this.startBtn.onclick = () => { Sfx.ui(); online.toggleReady(); };
    const leave = el('div', 'hm-btn', row, 'Leave room');
    leave.onclick = () => this.leaveRoom();
    return s;
  }

  private leaveRoom() {
    online.leave();
    this.game.setupSolo(online.name);
    this.game.toMenu();
    this.show('title');
  }

  private syncOnline() {
    this.status.textContent = online.error || online.status;
    this.status.classList.toggle('err', !!online.error);
    for (const b of this.titleBtns) b.classList.toggle('off', online.busy);
    const l = online.lobby;
    if (!l) {
      // the room closed under us
      if (this.screen === 'lobby' || (this.screen === 'results' && this.game.seats.some((s) => s.kind === 'remote'))) {
        this.game.setupSolo(online.name);
        this.game.toMenu();
        this.show('title');
      }
      return;
    }
    if (this.screen === 'title') this.show('lobby');
    this.lobbyCode.textContent = l.roomCode;
    const [nr, na] = online.readyCount;
    this.startBtn.textContent = online.ready ? `Waiting ${nr}/${na}` : 'Start game';
    this.startBtn.classList.toggle('waiting', online.ready);
    this.lobbyNote.textContent = na === 1
      ? 'Share the code or link to play your mates, or start now on your own.'
      : `${na} players. The game starts when everyone presses Start (${nr}/${na} ready).`;
    this.slots.textContent = '';
    for (let i = 0; i < online.maxPlayers; i++) {
      const pl = l.players[i];
      const slot = el('div', 'hm-slot' + (pl ? ' filled' : '') + (pl && pl.id === online.myId ? ' you' : ''), this.slots);
      slot.style.setProperty('--c', css(ACCENTS[i % ACCENTS.length]));
      if (pl) {
        const img = el('img', 'hm-av', slot) as HTMLImageElement;
        img.src = avatarUrl(pl.name); img.alt = '';
        el('div', 'n', slot, pl.name);
        const tags = [pl.id === online.myId ? 'You' : '', pl.id === l.hostId ? 'Host' : '', pl.ready ? 'Ready' : ''].filter(Boolean).join(' · ');
        el('div', 't' + (pl.ready ? ' ready' : ''), slot, tags || ' ');
      } else {
        el('div', 'hm-av empty', slot);
        el('div', 'n', slot, 'Open');
        el('div', 't', slot, 'Cage free');
      }
    }
    if (this.screen === 'results') this.fillResults();
  }

  // ---------------------------------------------------------------- results

  private buildResults() {
    const s = el('div', 'hm-screen', this.root);
    const p = el('div', 'hm-panel', s);
    el('div', 'hm-title', p, 'Final scores');
    this.resList = el('div', 'hm-list', p);
    this.resBest = el('div', 'hm-best', p);
    this.resNote = el('div', 'hm-note', p);
    const row = el('div', 'hm-row', p);
    this.againBtn = el('div', 'hm-btn primary', row, 'Play again');
    this.againBtn.onclick = () => {
      Sfx.ui();
      if (online.inRoom) { online.toggleReady(); return; }
      this.game.startCountdown();
      this.show('none');
    };
    this.exitBtn = el('div', 'hm-btn', row, 'Menu');
    this.exitBtn.onclick = () => {
      if (online.inRoom) { this.leaveRoom(); return; }
      this.game.toMenu();
      this.show('title');
    };
    return s;
  }

  private fillResults() {
    this.resList.textContent = '';
    this.standings.forEach((r, i) => {
      const row = el('div', 'hm-res' + (r.me ? ' me' : ''), this.resList);
      el('div', 'rk', row, String(i + 1));
      const img = el('img', 'hm-av', row) as HTMLImageElement;
      img.src = avatarUrl(r.name); img.alt = '';
      const n = el('div', 'n', row, r.name);
      if (r.me) el('small', '', n, 'YOU');
      else if (r.bot) el('small', '', n, 'CPU');
      el('div', 's', row, String(r.score));
    });
    this.resBest.textContent = `Your best: ${this.game.best}`;
    const inRoom = online.inRoom;
    this.exitBtn.textContent = inRoom ? 'Leave room' : 'Menu';
    if (inRoom) {
      const [nr, na] = online.readyCount;
      this.againBtn.textContent = online.ready ? `Waiting ${nr}/${na}` : 'Play again';
      this.againBtn.classList.toggle('waiting', online.ready);
      this.resNote.textContent = `${nr} of ${na} ready. The next game starts when everyone presses Play again.`;
    } else {
      this.againBtn.textContent = 'Play again';
      this.againBtn.classList.remove('waiting');
      this.resNote.textContent = '';
    }
  }

  // ---------------------------------------------------------------- HUD

  private buildHud() {
    this.hud = el('div', 'hm-hud', this.root);
    this.chips = el('div', 'hm-board', this.hud);
    this.toastEl = el('div', 'hm-toast', this.hud);
    const quit = el('div', 'hm-btn hm-quit', this.hud, online.inRoom ? 'Leave' : 'Quit');
    quit.onclick = () => {
      if (online.inRoom) { this.leaveRoom(); return; }
      this.game.toMenu();
      this.show('title');
    };
  }

  toast(text: string, big = false) {
    const t = this.toastEl;
    t.textContent = text;
    t.classList.toggle('big', big);
    t.classList.remove('show');
    void t.offsetWidth;
    t.classList.add('show');
  }

  /** the live score chips, rebuilt only when a score or the order changes */
  update() {
    if (this.screen !== 'none') return;
    const seats = this.game.seats.filter((s) => s.kind !== 'empty');
    const key = seats.map((s) => s.id + ':' + s.score).join('|');
    if (key === this.chipKey) return;
    this.chipKey = key;
    this.chips.textContent = '';
    for (const s of seats) {
      const c = el('div', 'hm-chip' + (s.kind === 'me' ? ' me' : ''), this.chips);
      c.style.setProperty('--c', css(s.cage.accent));
      const img = el('img', '', c) as HTMLImageElement;
      img.src = avatarUrl(s.name); img.alt = '';
      el('span', '', c, s.name);
      el('span', 's', c, String(s.score));
    }
  }
}
