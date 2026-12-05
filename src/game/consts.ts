/**
 * One cage, in metres, in the cage's own space: x across (0 = centre), y up
 * (0 = floor), z toward the player (the hoop is at -z). The player stands at
 * z ≈ 0.3 and looks down the cage at the hoop.
 */

/** distance between neighbouring cage centres */
export const CAGE_PITCH = 2.0;
/** half-width of the playing area, inside the side nets */
export const CAGE_HALF = 0.8;
export const CAGE_TOP = 3.55;
export const CAGE_BACK = -3.1;

/** the counter the balls come back to */
export const COUNTER_Y = 0.95;
export const COUNTER_FRONT = 0.18;
export const COUNTER_BACK = -0.95;
/** the trough the balls sit in, and its slots */
export const RACK_Z = -0.56;
export const RACK_SLOTS = [-0.42, -0.14, 0.14, 0.42];

/** the ramp: rises away from the player, so a ball that lands rolls back */
export const RAMP_FRONT = COUNTER_BACK;
export const RAMP_RISE = 0.18; // dy per metre of -z
export const rampY = (z: number) => COUNTER_Y + RAMP_RISE * (RAMP_FRONT - z);

export const BALL_R = 0.105;
export const BALL_COUNT = RACK_SLOTS.length;

export const RIM_Y = 2.28;
export const RIM_Z = -2.56;
/** rim ring radius (to the middle of the tube) and tube radius */
export const RIM_R = 0.205;
export const RIM_TUBE = 0.013;
export const BOARD_Z = -2.83;
export const BOARD_W = 1.0;
export const BOARD_Y0 = 2.13;
export const BOARD_Y1 = 2.8;
export const BACK_WALL_Z = -3.0;

/** where a held ball sits before it is thrown */
export const HOLD = { x: 0, y: 1.13, z: -0.38 };
export const CAMERA = { x: 0, y: 1.46, z: 0.42, lookY: 1.86, lookZ: -2.6 };

export const GRAVITY = 9.81;
export const ROUND_TIME = 60;
/** the last stretch: the hoop slides and a basket is worth 3 */
export const BONUS_TIME = 15;
export const HOOP_SWING = 0.24;
export const COUNTDOWN = 3;

/** per-cage neon accent, by slot: the Workmates blues and a few friends */
export const ACCENTS = [0x3d8bff, 0x2fd0ff, 0x8a6bff, 0xff8a3d, 0x37e0a0, 0xff5aa8, 0xffd23f, 0x6fa8ff];
