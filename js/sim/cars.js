// The six cars: identity and stats. Pure data, used by the sim, the garage UI and the car models. Owner: lead.
// Source: docs/research/cars.md section 4 (baseline 48 m/s, 17 m/s2, boost x1.30).
//   top m/s, accel m/s2, grip multiplier, mass kg, tank L, burn L/s at cruise, boostMul (top-speed multiplier),
//   boostAccel m/s2 extra, boostBurn L/s at the start of a boost (it ramps up while held), mud = speed fraction in mud.
//   bars: garage bars 1..5.
export const CARS = {
  kingsnake:  { id: 'kingsnake',  name: 'Kingsnake',   tag: 'Outrun it or eat its dust.', role: 'All-rounder',
    top: 49.2, accel: 17.0, grip: 1.000, mass: 1500, tank: 60,  burn: 0.42, boostMul: 1.30, boostAccel: 16, boostBurn: 1.40, mud: 0.62,
    bars: { speed: 4, accel: 3, grip: 3, weight: 3, tank: 3, thrift: 3, boost: 4, mud: 2 }, paint: '#8f1d14' },
  thornback:  { id: 'thornback',  name: 'Thornback',   tag: 'Nobody touches me.', role: 'Grip and mud',
    top: 48.4, accel: 19.0, grip: 1.020, mass: 900,  tank: 45,  burn: 0.33, boostMul: 1.27, boostAccel: 14, boostBurn: 1.10, mud: 0.76,
    bars: { speed: 2, accel: 5, grip: 5, weight: 2, tank: 2, thrift: 4, boost: 3, mud: 4 }, paint: '#3f5a34' },
  motherlode: { id: 'motherlode', name: 'Mother Lode', tag: 'I brought my own station.', role: 'Huge tank, slow start',
    top: 48.2, accel: 13.5, grip: 0.965, mass: 3600, tank: 130, burn: 0.62, boostMul: 1.26, boostAccel: 17, boostBurn: 1.90, mud: 0.72,
    bars: { speed: 3, accel: 1, grip: 2, weight: 5, tank: 5, thrift: 1, boost: 3, mud: 4 }, paint: '#c98a1e' },
  blacklung:  { id: 'blacklung',  name: 'Black Lung',  tag: 'Burn it all.', role: 'Fastest, thirstiest',
    top: 50.4, accel: 18.5, grip: 0.985, mass: 1250, tank: 55,  burn: 0.46, boostMul: 1.36, boostAccel: 20, boostBurn: 1.90, mud: 0.58,
    bars: { speed: 5, accel: 4, grip: 3, weight: 2, tank: 3, thrift: 2, boost: 5, mud: 1 }, paint: '#2b2b2e' },
  wishbone:   { id: 'wishbone',   name: 'Wishbone',    tag: 'Sips fuel, dodges trouble.', role: 'Light and frugal',
    top: 49.0, accel: 19.0, grip: 1.020, mass: 620,  tank: 30,  burn: 0.24, boostMul: 1.24, boostAccel: 12, boostBurn: 0.72, mud: 0.69,
    bars: { speed: 3, accel: 5, grip: 5, weight: 1, tank: 1, thrift: 5, boost: 2, mud: 3 }, paint: '#2f8f86' },
  oxcart:     { id: 'oxcart',     name: 'Oxcart',      tag: 'Mud is a road.', role: 'Goes anywhere',
    top: 48.9, accel: 14.0, grip: 0.955, mass: 2800, tank: 90,  burn: 0.52, boostMul: 1.27, boostAccel: 16, boostBurn: 1.55, mud: 0.84,
    bars: { speed: 3, accel: 2, grip: 2, weight: 4, tank: 4, thrift: 2, boost: 3, mud: 5 }, paint: '#5d7186' },
};
export const CAR_IDS = Object.keys(CARS);
