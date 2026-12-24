// From the tilt of the phone to the movement of the stick, -1..1. Angles in radians, measured from the middle
const DEG = Math.PI / 180;
// A hand is never perfectly still. To the sides it is steadier than forward and back, so less of the tilt is lost there
const SIDE = { dead: 2.5 * DEG, power: 1.25 }, FRONT = { dead: 5 * DEG, power: 1.4 }; // power: gentle near the middle
export const FULL = 35 * DEG;
const FALLEN = 55 * DEG, BACK = 40 * DEG; // nobody steers like that: the phone fell or was put down, so the camera stays
const RISE = 10; // per second: from nothing to full in a tenth of a second. Letting go stops it at once
const CALM = 2, OPEN = 0.5, SPEED = 4; // Hz, Hz for every degree per second, Hz

const shape = (a, { dead, power }) => Math.sign(a) * Math.min(1, Math.max(0, Math.abs(a) - dead) / (FULL - dead)) ** power;

// The angle without the shaking of the hand (a One Euro filter): strong when the phone is almost still, and almost
// nothing while it turns, so it does not hold the camera back
export function createSteady() {
  let angle = null, last = 0, speed = 0;
  const part = (hz, dt) => 1 - 1 / (1 + 2 * Math.PI * hz * dt);
  const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a)); // the short way round
  return (now, dt) => {
    if (angle === null) { angle = last = now; return angle; }
    speed += part(SPEED, dt) * (turn(now - last) / dt - speed);
    last = now;
    angle += part(CALM + OPEN * Math.abs(speed) / DEG, dt) * turn(now - angle);
    return angle;
  };
}

export function createTilt() {
  let x = 0, y = 0, fallen = false;
  const toward = (from, to, most) => {
    const start = from * to < 0 ? 0 : from; // the other way: from the middle
    return Math.abs(to) <= Math.abs(start) ? to : start + Math.sign(to) * Math.min(Math.abs(to) - Math.abs(start), most);
  };
  return (side, front, dt) => {
    const far = Math.max(Math.abs(side), Math.abs(front));
    fallen = far > (fallen ? BACK : FALLEN);
    x = toward(x, fallen ? 0 : shape(side, SIDE), RISE * dt);
    y = toward(y, fallen ? 0 : shape(front, FRONT), RISE * dt);
    return { x, y, fallen };
  };
}

// The other way: from the movement of the stick back to the tilt, for a drawing of the phone (practice.js)
const angle = (v, { dead, power }) => Math.sign(v) * (Math.abs(v) ** (1 / power) * (FULL - dead) + (v ? dead : 0));
export const lean = (x, y) => ({ side: angle(x, SIDE), front: angle(y, FRONT) });
