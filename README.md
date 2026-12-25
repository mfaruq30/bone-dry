# BONE DRY

A wasteland kart race for 1 to 4 players on one laptop. Boost is fast, and it drinks your tank. Stop too often and the careful driver wins.

**[Play it in your browser](https://mfaruq30.github.io/bone-dry/)** (computer with a keyboard or gamepad) · **[Download for Windows](https://github.com/mfaruq30/bone-dry/releases/latest)** (adds phones as controllers)

![Four players on the salt flat](docs/media/four-players.png)

## Play

Double-click **`Play BONE DRY.bat`**, or run:

```powershell
npm start
```

The game opens at `http://localhost:8377`. Pick a car, press ready, go. It needs [Node.js](https://nodejs.org) 20 or newer and Chrome or Edge.

**Phones:** scan the QR code in the garage. The phone becomes a steering wheel. It must be on the same Wi-Fi as the laptop. Keep the black window open while you play.

## Controls

| | Left keyboard | Right keyboard | Gamepad | Phone |
|---|---|---|---|---|
| Steer | A D | ← → | Left stick | Left thumb |
| Gas | W | ↑ | RT | Automatic |
| Brake, reverse | S | ↓ | LT | BRAKE |
| Boost | Space | Enter | A | BOOST |
| Drift | F | / | RB | BRAKE while turning |
| Use item | G | . | X | Item button |
| Look back | Q | , | Y | BACK |
| Put me back on the road | R | Backspace | Back | RESET |
| Pause | Esc | Esc | Start | Wrench |

## How to win

- **Boost burns fuel, and burns faster the longer you hold it.** Short taps out of slow corners pay off. Holding it down does not.
- **Fuel stops:** four stations per lap, always on your left. Drive in, brake beside a pump, leave whenever you like. The gauge has two marks: what you need for the next pump, and what you need to reach the flag.
- **Drift** through long corners. Let go for a free push that costs no fuel.
- **Fight dirty.** Ram a rival from behind or the side and they lose speed and grip; boost or a heavy car can spin them. Everyone starts with a can of oil: use it to throw it at the rival ahead, or hold look back while using it to drop it behind you. Crates give more.
- **Bots:** three rivals join by default. Change **Rivals** in the garage.
- **Follow closely** behind somebody: you burn 35 % less.
- **Mud and water** slow you down. Heavy cars mind less. The swamp has a dry line.
- **Ramps:** press drift as you leave the lip for a trick, and land it for a free push.
- **An empty tank** does not end your race. You limp to the next pump.

| Car | What it is good at | Tank |
|---|---|---|
| Kingsnake | Everything, a little | 60 L |
| Thornback | Grip and mud | 45 L |
| Mother Lode | Huge tank, heavy, slow to get going | 130 L |
| Black Lung | Fastest boost, always thirsty | 55 L |
| Wishbone | Light, nimble, sips fuel | 30 L |
| Oxcart | Drives over mud as if it were road | 90 L |

## If a phone does not connect

1. Same Wi-Fi? Not mobile data, not a guest network.
2. Run `node tools/phone-check.mjs`. It looks at the network and the firewall, changes nothing, and says what to do.
3. Campus and guest Wi-Fi often block phones from reaching laptops. Turn on **Settings > Network & internet > Mobile hotspot** on the laptop, let the phones join that, and scan again.

## If it runs slowly

- Lower **Picture** in the garage.
- If the computer has a second, faster graphics chip, make sure the browser uses it (on Windows: Settings > System > Display > Graphics).

## For developers

Plain JavaScript modules, [three.js](https://threejs.org) and [ws](https://github.com/websockets/ws). No build step. The scenery, cars, sounds and music are made in code; a few surface textures are CC0 photos.

| Folder | What is in it |
|---|---|
| `public/js/sim` | The race itself: track, terrain, driving, fuel, AI, items, hazards. No graphics, runs in Node |
| `public/js/render` | Engine: split screen, shadows, water, dust, bloom, ACES |
| `public/js/world`, `public/js/cars` | Everything you see |
| `public/js/ui`, `input`, `audio` | Menus, HUD, controls, sound |
| `public/pad.html`, `public/js/pad` | The phone controller |
| `server` | Serves the game and relays the phones |
| `docs/CONTRACT.md`, `docs/ZONES.md` | How the parts fit together |

```powershell
npm test
```

| Tool | Use |
|---|---|
| `node tools/e2e.mjs` | Plays a whole evening by itself: garage, phones, race, results |
| `node tools/race-sim.mjs` | Runs many races without graphics, for balancing cars and fuel |
| `node tools/tour.mjs` | A lap in pictures |
| `node tools/fake-phone.mjs --n 3` | Pretend phones |
| `node tools/build-web.mjs` | Builds the browser version into `dist-web/` |

## License

The code is [MIT](LICENSE): use it, change it, share it, and keep the notice.

Not covered by it: the fonts in `public/fonts` keep their own OFL licence, and the textures are CC0 ([public/assets/CREDITS.md](public/assets/CREDITS.md)).
