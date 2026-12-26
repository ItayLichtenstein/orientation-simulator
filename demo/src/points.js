// Only a hit gives points, so that a fast guess is not worth it. 500 for the right house, anywhere on it, and up to 500
// for the time: all of it in 5 seconds, a third of it after 30. A full game of 5,000 is nearly impossible
export const points = ({ hit, time }) => (hit ? Math.round(500 + 500 * Math.min(1, Math.exp((5 - time) / 25))) : 0);
export const totalOf = (results) => results.reduce((sum, r) => sum + points(r), 0);
