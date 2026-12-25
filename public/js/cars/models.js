// The six cars. Each entry lists its wheels and welds the body with the kit. The rear view was designed first: it is what the player sees all race.
// Car space: +z forward, +y up, +x LEFT, origin on the ground under the centre. Mirrored parts pass `true`.
// hub(i) is the bone that follows wheel i up and down, knuckle(i) also steers.
// build(k, hub, knuckle) returns where the flames, flag, plate, numbers, scarf and smoke go.
import { Kit, MAT, curve, paint, skin } from './kit.js';
import { BONE, driver, jerrycan, lamp, v8, wheel } from './parts.js';

const P = Math.PI, H = P / 2, BACK = [0, P, 0], SIDE = (s) => [0, s * H, 0];
const pair = (x, z, o) => [{ x, z, side: 1, ...o }, { x: -x, z, side: -1, ...o }];
const both = (n) => [n, { ...n, p: [-n.p[0], n.p[1], n.p[2]], d: [-n.d[0], n.d[1], n.d[2]] }];
const dark = { c: 0x26221f, r: .66, m: 0, w: .7 };

// Outline of a panel with a round wheel opening, as [z, y] points for Kit.plate().
function archPanel(z0, half, yTop, yBot, yc, r) {
  const a0 = Math.asin((yBot - yc) / r), n = 9, pts = [[z0 + half, yBot], [z0 + half, yTop], [z0 - half, yTop], [z0 - half, yBot]];
  for (let i = 0; i <= n; i++) { const a = P - a0 - (P - 2 * a0) * i / n; pts.push([z0 + Math.cos(a) * r, yc + Math.sin(a) * r]); }
  return pts;
}

export const MODELS = {
  // ------------------------------------------------------------------------------------------------ KINGSNAKE
  // Low, wide fastback coupe with banded paint. Rear read: wide trapezoid, big wing, full-width tail bar.
  kingsnake: {
    soft: .8, travel: .08, cam: { dist: 6.4, height: 2.5 },
    wheels: [...pair(.86, 1.36, { R: .36, W: .30, rr: .215, steer: 1, rim: 'spoke', metal: { ...MAT.chrome, w: .45, r: .22 }, tread: 'chevron', lug: .034 }), ...pair(.90, -1.40, { R: .42, W: .42, rr: .235, rim: 'spoke', metal: { ...MAT.chrome, w: .45, r: .22 }, tread: 'chevron', lug: .042 })],
    build(k) {
      const A = paint(0xa3200f, .36, .50), BLK = { ...dark, r: .5 }, T = MAT.team, bone = paint(0xd8c9a0, .5, .55);
      const wellF = [.88, 1.84], wellR = [-1.94, -.86], inWell = (z) => (z > wellF[0] && z < wellF[1] ? 1 : z > wellR[0] && z < wellR[1] ? 2 : 0), cabin = (z) => z < .56 && z > -.74;
      const width = curve([[2.18, .76], [1.95, .85], [1.36, .91], [.7, .87], [0, .85], [-.6, .88], [-1.15, .98], [-1.6, .99], [-2.0, .95], [-2.22, .88]]);
      const crest = curve([[2.18, .80], [1.9, .89], [1.3, .94], [.5, .95], [-.2, .94], [-.8, .99], [-1.4, 1.09], [-2.0, 1.08], [-2.22, 1.02]]);
      const deck = curve([[2.18, .82], [1.9, .92], [1.2, .985], [.6, 1.0], [-.8, .98], [-1.4, 1.03], [-2.22, 1.06]]);
      const floor = curve([[2.18, .46], [1.8, .32], [0, .28], [-1.9, .36], [-2.22, .52]]);
      const cuts = [2.18, 2.08, 1.86, 1.82, 1.6, 1.36, 1.1, .90, .86, .72, .64, .58, .54, .2, -.2, -.60, -.72, -.76, -.84, -.88, -1.1, -1.4, -1.68, -1.80, -1.86, -1.92, -1.96, -2.02, -2.10, -2.22];
      const secs = cuts.map((z) => {
        const w = inWell(z), x = width(z), y5 = crest(z), top = w === 1 ? .87 : w === 2 ? .98 : 0, xb = w ? .60 : x - .07, c = cabin(z);
        return { z, pts: [[0, floor(z)], [xb, floor(z)], [w ? .60 : x - .015, w ? top : .47], [w ? x - .01 : x, w ? top - .015 : .60], [x, Math.max(y5 - .13, top + .02)], [x - .055, y5], [c ? .73 : x * .80, c ? y5 : y5 + .012], [c ? .69 : x * .62, c ? .66 : deck(z)], [0, c ? .66 : deck(z) + .02]] };
      });
      const band = (z) => ((z <= .86 && z > .72) || (z <= -1.96 && z > -2.10) ? T : (z <= .90 && z > .86) || (z <= .72 && z > .64) || (z <= -1.92 && z > -1.96) ? BLK : null);
      k.loft(secs, A, { crease: .42, seamZ: [0, 2, 11, 15, cuts.length - 1], seamP: [1, 5], mats: (i, j, z) => (j === 0 || (cabin(z) && cabin(cuts[i + 1]) && j >= 6) || (inWell(z) && inWell(cuts[i + 1]) && j <= 2) ? MAT.black : band(z)) });
      k.plate(archPanel(1.36, .485, .90, .40, .41, .43), .035, A, [.895, 0, 0], true, .012); k.plate(archPanel(-1.40, .545, 1.01, .42, .47, .50), .035, A, [.955, 0, 0], true, .012);
      k.arch([.955, .41, 1.36], .432, .022, .15, .12, P - .1, dark, true, { crown: .012, lip: .012, seg: 10 }); k.arch([1.03, .47, -1.40], .502, .024, .24, .10, P - .12, dark, true, { crown: .016, lip: .014, seg: 11 });   // bolted flares
      for (let i = 0; i < 6; i++) { const a = .35 + i * .49; k.bolts([[.94, .41 + Math.sin(a) * .47, 1.36 + Math.cos(a) * .47], [.99, .47 + Math.sin(a) * .54, -1.40 + Math.cos(a) * .54]], 'x', MAT.steel, .013, true); }

      // glasshouse: no glass left, steel instead
      const roof = [[.10, .50, 1.425], [-.05, .54, 1.45], [-.40, .545, 1.468], [-.78, .515, 1.452], [-.86, .50, 1.43]];
      k.loft(roof.map(([z, x, y]) => ({ z, pts: [[0, y - .045], [x - .02, y - .05], [x, y - .025], [x - .05, y + .012], [0, y + .035]] })), A, { crease: .5, seamZ: [0, 4], seamP: [2, 4] });
      for (const x of [-.16, .16]) k.box(.10, .012, .80, x < 0 ? T : bone, [x, 1.495, -.40], [.02, 0, 0], false, .004);
      k.hex([[.63, .95, .50], [.70, .95, .50], [.47, 1.44, .03], [.53, 1.43, .03], [.63, .95, .58], [.70, .95, .58], [.47, 1.44, .10], [.53, 1.43, .10]], A, true, .015);   // A pillar
      k.hex([[.70, 1.04, -2.06], [.78, 1.02, -2.06], [.655, 1.115, -2.06], [.70, 1.10, -2.06], [.68, .92, -.46], [.78, .92, -.46], [.455, 1.455, -.60], [.525, 1.44, -.60]], A, true, .022);     // flying buttress
      k.slats(1.06, .40, 5, MAT.iron, [0, 1.19, .30], [-.77, 0, 0], { dir: 'v', t: .022, d: .03 }); k.bar([-.60, 1.0, .50], [.60, 1.0, .50], .022, MAT.iron); k.bar([-.55, 1.20, .30], [.55, 1.20, .30], .014, MAT.iron);   // windscreen bars
      k.box(.03, .10, 1.0, bone, [-.66, 1.10, -.12], [0, 0, .33]); k.box(.03, .07, 1.05, MAT.rust, [-.60, 1.26, -.16], [0, 0, .33]); k.weld([-.67, 1.05, .38], [-.67, 1.05, -.62]);   // welded slats, passenger side only
      k.box(1.26, .10, .16, MAT.black, [0, .93, .46], [.2, 0, 0], false, .03); for (const x of [.12, .26, .40]) k.cyl(.045, .045, .02, 10, MAT.brass, [x, .965, .375], [-H + .5, 0, 0]);
      k.box(.44, .52, .10, MAT.leather, [.26, .98, -.36], [-.18, 0, 0], false, .04); k.box(.40, .46, .10, MAT.canvas, [-.28, .92, -.36], [-.18, 0, 0], false, .04);
      k.bar([.52, .70, -.62], [.47, 1.41, -.62], .026, bone, true); k.bar([-.47, 1.38, -.62], [.47, 1.38, -.62], .026, bone); k.bar([-.51, .80, -.62], [.47, 1.36, -.62], .022, bone); k.bar([.47, 1.36, -.66], [.62, 1.0, -1.72], .024, bone, true);   // roll cage
      driver(k, [.26, .56, -.18], { hat: 'crest', helm: paint(0x1c1a19, .35, .4), wheelZ: .44, wheelY: .30 });

      // long-range tank lying in the open tail
      k.on(BONE.BODY, () => { k.tank(.19, 1.02, { ...MAT.steel, w: .6 }, [0, 1.13, -1.22], [0, 0, H], 16, false, .5); for (const x of [-.30, .30]) k.lathe([[.19, -.03], [.202, -.03], [.202, .03], [.19, .03]], 16, MAT.rust, [x, 1.13, -1.22], [0, 0, H]); k.lathe([[.191, -.09], [.197, -.09], [.197, .09], [.191, .09]], 16, T, [0, 1.13, -1.22], [0, 0, H]); k.cyl(.045, .045, .05, 8, MAT.brass, [.42, 1.33, -1.22]); });
      k.ring(.235, .088, MAT.rubber, [0, 1.17, -1.70], [.04, 0, 0], false, 20, 8); k.lathe([[.155, .05], [.15, -.02], [.06, -.03], [.05, .03], [0, .035]], 16, { ...MAT.chrome, w: .5 }, [0, 1.19, -1.70], [.04, 0, 0]); for (const a of [.5, 2.1, 3.7]) k.box(.05, .02, .30, MAT.leather, [Math.sin(a) * .235, 1.262, -1.70 + Math.cos(a) * .235], [0, a, 0], false, .006);   // spare, strapped flat
      jerrycan(k, [.44, 1.26, -1.62], [0, H - .1, 0], paint(0x3f5a34, .6, .8), false, .72);

      // wing, struts, tail
      k.hex([[-1.02, 1.375, -2.44], [1.02, 1.375, -2.44], [-1.02, 1.405, -2.45], [1.02, 1.405, -2.45], [-1.02, 1.30, -1.98], [1.02, 1.30, -1.98], [-1.02, 1.355, -1.98], [1.02, 1.355, -1.98]], A, false, .012);
      k.hex([[.70, 1.37, -2.46], [1.0, 1.37, -2.46], [.70, 1.415, -2.47], [1.0, 1.415, -2.47], [.70, 1.292, -1.97], [1.0, 1.292, -1.97], [.70, 1.364, -1.97], [1.0, 1.364, -1.97]], T, true, .012);
      k.plate([[-1.92, 1.22], [-1.90, 1.40], [-2.44, 1.52], [-2.54, 1.36], [-2.50, 1.26]], .03, dark, [1.03, 0, 0], true, .01);
      k.plate([[-1.96, 1.04], [-2.02, 1.34], [-2.30, 1.37], [-2.18, 1.03]], .035, MAT.iron, [.56, 0, 0], true, .01); k.weld([.54, 1.075, -1.97], [.54, 1.075, -2.17], true);
      k.box(1.62, .20, .05, MAT.void, [0, .90, -2.215], [0, 0, 0], false, .01); k.box(1.50, .085, .03, MAT.tail, [0, .915, -2.236], [0, 0, 0], false, .008);
      for (let i = 0; i < 9; i++) k.box(.022, .12, .05, MAT.chrome, [-.76 + i * .19, .915, -2.236], [0, 0, 0], false, .006);
      k.box(1.66, .03, .07, MAT.chrome, [0, .985, -2.225], [0, 0, 0], false, .01); k.box(1.62, .15, .05, MAT.black, [0, .585, -2.215], undefined, false, .012);
      k.box(1.78, .13, .12, MAT.iron, [0, .47, -2.27], [0, 0, 0], false, .025); k.box(.10, .22, .14, MAT.iron, [.40, .47, -2.285], [0, 0, 0], true, .02); k.bolts([[.62, .47, -2.335], [.78, .47, -2.335], [.18, .47, -2.335]], '-z', MAT.steel, .02, true);
      k.chain([.42, .40, -2.33], [-.42, .40, -2.33], .13, MAT.iron);

      // nose, ram bar
      k.box(1.40, .27, .06, MAT.void, [0, .655, 2.165], [0, 0, 0], false, .02); k.slats(1.36, .24, 4, MAT.steel, [0, .655, 2.20], [0, 0, 0], { t: .018, d: .03 });
      for (const [x, r] of [[.60, .10], [.36, .085]]) lamp(k, [x, .67, 2.20], r, { mirror: true, shell: MAT.black, guard: x > .5 });
      k.bar([-.84, .42, 2.36], [.84, .42, 2.36], .048, MAT.iron, false, 8); k.bar([-.62, .84, 2.33], [.62, .84, 2.33], .038, MAT.iron, false, 8); k.pipe([[.62, .84, 2.33], [.78, .74, 2.32], [.84, .42, 2.36], [.80, .40, 2.0]], .038, MAT.iron, true, 8, 7); for (const x of [.22, .48]) k.bar([x, .42, 2.36], [x, .84, 2.33], .026, MAT.iron, true);
      for (const x of [.10, .34, .58]) k.thorn([x, .42, 2.39], [x, .40, 2.66], .036, MAT.steel, true);

      // engine through the hood, heat-blued side pipes, exhausts out of the tail
      k.box(.74, .05, .86, MAT.black, [0, .985, 1.20], [-.03, 0, 0], false, .015); k.bolts([[.33, 1.012, .84], [.33, 1.012, 1.20], [.33, 1.012, 1.56]], 'y', MAT.steel, .015, true);
      k.on(BONE.ENGINE, () => { v8(k, [0, .72, 1.18], .92); });
      for (let i = 0; i < 4; i++) k.pipe([[.62, .80, 1.62 - i * .17], [.90, .74, 1.54 - i * .17], [1.0, .50, 1.20 - i * .13], [1.01, .37, .76 - i * .05]], .036, { ...MAT.steel, w: .15 }, true, 10, 7, { heat: [.42, .12] });
      k.pipe([[1.01, .36, .84], [1.02, .35, .2], [1.02, .35, -.60], [.90, .33, -.98]], .078, MAT.chrome, true, 8, 10, { heat: [.30, .05] }); for (const z of [.38, -.42]) k.lathe([[.080, -.02], [.088, -.02], [.088, .02], [.080, .02]], 10, MAT.iron, [1.02, .35, z], [H, 0, 0], true);
      k.pipe([[.60, .36, -1.9], [.60, .345, -2.2], [.61, .37, -2.40], [.62, .45, -2.54]], .080, MAT.chrome, true, 7, 11, { heat: [.1, .35, .8] }); k.mouth([.622, .465, -2.56], [.06, .55, -1], .086, MAT.steel, true, { heat: .9, seg: 12 });

      // hand-made repairs
      k.patch(.30, .24, paint(0x6d7a72, .6, .8), [.885, .70, .36], [0, 0, -H + .02]); k.patch(.24, .30, MAT.rust, [-.50, .958, 1.66], [.07, .15, .05]); k.weld([.80, .955, -.60], [.86, .60, -.60], true);
      k.rivets([.47, 1.462, -.06], [.46, 1.476, -.74], 7, 'y', MAT.steel, .012, true);
      k.bar([-.74, 1.0, -2.04], [-.76, 2.06, -2.10], .018, MAT.iron, false, 6);
      return {
        noz: both({ p: [.622, .47, -2.57], d: [.10, .52, -1], r: .088, len: 1.7 }), smoke: [0, 1.15, 1.2],
        flag: { p: [-.76, 1.80, -2.09], len: .98, h: .50, yaw: .80 }, plate: { p: [0, .69, -2.248], w: .42, h: .25, r: BACK },
        decals: [{ p: [.893, .69, -.06], w: .30, h: .31, r: SIDE(1) }, { p: [-.893, .69, -.06], w: .30, h: .31, r: SIDE(-1) }],
        scarves: [{ p: [.22, 1.05, -.30], len: .62, h: .10, yaw: .25 }, { p: [.30, 1.02, -.30], len: .46, h: .09, yaw: -.12, phase: 2 }],
      };
    },
  },

  // ------------------------------------------------------------------------------------------------ THORNBACK
  // Round quilled bug: banded armour shell, crown of quills, four upswept megaphones, wheels right out in the open.
  thornback: {
    soft: 1, travel: .18, cam: { dist: 6.2, height: 2.6 },
    wheels: [...pair(1.02, 1.18, { R: .42, W: .28, rr: .205, steer: 1, rim: 'steel', metal: MAT.brass, lug: .045 }), ...pair(1.06, -1.05, { R: .52, W: .42, rr: .25, rim: 'steel', metal: MAT.steel, spikes: 6, lug: .055 })],
    build(k, hub, knuckle) {
      const A = paint(0x4c7038, .54, .60), B = paint(0x6d7d3c, .60, .76), T = MAT.team;
      // beetle nose and tub
      const w = curve([[1.74, .20], [1.55, .38], [1.2, .52], [.8, .58], [-.1, .60], [-1.0, .56], [-1.5, .40]]), top = curve([[1.74, .74], [1.55, .88], [1.2, 1.02], [.92, 1.06], [.7, 1.02], [-1.5, .90]]);
      const zs = [1.74, 1.66, 1.5, 1.3, 1.05, .92, .84, .80, .3, -.1, -.6, -1.1, -1.5], open = (z) => z <= .84;
      k.loft(zs.map((z) => { const x = w(z), y = top(z), o = open(z); return { z, pts: [[0, .36], [x * .75, .36], [x * .98, .48], [x, .64], [x * .93, y - .14], [x * (o ? .86 : .66), o ? y - .12 : y - .035], [x * (o ? .80 : .34), o ? .52 : y - .003], [0, o ? .50 : y + .008]] }; }), A, { crease: .55, seamZ: [0, 5, 9, 12], seamP: [1, 3, 7], mats: (i, j, z) => (open(z) && j >= 5 ? MAT.black : j < 1 ? MAT.black : i >= 1 && i <= 4 && j === 6 ? T : null) });
      k.patch(.26, .20, MAT.rust, [.565, .66, .34], [0, 0, -H + .1]); k.rivets([.52, .905, .74], [.52, .905, -.05], 6, 'x', MAT.brass, .014, true);

      // shell: four overlapping bands, each a bent plate with a rolled edge
      k.on(BONE.BODY, () => {
        const bands = [[.00, -.46, .70, .85, A], [-.38, -.84, .78, .83, B], [-.76, -1.18, .76, .70, A], [-1.10, -1.50, .63, .50, B]];
        for (const [z0, z1, r0, r1, mat] of bands) {
          const rings = []; for (let i = 0; i <= 18; i++) { const a = -.22 + (P + .44) * i / 18, c = Math.cos(a), s = Math.sin(a); rings.push([[r0, z0], [(r0 + r1) / 2 + .025, (z0 + z1) / 2], [r1, z1 + .03], [r1 + .028, z1], [r1 - .03, z1], [(r0 + r1) / 2 - .03, (z0 + z1) / 2], [r0 - .03, z0]].map(([r, z]) => [c * r * 1.04, .56 + s * r * .94, z - .05 * (1 - s)])); }
          k.add(skin(rings, { crease: .5, seamI: [0, 5, 13, 18], seamJ: [0, 3] }), mat);
          for (const a of [.35, .85, P / 2, P - .85, P - .35]) k.rivets([Math.cos(a) * (r1 + .012) * 1.04, .56 + Math.sin(a) * (r1 + .012) * .94, z1 + .075], [Math.cos(a + .2) * (r1 + .012) * 1.04, .56 + Math.sin(a + .2) * (r1 + .012) * .94, z1 + .075], 2, 'y', MAT.brass, .015);
        }
        k.lathe([[.30, 0], [.58, .05], [.72, .30], [.70, .60], [.40, .86], [0, .92]], 16, MAT.black, [0, .36, -.72]); k.taper([.86, 1.30], [1.10, 1.40], .10, MAT.iron, [0, .40, -.70], undefined, false, .02);
        // quills: rooted under the edge of each band, leaning back, longest near the top
        const horn = { ...MAT.bone, r: .55, w: 0 }, umber = { c: 0x2c1d12, r: .5, m: 0, w: 0 }, rows = [[-.46, .85, 9, .22, 1.00], [-.84, .83, 8, .44, 1.06], [-1.18, .70, 7, .76, .90], [-1.50, .50, 6, 1.10, .62]];
        for (const [z, r, n, back, len] of rows) for (let i = 0; i < n; i++) {
          const a = .16 + (P - .32) * (i + .5) / n, c = Math.cos(a), s = Math.sin(a), L = len * (.80 + .20 * s) * (i & 1 ? .84 : 1), cb = Math.cos(back * .72), sb = Math.sin(back * .72);
          const p0 = [c * (r - .05) * 1.04, .56 + s * (r - .05) * .94, z + .04], d = [c * cb, s * cb, -sb], p1 = p0.map((v, q) => v + d[q] * (L + .05)), side = Math.abs(c);
          if (side > .90 && z < -.6) continue;                       // leave room for the fenders
          k.quill(p0, p1, .060, .05 * s, i & 1 ? [umber, horn] : [horn, umber], i % 3 === 1 ? T : umber);
          k.thorn(p0, p0.map((v, q) => v + d[q] * .15), .068, MAT.iron, false, 6);
        }
      });
      driver(k, [0, .60, .30], { wheelZ: .38, wheelY: .26, coat: MAT.canvas, hat: 'pot', helm: MAT.brass });
      k.box(.46, .50, .09, MAT.leather, [0, .84, .10], [-.16, 0, 0], false, .04); k.taper([.90, .025], [.66, .025], .24, MAT.glass, [0, 1.15, .86], [-.55, 0, 0], false, .008); k.pipe([[-.46, 1.03, .92], [-.36, 1.26, .80], [.36, 1.26, .80], [.46, 1.03, .92]], .018, MAT.steel, false, 12, 6);

      // suspension: arms run from tub to hubs, fenders ride on the hubs
      k.on(BONE.BODY, () => { k.link([.44, .50, 1.36], [.90, .46, 1.20], .034, MAT.steel, true); k.link([.44, .50, .92], [.90, .46, 1.16], .034, MAT.steel, true); k.link([.48, .72, 1.12], [.90, .62, 1.18], .026, MAT.steel, true); k.coil([.50, .94, 1.10], [.84, .52, 1.16], .058, .013, 6, T, true); k.link([.52, .98, 1.10], [.84, .50, 1.16], .022, MAT.brass, true); }, hub(0));
      k.on(BONE.BODY, () => { k.link([.42, .52, -.60], [.90, .56, -1.02], .046, MAT.iron, true); k.link([.34, .56, -1.40], [.90, .56, -1.08], .040, MAT.iron, true); k.link([.30, .58, -1.10], [.90, .57, -1.05], .050, MAT.steel, true, 8); k.coil([.62, 1.02, -1.18], [.86, .60, -1.12], .070, .015, 6, T, true); k.link([.62, 1.05, -1.18], [.86, .58, -1.12], .026, MAT.brass, true); }, hub(2));
      k.on(knuckle(0), () => { k.arch([1.02, .465, 1.18], .52, .022, .33, .10, 2.35, MAT.rust, true, { crown: .035, lip: .02 }); k.bar([.88, .47, 1.18], [.90, .99, 1.18], .016, MAT.steel, true); k.rivets([.90, .82, 1.60], [.90, 1.02, 1.32], 3, 'y', MAT.steel, .013, true); k.cyl(.10, .10, .06, 10, MAT.iron, [.85, .465, 1.18], [0, 0, H], true); });
      k.on(hub(2), () => { k.arch([1.06, .575, -1.05], .64, .024, .46, .55, 2.75, A, true, { crown: .045, lip: .025, seg: 10 }); k.bar([.82, .58, -1.05], [.84, 1.20, -1.05], .018, MAT.steel, true); k.cyl(.13, .13, .07, 10, MAT.iron, [.82, .575, -1.05], [0, 0, H], true); });

      // flat-four hung off the back, fan shroud, megaphones
      k.on(BONE.ENGINE, () => {
        k.box(.34, .30, .52, MAT.iron, [0, .62, -1.60], undefined, false, .04); for (const z of [-1.46, -1.74]) { k.cyl(.10, .10, .34, 10, MAT.steel, [.34, .62, z], [0, 0, H], true); for (let i = 0; i < 5; i++) k.cyl(.135, .135, .016, 10, MAT.steel, [.24 + i * .05, .62, z], [0, 0, H], true); k.box(.07, .20, .24, MAT.black, [.52, .62, z], undefined, true, .02); }
        k.cyl(.20, .20, .16, 16, T, [0, .92, -1.62], [H, 0, 0]); k.cyl(.15, .15, .17, 14, MAT.void, [0, .92, -1.625], [H, 0, 0]); for (let i = 0; i < 6; i++) k.box(.035, .26, .012, MAT.steel, [0, .92, -1.715], [.3, 0, i * P / 6], false, .004); k.cyl(.04, .03, .05, 8, MAT.brass, [0, .92, -1.72], [-H, 0, 0]);
        for (const [x, z] of [[.20, -1.80], [.42, -1.60]]) { const d = [.10, .72, -.70], t = [x + .06, 1.20, -2.28]; k.pipe([[x, .50, z], [x, .44, -1.98], [x + .01, .62, -2.10], [x + .035, .90, -2.12]], .042, MAT.chrome, true, 10, 8, { heat: [.55, .25] }); k.pipe([[x + .035, .90, -2.12], [x + .05, 1.04, -2.18], t], .044, MAT.chrome, true, 5, 10, { heat: [.2, .85], rad2: .082 }); k.mouth([t[0] + .003, t[1] + .02, t[2] - .02], d, .084, MAT.steel, true, { heat: .95 }); }
      });
      k.bar([-.66, .46, -2.14], [.66, .46, -2.14], .036, MAT.iron, false, 8); k.bar([.60, .46, -2.12], [.44, .54, -1.42], .030, MAT.iron, true); k.box(.46, .27, .025, MAT.iron, [0, .62, -2.13], undefined, false, .01); for (const x of [.52]) lamp(k, [x, .56, -2.16], .062, { mirror: true, r: BACK, lens: MAT.tail, shell: MAT.brass, depth: .08 });

      // face: bug-eye lamps, spiked bull bar
      lamp(k, [.40, .98, 1.46], .155, { mirror: true, shell: MAT.brass, guard: true, r: [-.05, .12, 0], depth: .22 });
      k.pipe([[-.70, .62, 1.62], [-.56, .46, 1.90], [.56, .46, 1.90], [.70, .62, 1.62]], .044, MAT.iron, false, 12, 8); k.bar([.36, .46, 1.90], [.26, .60, 1.52], .034, MAT.iron, true); k.pipe([[-.34, .47, 1.90], [-.24, .74, 1.86], [.24, .74, 1.86], [.34, .47, 1.90]], .030, MAT.iron, false, 10, 6);
      for (const x of [.12, .34, .54]) k.thorn([x, .46, 1.93], [x * 1.08, .46, 2.24], .038, MAT.bone, true);
      jerrycan(k, [.76, .66, .04], [0, H, 0], { ...MAT.brass, w: .5 }, false, .85); jerrycan(k, [-.76, .66, .04], [0, H, 0], paint(0x8a2d18, .6, .8), false, .85); k.box(.30, .03, .56, MAT.iron, [.76, .46, .04], undefined, true, .01); k.box(.23, .03, .52, MAT.leather, [.76, .70, .04], undefined, true, .01);
      k.bar([.50, .84, -.02], [.56, 2.36, -.20], .017, MAT.iron, false, 6);
      return {
        noz: [[.26, -2.30], [.48, -2.30]].flatMap(([x, z]) => both({ p: [x + .003, 1.225, z], d: [.10, .72, -.70], r: .074, len: 1.15 })), smoke: [0, 1.1, -1.7],
        flag: { p: [.56, 2.10, -.20], len: .95, h: .48, yaw: -.80 }, plate: { p: [0, .62, -2.146], w: .40, h: .24, r: BACK },
        decals: [], scarves: [{ p: [-.03, 1.13, .18], len: .72, h: .11, yaw: .35 }, { p: [.05, 1.11, .18], len: .5, h: .10, yaw: -.25, phase: 2 }],
      };
    },
  },

  // ------------------------------------------------------------------------------------------------ MOTHER LODE
  // Tanker rig: the biggest thing on the track. Rear read: tall tank end between two stacks, six fat tyres.
  motherlode: {
    soft: 1.2, travel: .12, cam: { dist: 9.4, height: 4.1 },
    wheels: [...pair(.98, 2.02, { R: .52, W: .34, rr: .29, steer: 1, rim: 'truck', tread: 'block' }), ...pair(.92, -1.35, { R: .56, W: .52, rr: .29, rim: 'truck', tread: 'block' }), ...pair(.92, -2.48, { R: .56, W: .52, rr: .29, rim: 'truck', tread: 'block' })],
    build(k, hub, knuckle) {
      const A = paint(0xc98a1e, .50, .62), S = { c: 0xa8a49b, r: .36, m: 1, w: .62 }, T = MAT.team, hz = paint(0x1b1815, .6, .6);
      for (const x of [-.42, .42]) k.box(.14, .24, 5.80, MAT.iron, [x, .70, -.20]); for (const z of [1.2, -.2, -1.9, -3.0]) k.box(.80, .16, .12, MAT.iron, [0, .70, z]);
      // long nose
      const zs = [2.62, 2.54, 2.2, 1.7, 1.32], hw = curve([[2.62, .50], [2.2, .55], [1.32, .62]]), hy = curve([[2.62, 1.50], [2.2, 1.60], [1.32, 1.70]]);
      k.loft(zs.map((z) => ({ z, pts: [[0, .84], [hw(z), .84], [hw(z) + .01, 1.12], [hw(z), hy(z) - .17], [hw(z) * .78, hy(z) - .02], [.10, hy(z) + .02], [0, hy(z) + .06]] })), A, { crease: .5, seamZ: [0, 1, 4], seamP: [1, 3, 5], mats: (i, j) => (j === 5 ? T : j === 0 ? MAT.black : null) });
      k.slats(.03, .34, 1, MAT.void, [.632, 1.22, 1.95]); for (let i = 0; i < 6; i++) k.box(.03, .26, .035, MAT.void, [.60, 1.24, 1.55 + i * .13], [0, .16, 0], true, .006);
      k.box(1.06, .82, .10, MAT.chrome, [0, 1.16, 2.66], undefined, false, .04); k.box(.90, .66, .03, MAT.void, [0, 1.15, 2.71], undefined, false, .01); for (let i = 0; i < 9; i++) k.box(.042, .66, .05, MAT.chrome, [-.40 + i * .10, 1.15, 2.72], undefined, false, .012); k.box(1.10, .05, .13, MAT.chrome, [0, 1.60, 2.66], undefined, false, .015);
      k.thorn([0, 1.62, 2.66], [0, 1.90, 2.60], .035, MAT.brass);
      // cab
      const cab = [[1.32, .90, 1.96], [1.22, .93, 2.0], [.30, .94, 2.0], [.20, .90, 1.96]];
      k.loft(cab.map(([z, x, y]) => ({ z, pts: [[0, .84], [x, .84], [x + .015, 1.30], [x, 1.76], [x - .06, y - .08], [0, y - .06]] })), A, { crease: .5, seamZ: [0, 1, 2, 3], seamP: [1, 3, 4], mats: (i, j) => (j === 0 ? MAT.black : null) });
      k.taper([1.66, .92, 0, 0], [1.50, .72, 0, -.05], .52, MAT.glass, [0, 2.12, .74], undefined, false, .02);
      k.hex([[.80, 1.90, 1.22], [.88, 1.90, 1.22], [.70, 2.42, 1.04], [.78, 2.42, 1.04], [.80, 1.90, 1.30], [.88, 1.90, 1.30], [.70, 2.42, 1.12], [.78, 2.42, 1.12]], A, true, .012); k.hex([[.80, 1.90, .22], [.88, 1.90, .22], [.70, 2.42, .30], [.78, 2.42, .30], [.80, 1.90, .40], [.88, 1.90, .40], [.70, 2.42, .46], [.78, 2.42, .46]], A, true, .012); k.box(.05, .54, .06, A, [0, 2.12, 1.20], [-.33, 0, 0], false, .01);
      k.loft([[1.36, .70, 2.40], [1.20, .78, 2.44], [.40, .80, 2.46], [.22, .74, 2.42]].map(([z, x, y]) => ({ z, pts: [[0, y], [x, y], [x + .03, y + .04], [x - .08, y + .10], [0, y + .13]] })), A, { crease: .5, seamZ: [0, 3], seamP: [1, 4] });
      k.box(1.70, .20, .035, MAT.iron, [0, 2.33, 1.40], [-.5, 0, 0], false, .01); k.slats(1.60, .20, 3, MAT.iron, [0, 1.98, 1.36], [-.3, 0, 0], { t: .02, d: .03 });   // sun visor, stone guard
      for (const x of [.24, .54]) lamp(k, [x, 2.68, 1.16], .095, { mirror: true, shell: MAT.black }); k.box(1.40, .05, .06, MAT.iron, [0, 2.59, 1.10], undefined, false, .01);
      k.box(.04, .30, .20, MAT.chrome, [1.12, 2.02, 1.34], [0, -.2, 0], true, .015); k.bar([.92, 2.16, 1.26], [1.12, 2.10, 1.32], .014, MAT.steel, true); k.bar([.92, 1.80, 1.26], [1.12, 1.92, 1.32], .014, MAT.steel, true);
      k.box(.03, .03, .22, MAT.chrome, [.955, 1.52, .42], undefined, true, .008); k.patch(.36, .26, MAT.rust, [-.952, 1.20, .84], [0, 0, H]); k.patch(.24, .20, paint(0x5d7186, .6, .8), [.952, 1.14, 1.05], [0, 0, -H]);
      driver(k, [.36, 1.52, .62], { wheelZ: .36, coat: MAT.canvas, hat: 'cap', bones: false });

      // the tank: riveted barrel, straps, team band, hazard end cap
      k.lathe([[0, -1.62], [.34, -1.60], [.62, -1.53], [.80, -1.41], [.88, -1.24], [.885, -.62], [.885, 0], [.885, .62], [.88, 1.24], [.80, 1.41], [.62, 1.53], [.34, 1.60], [0, 1.62]], 30, S, [0, 1.76, -1.52], [H, 0, 0], false, { crease: .55 });
      for (const z of [-2.62, -.44]) k.lathe([[.886, -.055], [.93, -.05], [.93, .05], [.886, .055]], 30, MAT.rust, [0, 1.76, z], [H, 0, 0]); k.lathe([[.886, -.17], [.905, -.165], [.905, .165], [.886, .17]], 30, T, [0, 1.76, -1.52], [H, 0, 0]); for (const z of [-1.74, -1.30]) k.lathe([[.886, -.02], [.912, -.018], [.912, .018], [.886, .02]], 30, hz, [0, 1.76, z], [H, 0, 0]);
      k.fine(() => { for (const z of [-2.05, -.95]) for (let i = 0; i < 26; i++) { const a = -.3 + i / 25 * (P + .6); k.lathe([[.016, 0], [.011, .010], [0, .013]], 5, MAT.iron, [Math.cos(a) * .885, 1.76 + Math.sin(a) * .885, z], [0, 0, a - H]); } });
      for (const z of [-2.62, -1.5, -.44]) k.taper([1.06, .16], [1.50, .12], .26, MAT.iron, [0, .93, z], undefined, false, .02);   // saddles
      k.box(.56, .05, 2.50, MAT.iron, [0, 2.665, -1.52], undefined, false, .012); k.rail([[.27, 2.68, -.40], [.27, 2.68, -1.10], [.27, 2.68, -1.72]], MAT.iron, { h: .32, rad: .016 }); k.rail([[-.27, 2.68, -.40], [-.27, 2.68, -1.10], [-.27, 2.68, -1.72], [-.27, 2.68, -2.70]], MAT.iron, { h: .32, rad: .016 });
      k.cyl(.23, .23, .10, 16, MAT.brass, [0, 2.73, -.86]); k.cyl(.17, .17, .06, 14, MAT.steel, [0, 2.80, -.86]); k.ring(.12, .014, T, [0, 2.88, -.86], undefined, false, 12, 5); k.bar([0, 2.8, -.86], [0, 2.88, -.86], .016, MAT.steel);

      // rear: valve plate, ladder, hose reel, pump attendant's step
      k.lathe([[0, 0], [.30, 0], [.32, .015], [.32, .05], [0, .06]], 18, MAT.rust, [0, 1.76, -3.13], [-H, 0, 0]); k.fine(() => { for (let i = 0; i < 10; i++) { const a = i * P / 5; k.nut(.026, .024, MAT.steel, [Math.cos(a) * .265, 1.76 + Math.sin(a) * .265, -3.185], [-H, 0, 0]); } });
      k.ladder([-.52, .92, -3.30], [-.46, 2.56, -3.07], MAT.iron, { w: .30, step: .24 });
      k.on(BONE.LOOSE, () => { k.ring(.20, .036, MAT.rubber, [.52, 1.42, -3.16], [H, 0, 0], false, 16, 6); k.ring(.20, .036, MAT.rubber, [.53, 1.40, -3.22], [H, .1, 0], false, 16, 6); k.pipe([[.72, 1.42, -3.18], [.74, 1.16, -3.20], [.66, 1.02, -3.18]], .034, MAT.rubber, false, 6, 6); k.cyl(.03, .045, .16, 8, MAT.brass, [.64, .97, -3.18], [.2, 0, -.4]); });
      k.bar([.52, 1.62, -3.04], [.52, 1.62, -3.26], .03, MAT.iron); k.loose = [.52, 1.62, -3.16];
      k.box(2.10, .07, .34, MAT.iron, [0, .84, -3.20], undefined, false, .015); k.box(2.10, .20, .04, hz, [0, .74, -3.38], undefined, false, .01); for (let i = 0; i < 6; i++) k.hex([[-.98 + i * .36, .645, -3.408], [-.82 + i * .36, .645, -3.408], [-.86 + i * .36, .835, -3.408], [-.70 + i * .36, .835, -3.408], [-.98 + i * .36, .645, -3.39], [-.82 + i * .36, .645, -3.39], [-.86 + i * .36, .835, -3.39], [-.70 + i * .36, .835, -3.39]], A, false, .004);
      for (const x of [.86, .68]) lamp(k, [x, .98, -3.36], .075, { mirror: true, r: BACK, lens: x > .8 ? MAT.tail : { ...MAT.tail, c: 0xd86a08 }, shell: MAT.black, depth: .08 }); k.box(.42, .20, .10, MAT.iron, [.77, .97, -3.27], undefined, true, .015); k.chain([.98, .78, -3.36], [.40, .62, -3.36], .10, MAT.iron, true);

      // stacks with perforated heat shields
      k.pipe([[.60, .92, .02], [.98, .96, .04], [1.02, 1.30, .02], [1.02, 1.80, .02], [1.02, 2.96, .02]], .088, MAT.chrome, true, 14, 12, { heat: [.30, .05] }); k.pipe([[1.02, 2.70, .02], [1.02, 3.0, .02], [1.05, 3.16, -.07]], .098, MAT.chrome, true, 5, 12, { heat: [.35, .92] }); k.mouth([1.056, 3.18, -.085], [.25, 1, -.55], .10, MAT.steel, true, { heat: .95, seg: 12 });
      k.lathe([[.118, -.50], [.130, -.49], [.130, .49], [.118, .50]], 14, MAT.iron, [1.02, 1.86, .02], undefined, true); k.fine(() => { for (let r = 0; r < 6; r++) for (let i = 0; i < 6; i++) { const a = -1.9 + i * .52 + (r & 1) * .26; k.box(.012, .085, .03, MAT.void, [1.02 + Math.cos(a) * .127, 1.50 + r * .145, .02 + Math.sin(a) * .127], [0, -a, 0], true, .002); } });
      // plough, spikes, lamps, saddle tanks, mudguards
      k.hex([[-1.16, .30, 3.12], [0, .26, 3.46], [-1.05, .98, 2.86], [0, .98, 3.06], [-1.16, .30, 3.20], [0, .26, 3.54], [-1.05, .98, 2.92], [0, .98, 3.12]], MAT.rust, true, .02); k.bar([-1.06, .99, 2.90], [0, .99, 3.10], .045, MAT.iron, true, 7);
      for (const x of [.16, .44, .72, 1.0]) k.thorn([x, .56, 3.36 - x * .29], [x * 1.04, .54, 3.72 - x * .26], .050, MAT.steel, true); k.bar([.42, .72, 2.70], [.50, .62, 3.10], .06, MAT.iron, true, 7); k.patch(.30, .26, paint(0x9a8f4b, .6, .8), [-.56, .66, 3.20], [H + .25, 0, .28]);
      lamp(k, [.80, 1.30, 2.62], .125, { mirror: true, shell: MAT.chrome, guard: true, depth: .18 }); k.bar([.55, 1.20, 2.58], [.80, 1.18, 2.58], .024, MAT.iron, true);
      k.tank(.23, 1.05, { ...MAT.brass, w: .5 }, [1.0, .92, -.32], [H, 0, 0], 16, true, .5); for (const z of [-.62, -.02]) k.lathe([[.231, -.022], [.243, -.022], [.243, .022], [.231, .022]], 16, MAT.iron, [1.0, .92, z], [H, 0, 0], true);
      k.on(hub(0), () => { k.arch([.99, .556, 2.02], .64, .026, .40, .30, 2.7, A, true, { crown: .05, lip: .03, seg: 11 }); k.cyl(.14, .14, .10, 10, MAT.iron, [.78, .556, 2.02], [0, 0, H], true); });
      k.on(BONE.BODY, () => k.link([.40, .60, 2.02], [.80, .556, 2.02], .07, MAT.iron, true, 8), hub(0));
      for (const [i, z] of [[2, -1.35], [4, -2.48]]) { k.on(hub(i), () => { k.bar([-.68, .60, z], [.68, .60, z], .075, MAT.iron, false, 8); k.ball(.19, MAT.iron, [0, .60, z], undefined, false, 12); k.cyl(.09, .09, .10, 10, MAT.steel, [0, .60, z - .18], [H, 0, 0]); }); k.box(.05, .30, .52, MAT.rubber, [.92, .66, z - .72 + (i === 2 ? .15 : .06)], [.1, 0, 0], true, .01); }
      k.box(.56, .025, 2.36, A, [.94, 1.29, -1.90], undefined, true, .01); k.box(.56, .20, .025, A, [.94, 1.20, -.72], [.35, 0, 0], true, .01);   // deck plates over the rear wheels
      // lookout on the tank
      k.box(.36, .05, .34, MAT.iron, [0, 2.78, -2.40], undefined, false, .015); k.box(.36, .34, .05, MAT.iron, [0, 2.96, -2.58], [-.15, 0, 0], false, .015); k.bar([0, 2.66, -2.40], [0, 2.78, -2.40], .05, MAT.steel);
      driver(k, [0, 2.78, -2.40], { hat: 'cap', helm: T, wheelZ: .40, wheelY: .22, tiller: true, coat: paint(0x5c4a36, .9, 0), scale: .98 }); k.bar([0, 2.70, -2.0], [0, 3.0, -2.0], .022, MAT.iron);
      k.bar([-.86, .96, -2.96], [-.98, 3.42, -3.06], .022, MAT.iron, false, 6);
      return {
        noz: both({ p: [1.058, 3.19, -.09], d: [.12, 1, -.48], r: .105, len: 1.6 }), smoke: [0, 1.75, 2.1],
        flag: { p: [-.965, 3.08, -3.05], len: 1.12, h: .58, yaw: .80 }, plate: { p: [0, 1.76, -3.196], w: .46, h: .28, r: BACK },
        decals: [{ p: [.962, 1.30, .76], w: .50, h: .52, r: SIDE(1) }, { p: [-.962, 1.46, .70], w: .40, h: .42, r: SIDE(-1) }],
        scarves: [{ p: [-.03, 3.27, -2.52], len: .75, h: .11, yaw: .3 }, { p: [.05, 3.25, -2.52], len: .55, h: .10, yaw: -.25, phase: 2 }],
      };
    },
  },

  // ------------------------------------------------------------------------------------------------ BLACK LUNG
  // Rat rod: all engine. Rear read: two diverging fans of stacks over an open coffin tub and fat tyres.
  blacklung: {
    soft: .5, travel: .06, cam: { dist: 6.3, height: 2.7 },
    wheels: [...pair(.98, 1.98, { R: .42, W: .16, rr: .30, steer: 1, rim: 'wire', metal: MAT.brass, tread: 'rib' }), ...pair(.92, -1.56, { R: .60, W: .50, rr: .28, rim: 'moon', metal: { ...MAT.steel, w: .7 }, tread: 'chevron', lug: .036 })],
    build(k, hub, knuckle) {
      const A = paint(0x24272c, .74, .82), T = MAT.team, rail = { ...MAT.rust, c: 0x5a2b18 };
      k.pipe([[.34, .60, 2.10], [.36, .52, 1.4], [.37, .52, -.6], [.37, .74, -1.2], [.37, .76, -2.10]], .062, rail, true, 14, 6); for (const z of [1.62, .1, -.72]) k.bar([-.36, .52, z], [.36, .52, z], .045, rail);
      // coffin tub: shoulders wide behind the driver, tapering to the tail
      const cx = curve([[-.30, .40], [-1.05, .56], [-1.42, .53], [-2.02, .34]]), cy = curve([[-.30, 1.10], [-.9, 1.02], [-1.42, 1.16], [-2.02, 1.10]]), zs = [-.30, -.36, -.66, -1.05, -1.40, -1.44, -1.7, -2.0, -2.04], cock = (z) => z < -.32 && z > -1.42;
      k.loft(zs.map((z) => { const x = cx(z), y = cy(z), o = cock(z); return { z, pts: [[0, .50], [x * .80, .50], [x * .96, .62], [x, .86], [x * .97, y - .02], [x * .92, y + .012], [o ? x * .84 : x * .55, o ? y - .01 : y + .05], [o ? x * .76 : x * .2, o ? .66 : y + .085], [0, o ? .64 : y + .09]] }; }), A, { crease: .45, seamZ: [0, 5, 8], seamP: [1, 4, 6], mats: (i, j, z) => (cock(z) && j >= 5 ? MAT.leather : j === 0 ? MAT.black : null) });
      k.taper([.80, .42, 0, 0], [.72, .20, 0, -.04], .34, A, [0, .96, -.12], undefined, false, .05); k.box(.70, .12, .08, MAT.brass, [0, 1.10, -.27], [.3, 0, 0], false, .02); for (const x of [-.22, 0, .22]) k.cyl(.045, .045, .02, 10, MAT.bone, [x, 1.115, -.315], [-H + .3, 0, 0]);
      k.taper([.66, .02], [.56, .02], .20, MAT.glass, [0, 1.24, -.22], [-.42, 0, 0], false, .006); k.pipe([[-.34, 1.12, -.18], [-.30, 1.34, -.28], [.30, 1.34, -.28], [.34, 1.12, -.18]], .015, MAT.brass, false, 12, 5);
      k.box(.56, .52, .12, MAT.leather, [0, 1.16, -1.36], [-.20, 0, 0], false, .05); for (const x of [-.18, 0, .18]) k.box(.012, .50, .125, MAT.black, [x, 1.16, -1.36], [-.20, 0, 0], false, .003);
      k.pipe([[.42, 1.02, -1.52], [.40, 1.52, -1.50], [.22, 1.74, -1.48], [-.22, 1.74, -1.48], [-.40, 1.52, -1.50], [-.42, 1.02, -1.52]], .030, MAT.steel, false, 18, 8); k.bar([.30, 1.66, -1.49], [.30, 1.12, -1.96], .024, MAT.steel, true);   // hoop
      driver(k, [0, .82, -1.12], { wheelZ: .44, coat: MAT.black, hat: 'chrome', helm: MAT.chrome });
      // coal box on the tail, drum tank between the tyres
      k.box(.56, .20, .30, MAT.rust, [0, 1.26, -1.78], undefined, false, .02); for (let i = 0; i < 13; i++) { const a = i * 2.4; k.ball(.055 + (i % 3) * .014, { c: 0x0c0b0b, r: .35, m: 0, w: 0 }, [Math.cos(a) * .19 * Math.sqrt(i / 13), 1.37 + (13 - i) * .006, -1.78 + Math.sin(a) * .10], [i, i * 2, 0], false, 5); }
      k.drum(T, [0, .92, -2.26], [0, 0, H], .215, .98); for (const x of [-.27, .27]) k.lathe([[.226, -.022], [.238, -.022], [.238, .022], [.226, .022]], 16, MAT.iron, [x, .92, -2.26], [0, 0, H]); k.bar([.30, .78, -2.0], [.30, .72, -2.30], .032, MAT.iron, true);

      // engine: 1.3 scale, eight stacks
      let noz; k.on(BONE.ENGINE, () => { noz = v8(k, [0, .80, .98], 1.30, { headers: 'stack', cover: { ...MAT.brass, w: .4 } }); });
      // brass radiator shell with a ram's horns
      k.loft([[1.98, .27, 1.36], [2.02, .32, 1.40], [2.14, .32, 1.40], [2.18, .28, 1.37]].map(([z, x, y]) => ({ z, pts: [[0, .52], [x * .80, .52], [x * .96, .62], [x, 1.02], [x * .92, y - .10], [x * .58, y - .015], [0, y]] })), MAT.brass, { crease: .5 });
      k.box(.46, .64, .03, MAT.void, [0, .93, 2.178], undefined, false, .01); k.slats(.46, .62, 10, MAT.steel, [0, .93, 2.20], undefined, { t: .016, d: .02 }); k.cyl(.05, .05, .06, 10, MAT.brass, [0, 1.43, 2.08]);
      k.ball(.115, MAT.bone, [0, 1.53, 2.07], undefined, false, 10, .95); k.taper([.10, .10], [.17, .14], .19, MAT.bone, [0, 1.44, 2.16], [.5, 0, 0], false, .03); for (const s of [.052]) k.ball(.030, MAT.void, [s, 1.52, 2.165], undefined, true, 6); k.pipe([[.08, 1.57, 2.05], [.24, 1.66, 2.03], [.36, 1.58, 2.10], [.35, 1.44, 2.17], [.26, 1.42, 2.20]], .040, MAT.bone, true, 10, 7, { rad2: .008 });   // cattle skull, curled horns
      lamp(k, [.50, 1.00, 1.98], .125, { mirror: true, shell: MAT.brass, depth: .20 }); k.bar([.28, .86, 1.98], [.50, .86, 1.96], .020, MAT.iron, true);

      // dropped axle, hairpins, back axle
      k.on(hub(0), () => { k.pipe([[.88, .46, 1.98], [.62, .40, 1.98], [0, .38, 1.98], [-.62, .40, 1.98], [-.88, .46, 1.98]], .046, MAT.chrome, false, 14, 8); k.cyl(.13, .13, .03, 14, MAT.steel, [.875, .44, 1.98], [0, 0, H], true); });
      k.on(BONE.BODY, () => { k.link([.38, .50, .62], [.76, .46, 1.96], .022, MAT.steel, true); k.link([.38, .60, .62], [.76, .40, 1.96], .022, MAT.steel, true); k.link([.32, .66, 2.12], [.56, .44, 2.0], .030, MAT.iron, true); }, hub(0));
      k.on(hub(2), () => { k.bar([-.70, .64, -1.56], [.70, .64, -1.56], .070, MAT.iron, false, 8); k.ball(.19, MAT.chrome, [0, .64, -1.56], undefined, false, 14); k.cyl(.17, .17, .035, 14, MAT.steel, [.64, .64, -1.56], [0, 0, H], true); });
      k.on(BONE.BODY, () => { k.link([.38, .54, -.50], [.58, .62, -1.52], .034, MAT.steel, true); k.coil([.46, 1.06, -1.86], [.52, .70, -1.62], .056, .013, 6, MAT.brass, true); k.link([.46, 1.08, -1.86], [.52, .68, -1.62], .020, MAT.steel, true); }, hub(2));
      for (const x of [.30]) lamp(k, [x, .60, -2.40], .058, { mirror: true, r: BACK, lens: MAT.tail, shell: MAT.brass, depth: .10 }); k.bar([-.34, .60, -2.33], [.34, .60, -2.33], .020, MAT.iron); k.bar([.34, .60, -2.33], [.37, .74, -2.08], .020, MAT.iron, true); k.box(.44, .27, .02, MAT.iron, [0, .47, -2.39], undefined, false, .008);
      // miner's lantern swinging from a hook
      k.pipe([[-.40, 1.50, -1.50], [-.52, 1.86, -1.62], [-.64, 1.90, -1.74], [-.66, 1.82, -1.80]], .016, MAT.iron, false, 8, 5); k.loose = [-.66, 1.82, -1.80];
      k.on(BONE.LOOSE, () => { k.bar([-.66, 1.82, -1.80], [-.66, 1.72, -1.80], .008, MAT.iron, false, 4); k.cyl(.062, .045, .05, 10, MAT.brass, [-.66, 1.695, -1.80]); k.cyl(.050, .050, .13, 10, { ...MAT.lamp, c: 0xffb050 }, [-.66, 1.605, -1.80]); k.cyl(.066, .066, .045, 10, MAT.brass, [-.66, 1.53, -1.80]); for (let i = 0; i < 4; i++) { const a = i * H; k.bar([-.66 + Math.cos(a) * .058, 1.69, -1.80 + Math.sin(a) * .058], [-.66 + Math.cos(a) * .058, 1.54, -1.80 + Math.sin(a) * .058], .006, MAT.iron, false, 4); } });
      k.patch(.30, .22, MAT.rust, [.565, .90, -1.05], [0, 0, -H]); k.weld([.55, 1.0, -.7], [.57, .66, -.7], true); k.chain([.34, .56, 2.1], [-.34, .56, 2.1], .12, MAT.iron);
      k.bar([.36, 1.10, -1.98], [.44, 2.34, -2.12], .016, MAT.iron, false, 6);
      return {
        noz, smoke: [0, 1.9, .9], flag: { p: [.436, 2.08, -2.11], len: .95, h: .48, yaw: -.72 }, plate: { p: [0, .47, -2.402], w: .42, h: .25, r: BACK },
        decals: [{ p: [.572, .82, -1.16], w: .26, h: .27, r: SIDE(1) }, { p: [-.572, .82, -1.16], w: .26, h: .27, r: SIDE(-1) }],
        scarves: [{ p: [-.03, 1.33, -1.24], len: .80, h: .11, yaw: .32 }, { p: [.05, 1.31, -1.24], len: .55, h: .10, yaw: -.22, phase: 2 }],
      };
    },
  },

  // ------------------------------------------------------------------------------------------------ WISHBONE
  // Reverse trike: driver out in the wind, one fat paddle tyre, a forked bone arch over his head.
  wishbone: {
    soft: 1.1, travel: .20, cam: { dist: 5.8, height: 2.3 },
    wheels: [...pair(1.18, 1.05, { R: .36, W: .20, rr: .225, steer: 1, rim: 'wire', metal: MAT.steel, tread: 'chevron', lug: .030 }), { x: 0, z: -1.62, side: 1, R: .60, W: .56, rr: .26, rim: 'steel', tread: 'paddle', lug: .075 }],
    build(k, hub, knuckle) {
      const A = paint(0x1f8a90, .42, .50), C = { ...MAT.bone, w: .4 }, T = MAT.team;
      // tube frame
      const cage = [[[.12, .40, 1.62], [.42, .38, .34]], [[.42, .38, .34], [.38, .44, -.62]], [[.38, .44, -.62], [.36, .62, -1.06]], [[.12, .40, 1.62], [.34, .84, .52]], [[.34, .84, .52], [.40, .80, -.34]], [[.40, .80, -.34], [.36, .62, -1.06]], [[.42, .38, .34], [.34, .84, .52]], [[.38, .44, -.62], [.40, .80, -.34]]];
      for (const [a, b] of cage) k.bar(a, b, .034, C, true, 7); for (const [y, z, x] of [[.38, .34, .42], [.44, -.62, .38], [.84, .52, .34], [.62, -1.06, .36]]) k.bar([-x, y, z], [x, y, z], .030, C, false, 7);
      // beak and belly pan
      const bw = curve([[2.02, .05], [1.8, .16], [1.3, .28], [.7, .36], [.4, .38]]), bt = curve([[2.02, .56], [1.7, .70], [1.2, .84], [.7, .93], [.45, .97]]), bb = curve([[2.02, .46], [1.6, .38], [.4, .33]]), zs = [2.02, 1.92, 1.7, 1.4, 1.1, .8, .55, .44];
      k.loft(zs.map((z) => ({ z, pts: [[0, bb(z)], [bw(z) * .8, bb(z)], [bw(z), bb(z) * .6 + bt(z) * .4], [bw(z) * .92, bt(z) - .08], [bw(z) * .45, bt(z) - .012], [0, bt(z) + .01]] })), A, { crease: .5, seamZ: [0, 3, 7], seamP: [1, 3], mats: (i, j) => (j === 0 ? MAT.black : j >= 3 && i >= 1 ? (i & 1 ? T : null) : null) });
      k.taper([.72, 1.10], [.76, 1.06], .05, A, [0, .37, -.12], undefined, false, .015); k.pipe([[-.24, .96, .56], [-.18, 1.18, .46], [.18, 1.18, .46], [.24, .96, .56]], .014, MAT.steel, false, 10, 5); k.taper([.42, .015], [.32, .015], .18, MAT.glass, [0, 1.07, .52], [-.45, 0, 0], false, .005);
      lamp(k, [0, .66, 1.86], .105, { shell: MAT.brass, guard: true, r: [-.05, 0, 0], depth: .16 }); k.pipe([[-.20, .42, 1.86], [-.10, .42, 2.10], [.10, .42, 2.10], [.20, .42, 1.86]], .026, MAT.iron, false, 8, 6);

      // the wishbone: two tapering arms from the hips to a crown over the driver
      k.pipe([[.40, .62, -.98], [.62, 1.00, -.92], [.56, 1.48, -.76], [.22, 1.86, -.60], [0, 1.97, -.55]], .072, C, true, 16, 9, { rad2: .058 }); k.ball(.10, C, [.42, .64, -.98], undefined, true, 10); k.ball(.088, C, [0, 2.0, -.55], [0, 0, 0], false, 10, 1.25);
      for (const t of [[.60, 1.12, -.89], [.47, 1.60, -.72]]) k.ring(.078, .016, MAT.leather, t, [.25, 0, t[1] < 1.3 ? -.05 : .62], true, 10, 5);   // lashings
      k.bar([-.56, 1.42, -.78], [.56, 1.42, -.78], .022, MAT.steel, false, 6);

      driver(k, [0, .60, -.22], { wheelZ: .44, wheelY: .27, hat: 'cap', helm: MAT.leather, coat: paint(0x6d4a2c, .85, .1) });
      k.box(.42, .56, .08, MAT.leather, [0, .90, -.42], [-.22, 0, 0], false, .035); k.box(.40, .16, .40, MAT.leather, [0, .53, -.18], undefined, false, .03);
      k.on(BONE.DRIVER, () => { k.link([.10, .54, -.14], [.20, .66, .24], .07, MAT.canvas, true, 7, .055); k.link([.20, .66, .24], [.16, .46, .62], .055, MAT.canvas, true, 7, .045); k.box(.09, .08, .22, MAT.black, [.16, .44, .68], [-.3, 0, 0], true, .03); }, BONE.BODY);

      // front arms, coilovers over the beak, cycle guards
      k.on(BONE.BODY, () => { k.link([.20, .42, 1.42], [1.06, .38, 1.08], .030, C, true, 7); k.link([.40, .40, .44], [1.06, .38, 1.03], .030, C, true, 7); k.link([.26, .72, 1.28], [1.06, .54, 1.07], .024, C, true); k.link([.34, .80, .60], [1.06, .54, 1.04], .024, C, true); k.coil([.32, .92, .92], [.82, .46, 1.02], .058, .013, 7, T, true); k.link([.30, .95, .92], [.86, .43, 1.02], .021, MAT.brass, true); k.link([.18, .56, 1.20], [1.06, .46, 1.16], .014, MAT.steel, true, 5); }, hub(0));
      k.on(knuckle(0), () => { k.bar([1.06, .36, 1.05], [1.06, .56, 1.05], .036, MAT.iron, true); k.cyl(.10, .10, .025, 14, MAT.steel, [1.09, .39, 1.05], [0, 0, H], true); k.arch([1.18, .39, 1.05], .435, .018, .21, .35, 2.5, A, true, { crown: .022, lip: .015, seg: 9 }); k.bar([1.08, .42, 1.05], [1.10, .83, 1.05], .012, MAT.steel, true); });
      // swingarm, chain, mudguard
      k.on(BONE.BODY, () => { k.link([.34, .50, -.92], [.36, .67, -1.60], .050, MAT.steel, true, 8); k.link([.34, .64, -.96], [.36, .69, -1.60], .030, MAT.steel, true); k.coil([.30, 1.10, -.96], [.36, .74, -1.44], .062, .014, 7, MAT.brass, true); k.link([.30, 1.13, -.94], [.36, .72, -1.46], .024, MAT.steel, true); k.bar([-.32, 1.12, -.94], [.32, 1.12, -.94], .024, C); }, hub(2));
      k.on(hub(2), () => { k.cyl(.055, .055, .84, 10, MAT.iron, [0, .675, -1.62], [0, 0, H]); k.cyl(.17, .17, .02, 18, MAT.brass, [.33, .675, -1.62], [0, 0, H]); k.cyl(.15, .15, .02, 18, MAT.steel, [-.33, .675, -1.62], [0, 0, H]); k.arch([0, .675, -1.62], .715, .024, .56, 1.05, 2.85, A, false, { crown: .05, lip: .03, seg: 10 }); k.bar([.36, .68, -1.62], [.27, 1.40, -1.66], .017, MAT.steel, true); k.bar([.36, .68, -1.62], [.27, .98, -2.27], .017, MAT.steel, true); k.box(.44, .27, .02, MAT.iron, [0, 1.09, -2.32], [.35, 0, 0], false, .008); for (const x of [.27]) lamp(k, [x, 1.08, -2.31], .055, { mirror: true, r: [.35, P, 0], lens: MAT.tail, shell: MAT.brass, depth: .07 }); });

      // big air-cooled twin behind the seat
      k.on(BONE.ENGINE, () => {
        k.box(.34, .26, .36, MAT.steel, [0, .58, -.76], undefined, false, .06); k.cyl(.13, .13, .40, 14, MAT.steel, [0, .56, -.76], [0, 0, H]);
        for (const s of [-1, 1]) { const t = s * .62, ax = [Math.sin(s * .62), Math.cos(t)]; for (let i = 0; i < 7; i++) { const q = .12 + i * .042; k.cyl(.120 - i * .003, .120 - i * .003, .017, 12, MAT.iron, [ax[0] * q, .66 + ax[1] * q, -.80], [0, 0, -t]); } k.cyl(.075, .075, .40, 10, MAT.steel, [ax[0] * .26, .66 + ax[1] * .26, -.80], [0, 0, -t]); k.box(.17, .07, .19, MAT.brass, [ax[0] * .44, .66 + ax[1] * .44, -.80], [0, 0, -t], false, .025); }
        k.cyl(.075, .06, .12, 12, MAT.chrome, [0, .98, -.70], [.5, 0, 0]);
        k.pipe([[.30, .86, -.80], [.46, .84, -.86], [.52, .72, -1.10], [.50, .86, -1.60], [.47, 1.08, -2.02]], .046, MAT.chrome, true, 16, 9, { heat: [.60, .08] }); k.pipe([[.49, .97, -1.80], [.47, 1.08, -2.02], [.46, 1.18, -2.20]], .052, MAT.chrome, true, 4, 10, { heat: [.1, .88], rad2: .070 }); k.mouth([.46, 1.19, -2.215], [0, .45, -1], .072, MAT.steel, true, { heat: .95 });
      });
      k.tank(.125, .66, { ...T, w: .5 }, [.53, .58, -.16], [H, 0, 0], 14, true, .6); for (const z of [-.34, .02]) k.lathe([[.126, -.015], [.135, -.015], [.135, .015], [.126, .015]], 14, MAT.leather, [.53, .58, z], [H, 0, 0], true); k.cyl(.03, .03, .04, 8, MAT.brass, [.53, .715, -.02], undefined, true);
      k.box(.36, .16, .16, MAT.canvas, [0, 1.24, -.86], [0, 0, .06], false, .06); k.box(.02, .175, .175, MAT.leather, [.10, 1.245, -.86], [0, 0, .06], true, .005);   // bedroll
      k.bar([0, 2.04, -.55], [.02, 3.02, -.74], .016, MAT.iron, false, 6);
      return {
        noz: both({ p: [.46, 1.195, -2.23], d: [.03, .42, -1], r: .066, len: 1.25 }), smoke: [0, 1.1, -.8],
        flag: { p: [.017, 2.70, -.68], len: .98, h: .50, yaw: .72 }, plate: { p: [0, 1.095, -2.337], w: .40, h: .24, r: [.35, P, 0], hub: 2 },
        decals: [], scarves: [{ p: [-.03, 1.13, -.34], len: .95, h: .12, yaw: .38 }, { p: [.05, 1.11, -.34], len: .70, h: .10, yaw: -.30, phase: 2 }],
      };
    },
  },

  // ------------------------------------------------------------------------------------------------ OXCART
  // Lifted hauler with a plank bed. Rear read: a tall H of tractor tyres, daylight underneath, cargo above.
  oxcart: {
    soft: 1.6, travel: .28, cam: { dist: 8.0, height: 3.7 },
    wheels: [...pair(1.12, 1.72, { R: .76, W: .56, rr: .35, steer: 1, rim: 'truck', tread: 'tractor', accent: MAT.rust }), ...pair(1.12, -1.52, { R: .76, W: .56, rr: .35, rim: 'truck', tread: 'tractor', accent: MAT.rust })],
    build(k, hub, knuckle) {
      const A = paint(0x7690a6, .54, .68), R = MAT.rust, W = MAT.wood, W2 = { ...MAT.wood, c: 0x6f5a42 }, T = MAT.team;
      for (const x of [-.40, .40]) k.box(.15, .22, 4.05, MAT.iron, [x, 1.20, -.02]); for (const z of [1.9, .7, -.6, -1.95]) k.box(.72, .14, .12, MAT.iron, [0, 1.20, z]);
      // snub nose
      const nx = curve([[2.02, .48], [1.7, .60], [.86, .70]]), ny = curve([[2.02, 1.72], [1.6, 1.92], [.86, 2.02]]);
      k.loft([2.02, 1.94, 1.6, 1.2, .86].map((z) => ({ z, pts: [[0, 1.28], [nx(z), 1.28], [nx(z) + .02, 1.50], [nx(z) - .02, ny(z) - .14], [nx(z) * .66, ny(z)], [0, ny(z) + .03]] })), A, { crease: .4, seamZ: [0, 1, 4], seamP: [1, 3, 4], mats: (i, j) => (j === 0 ? MAT.black : null) });
      k.box(.80, .30, .05, MAT.void, [0, 1.50, 2.015], undefined, false, .01); k.slats(.80, .34, 6, MAT.iron, [0, 1.50, 2.045], undefined, { dir: 'v', t: .045, d: .05 }); for (let i = 0; i < 4; i++) k.box(.02, .20, .04, MAT.void, [.655 + i * -.010, 1.66, 1.10 + i * .11], [0, -.14, 0], true, .004);
      k.on(BONE.ENGINE, () => { k.cyl(.10, .10, .26, 12, MAT.black, [.20, 2.10, 1.34]); k.cyl(.16, .16, .10, 14, MAT.chrome, [.20, 2.26, 1.34]); k.cyl(.17, .15, .03, 14, MAT.brass, [.20, 2.325, 1.34]); });
      // open cab: armoured cowl, posts, flat slab roof, driver up on a bench
      k.loft([[.92, .72, 2.02], [.84, .78, 2.05], [.10, .80, 1.98], [-.26, .80, 1.94], [-.32, .76, 1.92]].map(([z, x, y], i) => ({ z, pts: [[0, 1.30], [x, 1.30], [x + .015, 1.60], [x, y], [x - .05, y + .01], [i > 1 ? x - .08 : x * .5, i > 1 ? 1.50 : y + .02], [0, i > 1 ? 1.48 : y + .02]] })), A, { crease: .4, seamZ: [0, 1, 4], seamP: [1, 3, 4], mats: (i, j) => (j === 0 || (i >= 1 && j >= 4) ? MAT.black : null) });
      k.hex([[.66, 2.02, .72], [.74, 2.02, .72], [.62, 2.72, .54], [.70, 2.72, .54], [.66, 2.02, .80], [.74, 2.02, .80], [.62, 2.72, .62], [.70, 2.72, .62]], MAT.iron, true, .012); k.box(.07, .86, .07, MAT.iron, [.70, 2.32, -.26], [.03, 0, 0], true, .012);
      k.taper([1.60, 1.22, 0, 0], [1.50, 1.10, 0, 0], .07, A, [0, 2.76, .16], [-.03, 0, 0], false, .02); k.box(.34, .012, 1.14, T, [0, 2.80, .16], [-.03, 0, 0], false, .004); k.bolts([[.66, 2.79, .60], [.66, 2.80, .16], [.66, 2.81, -.30]], 'y', MAT.steel, .022, true);
      k.box(1.36, .26, .03, A, [0, 2.50, .66], [-.30, 0, 0], false, .01); k.box(1.02, .09, .04, MAT.void, [0, 2.49, .672], [-.30, 0, 0], false, .006); k.box(1.30, .20, .03, R, [0, 2.17, .74], [-.25, 0, 0], false, .01); k.weld([-.62, 2.075, .775], [.62, 2.075, .775]);
      driver(k, [.0, 1.78, -.02], { hat: 'brim', helm: MAT.leather, tiller: true, wheelZ: .42, wheelY: .22, coat: MAT.canvas, scale: 1.04 }); k.bar([0, 1.60, .46], [0, 2.01, .42], .030, MAT.iron); k.box(1.30, .08, .36, W, [0, 1.76, -.04], undefined, false, .02); k.box(1.30, .30, .06, W2, [0, 1.98, -.24], [-.12, 0, 0], false, .02);

      // bed: planks and one replaced steel side
      k.box(1.56, .10, 1.92, MAT.iron, [0, 1.38, -1.26]); for (let i = 0; i < 5; i++) k.box(.29, .04, 1.90, i & 1 ? W2 : W, [-.60 + i * .30, 1.45, -1.26], undefined, false, .008);
      for (const s of [-1, 1]) for (let r = 0; r < 3; r++) { const steel = s < 0 && r === 1; k.box(.045, .185, steel ? 1.88 : 1.94 - r * .02, steel ? R : (r + (s > 0 ? 1 : 0)) & 1 ? W2 : W, [s * (.80 + r * .012), 1.56 + r * .205, -1.26 + (r === 2 ? .03 * s : 0)], [r === 2 ? .012 * s : 0, 0, -.06 * s], false, .01); }
      for (const z of [-.38, -1.02, -1.62, -2.16]) { k.box(.05, .74, .09, MAT.iron, [.845, 1.74, z], [0, 0, -.06], true, .01); k.bolts([[.872, 1.56, z], [.885, 1.76, z], [.897, 1.97, z]], 'x', MAT.steel, .018, true); }
      k.box(1.50, .20, .045, W, [0, 1.56, -2.21], undefined, false, .01); k.box(1.50, .20, .045, W2, [0, 1.77, -2.22], [0, 0, .008], false, .01); k.box(.09, .50, .05, MAT.iron, [.52, 1.66, -2.25], undefined, true, .01); k.bolts([[.52, 1.56, -2.275], [.52, 1.77, -2.275]], '-z', MAT.steel, .02, true);
      k.chain([.72, 1.92, -2.22], [.18, 1.88, -2.24], .10, MAT.iron, true);
      // cargo
      k.drum(T, [.42, 1.90, -.78], undefined, .29, .86); k.drum(paint(0xb5562a, .55, .85), [-.40, 1.90, -.74], [0, .7, 0], .29, .86); k.drum(paint(0x2f5d62, .55, .8), [.40, 1.76, -1.46], [0, 1.1, 0], .28, .58);
      k.on(BONE.LOOSE, () => { k.box(.52, .34, .46, MAT.canvas, [-.40, 1.66, -1.42], [0, .25, .05], false, .12); k.box(.44, .28, .40, { ...MAT.canvas, c: 0x6e6448 }, [-.38, 1.93, -1.44], [.05, -.3, -.08], false, .11); }); k.loose = [-.40, 1.46, -1.42];
      jerrycan(k, [-.10, 1.72, -1.98], [0, .1, 0], paint(0x8a2d18, .6, .8), false, 1); jerrycan(k, [.32, 1.72, -1.98], [0, -.06, 0], paint(0x4c5a34, .6, .8), false, 1); k.pipe([[-.80, 2.12, -1.0], [-.40, 2.36, -.98], [.42, 2.38, -.98], [.82, 2.12, -1.0]], .014, MAT.canvas, false, 14, 5); k.pipe([[-.80, 2.12, -1.5], [-.38, 2.14, -1.48], [.40, 2.08, -1.48], [.82, 2.12, -1.5]], .014, MAT.canvas, false, 12, 5);
      k.bar([.92, 1.52, -.6], [.98, 1.52, -1.9], .022, W2, false, 6); k.taper([.20, .02], [.16, .02], .26, MAT.steel, [.985, 1.52, -2.02], [H, 0, H], false, .006);   // shovel

      // running gear: solid axles on coils with long links, all visible under the body
      for (const [i, z] of [[0, 1.72], [2, -1.52]]) {
        k.on(hub(i), () => { k.bar([-.92, .815, z], [.92, .815, z], .085, MAT.iron, false, 9); k.ball(.215, MAT.iron, [.10, .815, z], undefined, false, 14); k.cyl(.17, .17, .05, 12, T, [.10, .815, z - Math.sign(z) * -.20], [H, 0, 0]); k.fine(() => { for (let q = 0; q < 8; q++) k.nut(.018, .02, MAT.steel, [.10 + Math.cos(q * P / 4) * .145, .815 + Math.sin(q * P / 4) * .145, z + Math.sign(z) * .225], [Math.sign(z) * H, 0, 0]); }); k.cyl(.18, .18, .06, 12, MAT.iron, [.86, .815, z], [0, 0, H], true); });
        k.on(BONE.BODY, () => { k.coil([.44, 1.36, z], [.60, .90, z], .092, .021, 6, i ? T : MAT.brass, true); k.link([.44, 1.40, z], [.60, .86, z], .036, MAT.steel, true, 7); k.link([.38, 1.14, z * .30], [.64, .76, z - .04 * Math.sign(z)], .038, MAT.steel, true, 7); k.link([.20, 1.18, z * .42], [.16, .98, z], .030, MAT.steel, true, 6); k.link([.36, 1.28, z + .20], [.74, .92, z + .14], .024, MAT.brass, true, 6); }, hub(i));
      }
      k.bar([.10, .92, 1.52], [.06, 1.14, .30], .042, MAT.steel, false, 7); k.box(.34, .24, .44, MAT.iron, [.04, 1.12, .10], undefined, false, .04); k.bar([.06, 1.12, -.10], [.10, .88, -1.32], .042, MAT.steel, false, 7);

      // ram: a timber yoke shod in steel
      k.box(2.0, .24, .20, W, [0, 1.26, 2.24], undefined, false, .035); for (const x of [.32, .92]) k.box(.09, .28, .24, MAT.iron, [x, 1.26, 2.24], undefined, true, .015); k.box(2.06, .06, .10, MAT.iron, [0, 1.40, 2.24], undefined, false, .012); k.bar([.40, 1.10, 1.96], [.42, 1.24, 2.20], .05, MAT.iron, true);
      for (const x of [.14, .52, .76]) k.thorn([x, 1.26, 2.33], [x * 1.03, 1.24, 2.64], .048, MAT.steel, true); k.pipe([[1.0, 1.30, 2.24], [1.24, 1.42, 2.30], [1.30, 1.64, 2.42]], .060, MAT.bone, true, 8, 8, { rad2: .010 });   // ox horns on the beam ends
      lamp(k, [.62, 1.62, 2.0], .115, { mirror: true, shell: MAT.steel, guard: true }); for (const x of [.22, .58]) lamp(k, [x, 2.90, .66], .095, { mirror: true, shell: MAT.black }); k.bar([-.72, 2.82, .60], [.72, 2.82, .60], .024, MAT.iron);
      // stacks between cab and bed
      k.pipe([[.58, 1.50, 1.0], [.92, 1.56, .60], [.96, 1.80, -.20], [.96, 2.20, -.34], [.96, 2.74, -.36]], .066, MAT.chrome, true, 16, 10, { heat: [.45, .10] }); k.pipe([[.96, 2.62, -.36], [.96, 2.84, -.36], [.98, 2.98, -.44]], .074, MAT.chrome, true, 5, 10, { heat: [.4, .92] }); k.mouth([.984, 3.0, -.455], [.2, 1, -.7], .078, MAT.steel, true, { heat: .95 }); k.lathe([[.088, -.20], [.098, -.19], [.098, .19], [.088, .20]], 12, MAT.iron, [.96, 2.30, -.35], undefined, true);
      // tail, steps
      k.box(1.70, .16, .10, MAT.iron, [0, 1.36, -2.26], undefined, false, .02); lamp(k, [.72, 1.36, -2.32], .068, { mirror: true, r: BACK, lens: MAT.tail, shell: MAT.black, depth: .06 }); k.box(.46, .28, .02, MAT.iron, [0, 1.36, -2.33], undefined, false, .008); k.box(.42, .05, .22, MAT.iron, [.74, 1.02, .30], undefined, true, .01); k.bar([.58, 1.04, .30], [.44, 1.24, .30], .022, MAT.iron, true);
      k.patch(.34, .28, paint(0x8a5f3a, .6, .85), [.812, 1.74, .34], [0, 0, -H]); k.patch(.26, .26, R, [-.40, 1.985, 1.18], [.12, .1, .06]);
      k.bar([-.84, 1.50, -2.18], [-.92, 3.30, -2.30], .021, MAT.iron, false, 6);
      return {
        noz: both({ p: [.986, 3.01, -.465], d: [.14, 1, -.62], r: .082, len: 1.3 }), smoke: [.2, 2.3, 1.3],
        flag: { p: [-.912, 3.0, -2.28], len: 1.05, h: .54, yaw: .78 }, plate: { p: [0, 1.36, -2.342], w: .44, h: .26, r: BACK },
        decals: [{ p: [.820, 1.66, -.02], w: .34, h: .35, r: SIDE(1) }, { p: [-.820, 1.66, .20], w: .38, h: .39, r: SIDE(-1) }],
        scarves: [{ p: [-.03, 2.30, -.15], len: .70, h: .11, yaw: .3 }, { p: [.05, 2.28, -.15], len: .52, h: .10, yaw: -.25, phase: 2 }],
      };
    },
  },
};

/**
 * Weld one car. Returns { kit, spec, wheels, rig } where wheels carry their hub height, ready for build({ skinned: true }).
 * Zone builders: `assemble('kingsnake').kit.build()` is a finished wreck body for static props.
 */
export function assemble(id) {
  const def = MODELS[id], n = def.wheels.length, wheels = def.wheels.map((w) => ({ ...w, y: w.R + (w.lug ?? { chevron: .042, tractor: .075, paddle: .085, block: .036, rib: .018 }[w.tread || 'chevron']) * .92 }));
  const partner = (i) => { const w = def.wheels[i], j = def.wheels.findIndex((o) => o.z === w.z && o.x === -w.x); return j < 0 ? i : j; };
  const kit = new Kit({ mirrorBone: (b) => { const i = b - BONE.HUB; return i < 0 ? b : BONE.HUB + Math.floor(i / n) * n + partner(i % n); } });
  const spec = def.build(kit, (i) => BONE.HUB + i, (i) => BONE.HUB + n + i);
  wheels.forEach((w, i) => kit.on(BONE.HUB + 2 * n + i, () => wheel(kit, w)));
  return { kit, spec, wheels, rig: kit.rig, loose: kit.loose || [0, 1, 0], def };
}
