// Boots the game and runs the loop: simulate at 120 Hz, interpolate, draw 1-4 views, feed HUD, sound and phones.
import * as THREE from 'three';
import { CARS, CAR_IDS } from './sim/cars.js';
import { createTrack } from './sim/track.js';
import { createTerrainAsync } from './sim/terrain.js';
import zoneDefs from './sim/zones/index.js';
import { stationColliders } from './sim/stations.js';
import { createRace } from './sim/race.js';
import { createLine } from './sim/line.js';
import { createEngine } from './render/engine.js';
import { createParticles, PARTICLE_KINDS } from './render/particles.js';
import { gpuMaker } from './render/gpu.js';
import { createSky } from './render/sky.js';
import { createWorld } from './world/index.js';
import { loadZones } from './world/zones/index.js';
import { carDetail } from './world/lod.js';
import { createCar, preloadCar } from './cars/index.js';
import { createMenus } from './ui/menus.js';
import { createHud } from './ui/hud.js';
import { createInputs } from './input/index.js';
import { createPhoneLink } from './net/host.js';
import { createPadFeed } from './net/feed.js';
import { createAudio } from './audio/index.js';
import { ChaseCam, AttractCam, vFov } from './camera.js';
import { createEffects } from './effects.js';
import { createSkids } from './skids.js';
import { createGarage } from './garage.js';
import { createPacer } from './pace.js';
import { DT, GRID_SIZE, PLAYER_COLORS, PLAYER_SHAPES, AI_COLORS, DEFAULT_SETTINGS } from './config.js';

const params = new URLSearchParams(location.search), $ = (id) => document.getElementById(id);
const AI_NAMES = ['Grist', 'Halfgear', 'Mags', 'Sump', 'Tallow', 'Cinder', 'Bolts', 'Vesper'];
// Views as [x, y, w, h] fractions with y from the top, and the horizontal field of view that suits each shape.
const STACKED = { hFov: 104, r: [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]] };   // two players above each other: settings.split = 'stack'
const LAYOUTS = { 1: { hFov: 92, r: [[0, 0, 1, 1]] }, 2: { hFov: 68, r: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]] }, 3: { hFov: 90, r: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5]], war: [0.5, 0.5, 0.5, 0.5] }, 4: { hFov: 90, r: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] } };

const CAR_DETAIL = { low: 2, medium: 1.3, high: 1, ultra: 0.5 };        // rivals seem this much further away when their detail is chosen
const boot = $('boot'), bar = boot.querySelector('i'), line = boot.querySelector('p');
const progress = (p, text) => { bar.style.setProperty('--p', p); if (text) line.textContent = text; };
const breathe = () => new Promise((f) => setTimeout(f)), mark = (name) => performance.mark(`boot:${name}`);
// split: 'side' | 'stack' (two players). picked: the player chose the picture quality; until then the graphics chip decides.
const settings = { split: 'side', picked: false, ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('bone-dry-settings-2') || '{}') };

async function start() {
  mark('modules');
  const pacer = createPacer(); let booting = true; const look = (t) => { if (booting) { pacer.watch(t); requestAnimationFrame(look); } }; requestAnimationFrame(look);
  progress(0.02, 'Lighting the flares'); loadZones().catch(() => {}); await breathe();        // fetch the scenery's code meanwhile; createWorld reports a file that is broken
  // The picture side goes first: the driver compiles shaders on its own threads while this one digs the terrain.
  const engine = createEngine($('gl'), { quality: params.get('q') || (settings.picked ? settings.quality : 'auto') }), scene = engine.scene; settings.quality = engine.quality;
  const sky = createSky(scene), particles = createParticles(scene, { max: settings.quality === 'low' ? 1500 : 5000 });
  for (let i = 0; i < CAR_IDS.length; i++) { progress(0.04 + i * 0.02, `Bolting ${CARS[CAR_IDS[i]].name} together`); await breathe(); preloadCar(CAR_IDS[i]); }
  // A spare car that never drives: three throws a shader away with the last thing that uses it, and every new race builds new cars.
  const spare = createCar(CAR_IDS[0], { color: PLAYER_COLORS[0], shape: PLAYER_SHAPES[0], number: 1 }).group; spare.visible = false; scene.add(spare); engine.prepare();
  mark('cars');
  const track = createTrack();
  const terrain = await createTerrainAsync(track, zoneDefs, (p) => progress(0.16 + p * 0.24, 'Grading the road'));
  for (const c of stationColliders(track, terrain)) terrain.addCollider(c);
  const racingLine = createLine(track, terrain); mark('terrain');
  progress(0.4, 'Welding the scenery');
  const world = await createWorld({ scene, track, terrain, line: racingLine, quality: settings.quality, particles, onProgress: (p) => progress(0.4 + p * 0.4), onPiece: engine.prepare }); mark('world');
  const skids = createSkids(scene, terrain), effects = createEffects({ particles, skids, terrain });
  const garage = createGarage({ scene, track, terrain }), link = createPhoneLink(), feed = createPadFeed(link), inputs = createInputs({ link }), audio = createAudio(), hud = createHud($('hud'));
  const roster = [], menus = createMenus($('menus'), { link, settings, roster, inputs });
  audio.setVolumes({ music: settings.music, sfx: settings.sfx });

  let state = 'title', race = null, rigs = [], views = [], cams = [], acc = 0, endTimer = 0, paused = false, hero = [];
  const poses = [], attract = new AttractCam(track, terrain), humanInputs = [null, null, null, null], humans = [];

  function clearRigs() { for (const r of rigs) { scene.remove(r.model.group); r.model.dispose(); } rigs = []; poses.length = 0; }
  /** Screen rectangles for this number of players and the chosen split. */
  function arrange() { const lay = views.length === 2 && settings.split === 'stack' ? STACKED : LAYOUTS[Math.max(1, views.length)]; views.forEach((v, i) => { v.rect = lay.r[i]; v.hFov = lay.hFov; }); if (lay.war) views.war = lay.war; }
  function addRig(car) {
    const human = car.human >= 0;
    const model = createCar(car.id, { color: car.color, shape: human ? PLAYER_SHAPES[car.human] : null, number: human ? car.human + 1 : car.i + 1 });
    scene.add(model.group);
    const rear = model.wheels.filter((w) => w.z < 0).map((w) => ({ x: w.x, z: w.z, w: 0.4 }));
    rigs.push({ model, detail: carDetail(model.group), rear, exhausts: model.exhausts, engine: model.smoke });
    poses.push({ x: car.x, y: car.y, z: car.z, yaw: car.yaw, heading: car.yaw, nx: 0, ny: 1, nz: 0, speed01: 0, boost: false, air: false, lookBack: false, s: car.s });
  }
  // Humans start at the back half of the grid; AI cars take the cars nobody chose first.
  function newRace(players, attractMode) {
    clearRigs(); effects.reset(); hud.reset?.();
    const total = attractMode || settings.aiCount < 0 ? GRID_SIZE : Math.min(GRID_SIZE, players.length + settings.aiCount), used = new Set(players.map((p) => p.carId));
    const pool = [...CAR_IDS.filter((c) => !used.has(c)), ...CAR_IDS], entrants = [];
    for (let i = 0; i < total - players.length; i++) entrants.push({ carId: pool[i % pool.length], human: -1, name: AI_NAMES[i], color: AI_COLORS[i] });
    for (const p of players) entrants.push({ carId: p.carId, human: p.slot, name: p.name, color: p.color });
    race = createRace({ track, terrain, entrants, laps: attractMode ? 99 : settings.laps, difficulty: settings.difficulty, seed: Number(params.get('seed')) || (Date.now() & 0xffffff) || 1, attract: attractMode, line: racingLine });
    race.cars.forEach(addRig); acc = 0; endTimer = 0;
    humans.length = 0; for (const p of players) humans.push(race.cars.find((c) => c.human === p.slot));
    cams = humans.map((c) => { const k = new ChaseCam(rigs[c.i].model); k.shake = settings.shake; return k; });
    views = humans.map((c, i) => ({ rect: null, camera: cams[i].camera, focus: new THREE.Vector3(), zone: 'scrapyard', speed01: 0, boost01: 0, car: c, cam: cams[i], hFov: 90, source: players[i].source, before: dressCars })); arrange();
  }

  function setState(next, data) {
    state = next; paused = next === 'pause'; document.body.dataset.state = next;
    garage.show(next === 'lobby');
    if (next === 'title') { newRace([], true); menus.show('title'); link.setPhase('lobby'); audio.pause(false); audio.music('menu'); }
    else if (next === 'lobby') { views = []; cams = []; humans.length = 0; for (const r of rigs) r.model.group.visible = false; menus.show('lobby'); link.setPhase('lobby'); audio.pause(false); audio.music('menu'); }
    else if (next === 'race') { menus.hide(); if (data) { newRace(data.roster, false); feed.start(race); inputs.clear(); audio.music('race'); } else { arrange(); for (const c of cams) c.shake = settings.shake; save(); feed.paused(race, false); } audio.pause(false); }
    else if (next === 'pause') { menus.show('pause', { race }); audio.pause(true); feed.paused(race, true); }
    else if (next === 'results') { hero = race.order.filter((i) => race.cars[i].human >= 0).slice(0, 1); attract.cut(); menus.show('results', { race, roster }); audio.music('results'); }
  }
  const save = () => localStorage.setItem('bone-dry-settings-2', JSON.stringify(settings));
  const begin = (d) => { if (!d.roster.length) return setState('lobby'); audio.unlock(); roster.splice(0, roster.length, ...d.roster); Object.assign(settings, d.settings || {}); save(); setState('race', { roster }); step(0); pacer.reset(); };       // the first picture of a race costs the most: make it now, under the cut
  menus.on('lobby', () => { audio.unlock(); setState('lobby'); });
  menus.on('title', () => setState('title'));
  menus.on('start', begin);
  menus.on('again', () => begin({ roster: [...roster] }));
  menus.on('restart', () => begin({ roster: [...roster] }));
  menus.on('resume', () => setState('race'));
  menus.on('quit', () => setState('lobby'));
  menus.on('quality', (d) => { settings.quality = d.q; settings.picked = true; world.setQuality(d.q); engine.setQuality(d.q); });
  menus.on('split', (d) => { settings.split = d.split; arrange(); });
  menus.on('volume', (d) => { Object.assign(settings, d); audio.setVolumes({ music: settings.music, sfx: settings.sfx }); });
  menus.on('sound', (d) => audio.ui(d.kind));
  inputs.onPause?.(() => { if (state === 'race') setState('pause'); else if (state === 'pause') setState('race'); });
  for (const e of ['join', 'start']) link.on(e, () => { if (state === 'title') setState('lobby'); });      // a phone cannot leave the title screen by itself
  link.on('pause', () => { if (state === 'race') setState('pause'); else if (state === 'pause') setState('race'); });
  addEventListener('keydown', (e) => { if (e.code === 'Escape' && !e.repeat) { if (state === 'race') { e.preventDefault(); setState('pause'); } else if (state === 'pause') setState('race'); } });
  addEventListener('beforeunload', (e) => { if (state === 'race' && !lost && !params.has('auto')) e.preventDefault(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'race' && !params.has('auto')) setState('pause'); });

  const quat = new THREE.Quaternion(), mtx = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
  function pose(car, a) {                                   // blend the last two ticks
    const q = car.prev, p = poses[car.i], far = Math.abs(car.x - q.x) + Math.abs(car.z - q.z) > 6, t = far ? 1 : a;
    p.x = q.x + (car.x - q.x) * t; p.y = q.y + (car.y - q.y) * t; p.z = q.z + (car.z - q.z) * t;
    p.yaw = q.yaw + Math.atan2(Math.sin(car.yaw - q.yaw), Math.cos(car.yaw - q.yaw)) * t;
    p.nx = q.nx + (car.nx - q.nx) * t; p.ny = q.ny + (car.ny - q.ny) * t; p.nz = q.nz + (car.nz - q.nz) * t;
    p.heading = car.speed > 3 && car.v > 0 ? Math.atan2(car.vx, car.vz) : p.yaw; p.speed01 = Math.min(1.35, car.speed / car.top); p.boost = car.boosting; p.air = !car.grounded && car.airTime > 0.1; p.s = car.s;
    const g = rigs[car.i].model.group; Y.set(p.nx, p.ny, p.nz).normalize(); Z.set(Math.sin(p.yaw), 0, Math.cos(p.yaw)); Z.addScaledVector(Y, -Z.dot(Y)).normalize(); X.crossVectors(Y, Z);
    mtx.makeBasis(X, Y, Z); quat.setFromRotationMatrix(mtx); g.position.set(p.x, p.y, p.z); g.quaternion.copy(quat);
    rigs[car.i].shown = !(car.rule.ghost > 0) || Math.floor(race.time * 12) % 2 === 0; g.visible = rigs[car.i].shown;      // untouchable cars blink
    return p;
  }

  // Just before a view is drawn: rivals further away get a simpler body, and a rival right behind you must not fill your screen,
  // so cars that touch this view's lens are left out of it.
  function dressCars(v) {
    const c = v.camera.position, far = (v.camera.userData.coarse || 1) * CAR_DETAIL[settings.quality];
    for (let i = 0; i < rigs.length; i++) { const r = rigs[i], p = poses[i], d = Math.hypot(p.x - c.x, p.y + 1 - c.y, p.z - c.z); r.model.group.visible = r.shown && (!v.car || i === v.car.i || d > r.model.length * 0.5 + 1.7); r.detail(d * far); }
  }
  const driven = (q) => (q && q.away ? null : q);            // a phone that went quiet hands its car to the AI
  function simulate(dt) {
    if (state === 'race') for (const p of roster) humanInputs[p.slot] = params.has('demo') ? null : driven(inputs.read(p.slot, p.source));
    acc += Math.min(dt, 0.1); let n = 0;
    while (acc >= DT && n < 12) { race.tick(humanInputs); acc -= DT; n++; }
    if (n === 12) acc = 0;                                  // too slow: drop time instead of spiralling
    for (const e of race.drainEvents()) {
      const c = race.cars[e.car], i = c ? humans.indexOf(c) : -1;
      effects.event(e, race, i >= 0 ? cams[i] : null);
      if (state !== 'race') continue;
      audio.event(e, race); hud.handle(e, race); feed.event(e, race);
    }
  }
  function near(p) { if (!views.length) return Math.hypot(p.x - attract.camera.position.x, p.z - attract.camera.position.z) < 120 ? 1 : 0; let d = 1e9; for (const v of views) d = Math.min(d, Math.hypot(p.x - v.focus.x, p.z - v.focus.z)); return d < 60 ? 1 : d < 140 ? 0.5 : 0; }
  const garageView = [{ rect: [0, 0, 1, 1], camera: garage.camera, focus: new THREE.Vector3(), zone: 'scrapyard', speed01: 0, boost01: 0 }];
  const attractView = [{ rect: [0, 0, 1, 1], camera: attract.camera, focus: new THREE.Vector3(), zone: 'scrapyard', speed01: 0, boost01: 0, before: dressCars }];

  let onBattery = false; navigator.getBattery?.().then((b) => { const read = () => { onBattery = !b.charging; }; read(); b.addEventListener('chargingchange', read); }).catch(() => {});
  function frame(now) {
    requestAnimationFrame(frame);
    const ms = pacer.due(now, views.length > 2 || state !== 'race' || onBattery ? 60 : 120); if (!ms) return;
    const t0 = performance.now(); step(Math.min(0.1, ms / 1000)); pacer.spent(Math.max(performance.now() - t0, engine.info.gpu)); engine.setBudget(pacer.interval);
  }
  function step(dt) {
    inputs.poll?.(dt); menus.update(dt); if (engine.busy) return;      // a new picture quality is being prepared: the race waits for it
    if (!paused && state !== 'lobby') simulate(dt);
    const a = paused ? 1 : acc / DT, W = innerWidth, H = innerHeight;
    if (state !== 'lobby') for (const c of race.cars) { const p = pose(c, a); rigs[c.i].model.update(paused ? 0 : dt, c); if (!paused) { const k = near(p); if (k > 0) effects.car(c, p, rigs[c.i], k, dt); } }
    let list = views;
    if (views.length && state !== 'results') for (const v of views) {
      const p = poses[v.car.i]; p.lookBack = !!humanInputs[v.car.human]?.look;
      v.cam.update(p, terrain, v.hFov, v.rect[2] * W / (v.rect[3] * H), paused ? 0 : dt); p.lookBack = false;
      v.focus.set(p.x, p.y, p.z); v.zone = v.car.zone; v.speed01 = p.speed01; v.boost01 = v.car.boosting ? 1 : 0;
    }
    else if (state === 'lobby') { garage.update(dt, roster, W / H); const v = garageView[0]; v.focus.copy(garage.focus); list = garageView; }
    else { attract.update(poses, state === 'results' ? hero : race.order, W / H, dt, state === 'results'); const v = attractView[0], c = race.cars[race.order[0]]; v.focus.copy(attract.aim); v.zone = c.zone; list = attractView; }
    skids.flush(); sky.update(dt); particles.update(paused ? 0 : dt); world.update(paused ? 0 : dt, race, list);
    engine.render(list, dt);
    if (state === 'race' || state === 'pause') hud.draw(race, hudViews(), dt); else hud.clear?.();
    audio.frame(race, state === 'race' ? humans : [], dt);
    if (state === 'race') feed.frame(race);
    if (state === 'race' && race.phase === 'over') { endTimer += dt; if (endTimer > 3.5) setState('results'); }
  }
  const hudList = []; function hudViews() { hudList.length = 0; for (const v of views) hudList.push(v); if (views.war) hudList.push({ rect: views.war, war: true }); return hudList; }

  addEventListener('resize', () => { engine.resize(); hud.resize(); });
  // A driver restart or a long sleep can take the graphics away. Everything on the card is gone then, and a fresh page is the quickest way back.
  let lost = false; $('gl').addEventListener('webglcontextrestored', () => { lost = true; location.reload(); });

  // Behind the loading screen: draw everything once, then drive a camera round the lap, so the first race finds nothing new.
  setState('title'); progress(0.8, 'Warming the engines'); for (const kind of PARTICLE_KINDS) particles.emit(kind, 0, -400, 0, 0, 0, 0); particles.update(0);
  await engine.warm(attractView, (p) => progress(0.8 + p * 0.14)); mark('shaders');
  const scout = { rect: [0, 0, 1, 1], camera: new THREE.PerspectiveCamera(60, 1, 0.25, 2600), focus: new THREE.Vector3(), zone: 'scrapyard', speed01: 0, boost01: 0 };
  for (let i = 0, n = 16; i < n; i++) { const p = track.at(track.L * i / n), c = scout.camera; scout.zone = p.zone; scout.focus.set(p.x, p.y, p.z); c.position.set(p.x - Math.sin(p.yaw) * 8, p.y + 3, p.z - Math.cos(p.yaw) * 8); c.lookAt(p.x, p.y + 1.2, p.z); world.update(0, race, [scout]); engine.render([scout], 0); if (i % 4 === 3) { progress(0.94 + 0.06 * i / n); await breathe(); } }
  if (!params.has('auto') && link.phones.length) setState('lobby');                  // the page was reloaded while friends were already in
  progress(1, 'Go');
  // Direct start for tests and demos: ?auto=2&cars=kingsnake,oxcart&laps=1&demo (demo = AI drives the humans)
  if (params.has('auto')) {
    const n = Math.max(1, Math.min(4, Number(params.get('auto')) || 1)), cars = (params.get('cars') || '').split(',');
    if (params.get('laps')) settings.laps = Number(params.get('laps'));
    begin({ roster: Array.from({ length: n }, (_, i) => ({ slot: i, name: `P${i + 1}`, color: PLAYER_COLORS[i], shape: PLAYER_SHAPES[i], source: ['kb1', 'kb2', 'pad0', 'pad1'][i], carId: CARS[cars[i]] ? cars[i] : CAR_IDS[i], ready: true })) });
    if (params.get('skip')) { const t = Number(params.get('skip')); while (race.time < t && race.phase !== 'over') { race.tick(humanInputs); race.drainEvents(); } }
  }
  step(0.016); booting = false; requestAnimationFrame(frame); mark('title');
  boot.style.opacity = 0; setTimeout(() => boot.remove(), 600); tellAboutGpu(engine.gpu);
  window.__game = { get race() { return race; }, get state() { return state; }, get views() { return views; }, get rigs() { return rigs; }, engine, terrain, track, settings, roster, link, menus, setState, begin, step, cams: () => cams, THREE };
  window.__ready = true;
}

/** Laptops with two graphics chips often give the browser the slow one. Say so once, on the title screen. */
function tellAboutGpu(name) {
  const maker = gpuMaker(name), key = 'bone-dry-gpu-note'; if ((maker !== 'intel' && maker !== 'none') || localStorage.getItem(key)) return;
  const el = $('gpu'); el.querySelector('p').innerHTML = maker === 'none' ? 'This browser draws without a graphics card, so the game will be slow. Switch on <b>graphics acceleration</b> in the browser settings, under System.'
    : 'The game runs on the Intel graphics chip, with a lighter picture. If this computer also has an NVIDIA card: Windows Settings, Display, Graphics, add this browser, choose <b>High performance</b>, then open the browser again.';
  const close = () => { localStorage.setItem(key, '1'); el.remove(); }; el.hidden = false; el.querySelector('button').addEventListener('click', close);
  new MutationObserver((_, o) => { if (document.body.dataset.state !== 'title') { o.disconnect(); close(); } }).observe(document.body, { attributeFilter: ['data-state'] });
}

start().catch((e) => { console.error(e); line.textContent = `Something broke while loading: ${e.message}`; });
export { vFov };
