// From the tilt of the phone to the movement of the stick, -1..1. Angles in radians, measured from the middle
const DEG = Math.PI / 180;
// A hand is never perfectly still. To the sides it is steadier than forward and back, so less of the tilt is lost there
const SIDE = { dead: 2.5 * DEG, power: 1.25 }, FRONT = { dead: 5 * DEG, power: 1.4 }; // power: gentle near the middle
export const FULL = 35 * DEG;
const FALLEN = 55 * DEG, BACK = 40 * DEG; // nobody steers like that: the phone fell or was put down, so the camera stays
const RISE = 3; // per second: a jerk does not throw the camera. Letting go stops it at once

const shape = (a, { dead, power }) => Math.sign(a) * Math.min(1, Math.max(0, Math.abs(a) - dead) / (FULL - dead)) ** power;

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
