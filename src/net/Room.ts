/**
 * Hoopmates' online room. It runs in the HOST's browser; `Net.ts` does the
 * networking. Same shape as Kartmates' GameRoom.
 *
 * Every player shoots in their own cage on their own screen, so the room only
 * keeps who is here and which phase it is in, and relays:
 *   a player's shot (where the ball left the hand and how fast) -> everyone else,
 *     so their copy of that player's cage plays the same ball,
 *   a player's score -> everyone else, for the live board and the podium,
 *   the host's 'go' (start a round, with a start time) -> everyone.
 *
 * Phases: 'lobby' (gathering; mates can join) and 'round' (nobody new joins).
 */

export const MAX_PLAYERS = 4;
/** no I or O, so a code read aloud cannot be misheard */
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  return code;
}

/**
 * Everyone gets a name from here when they join (nobody types one), like
 * Candymates' sweet names: fictional ballers' surnames — the kind you'd read on
 * the back of any pro jersey, picked to avoid real stars (no real players, so
 * nobody's name or endorsement is implied). Max 14 characters (cleanName).
 */
export const HOOP_NAMES = [
  'HOLLOWAY', 'BRANTLEY', 'CALDWELL', 'WHITAKER', 'MCCRAY', 'DAWKINS', 'FAIRLEY', 'GREER',
  'HARGROVE', 'KENDRICK', 'LATTIMORE', 'MERRIWEATHER', 'OKONKWO', 'QUARLES', 'DORSEY', 'TOWNSEND',
  'ELLISON', 'NWOSU', 'BARKSDALE', 'CROCKETT', 'PRUITT', 'SIMMS', 'VANCE', 'GADSDEN',
];

export function cleanName(name: unknown): string {
  return String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'Player';
}

/** `ready`: pressed Start (in the lobby) or Play again (on the results) */
export interface RoomPlayer { id: string; name: string; ready?: boolean; score?: number }
export interface LobbyPayload {
  roomCode: string;
  hostId: string;
  phase: 'lobby' | 'round';
  players: RoomPlayer[];
}
export type Msg = { type: string; [k: string]: unknown };

interface Hooks {
  broadcast(ev: string, data: unknown): void;
  send(id: string, ev: string, data: unknown): void;
}

export class GameRoom {
  readonly code: string;
  hostId = '';
  phase: 'lobby' | 'round' = 'lobby';
  private players = new Map<string, RoomPlayer>();
  private order: string[] = [];
  private hooks: Hooks;

  constructor(code: string, hooks: Hooks) {
    this.code = code;
    this.hooks = hooks;
  }

  join(id: string, name: unknown): { ok: true; payload: LobbyPayload & { playerId: string } } | { ok: false; error: string } {
    if (this.players.has(id)) return { ok: false, error: 'Already in this room.' };
    if (this.players.size >= MAX_PLAYERS) return { ok: false, error: 'This room is full (four players).' };
    if (this.phase === 'round') return { ok: false, error: 'A round is under way in this room. Try again when it ends.' };
    // `name` is only a preference: the name you had before the room changed
    // hands keeps you as you. Otherwise a free one from the list, at random.
    const used = new Set([...this.players.values()].map((p) => p.name));
    const free = HOOP_NAMES.filter((x) => !used.has(x));
    // Any name asked for (your Workmates name, say), in the game's capitals —
    // with a number if someone here has it already. Else one from the list.
    const want = String(name ?? '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 14);
    let n = '';
    if (want) { n = want; for (let i = 2; used.has(n); i++) n = `${want.slice(0, 12)} ${i}`; }
    else n = free[Math.floor(Math.random() * free.length)];
    if (!n) { let i = 1; while (used.has(`PLAYER ${i}`)) i++; n = `PLAYER ${i}`; }
    this.players.set(id, { id, name: n, ready: false, score: 0 });
    this.order.push(id);
    if (!this.hostId) this.hostId = id;
    return { ok: true, payload: { playerId: id, ...this.lobbyPayload() } };
  }

  leave(id: string) {
    if (!this.players.delete(id)) return;
    this.order = this.order.filter((p) => p !== id);
    if (!this.players.size) return;
    this.broadcastLobby();
  }

  /** Every message in or out of a round goes through here. */
  input(id: string, msg: Msg) {
    const me = this.players.get(id);
    if (!me || !msg || typeof msg !== 'object') return;
    const others = (fn: (pid: string) => void) => this.order.forEach((pid) => { if (pid !== id) fn(pid); });
    switch (msg.type) {
      case 'shot': // my ball left my hand: everyone else plays it in my cage
        others((pid) => this.hooks.send(pid, 'shot', { ...msg, from: id }));
        return;
      case 'score': // my score changed
        me.score = Math.max(0, Math.floor(Number(msg.score) || 0));
        others((pid) => this.hooks.send(pid, 'score', { from: id, score: me.score }));
        return;
      case 'ready': // "I'm in for the next round" (or not, again)
        me.ready = !!msg.on;
        this.broadcastLobby();
        return;
      case 'go':
      case 'lobby':
        if (id !== this.hostId) return;
        this.phase = msg.type === 'go' ? 'round' : 'lobby';
        this.players.forEach((p) => { p.ready = false; if (msg.type === 'go') p.score = 0; });
        others((pid) => this.hooks.send(pid, msg.type, msg));
        this.broadcastLobby();
        return;
    }
  }

  lobbyPayload(): LobbyPayload {
    return {
      roomCode: this.code,
      hostId: this.hostId,
      phase: this.phase,
      players: this.order.map((id) => ({ ...this.players.get(id)! })),
    };
  }

  broadcastLobby() { this.hooks.broadcast('lobbyUpdate', this.lobbyPayload()); }
}
