// From the tilt of the phone to the movement of the stick, -1..1. Angles in radians, measured from the middle
const DEG = Math.PI / 180;
const DEAD = 5 * DEG; // a hand is never perfectly still
export const FULL = 35 * DEG;
const POWER = 1.4; // gentle near the middle, for small corrections
const FALLEN = 55 * DEG, BACK = 40 * DEG; // nobody steers like that: the phone fell or was put down, so the camera stays
const RISE = 3; // per second: a jerk does not throw the camera. Letting go stops it at once

const shape = (a) => Math.sign(a) * Math.min(1, Math.max(0, Math.abs(a) - DEAD) / (FULL - DEAD)) ** POWER;

export function createTilt() {
  let x = 0, y = 0, fallen = false;
  const toward = (from, to, most) => {
    const start = from * to < 0 ? 0 : from; // the other way: from the middle
    return Math.abs(to) <= Math.abs(start) ? to : start + Math.sign(to) * Math.min(Math.abs(to) - Math.abs(start), most);
  };
  return (side, front, dt) => {
    const far = Math.max(Math.abs(side), Math.abs(front));
    fallen = far > (fallen ? BACK : FALLEN);
    x = toward(x, fallen ? 0 : shape(side), RISE * dt);
    y = toward(y, fallen ? 0 : shape(front), RISE * dt);
    return { x, y, fallen };
  };
}
