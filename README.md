# Panzerfront 1944

A tank game rebuilt from `original_gemini.html`, a single-tank box-model demo. Open **`Panzerfront.html`**, or run **`Play Panzerfront.cmd`** to start it in an Edge window on the NVIDIA GPU. It runs offline because three.js is inlined into the file.

## Vehicles (11)
**Germany:** Pz III J, Pz IV H, Panther G, Tiger I, Jagdpanther, Tiger II.
**Soviet Union:** T-34-85, SU-100, IS-2.
**United States:** M4A3E8.
**United Kingdom:** Sherman Firefly.

Each tank uses its published mass, horsepower, top speed, armour thickness and slope, gun, muzzle velocity, and penetration at 100 m and 1000 m (see `src/data.js`). The models are built procedurally from real dimensions in `src/tankmodel.js`:
- **Hulls** are extruded from side profiles.
- **Turrets** are lofted (welded or cast).
- **Running gear** is per-type: interleaved, Christie, HVSS, VVSS or leaf-spring bogies.
- **Tracks** are generated around the wheels and animated as they move.
- **Details:** camouflage schemes and markings.

## Gameplay
- **Ballistics:** shells fly at their real muzzle velocity and drop under gravity.
- **Armour:** the convex armour volumes are the same shapes that are drawn. A hit's effective thickness comes from the impact angle on the actual plate, including normalisation, ricochet and overmatch. Spaced skirts and track blocks add protection.
- **Damage:** a penetration can damage the engine, transmission, tracks, gun, turret ring or ammo rack, or start a fire. Ammo racks can detonate.
- **Gunnery:** aim dispersion grows while moving or traversing. The gun marker is coloured by penetration chance, and each nation has its own gunner sight.
- **Spotting:** view range, camouflage and foliage decide what you can see, and firing reveals you. Smoke screens block sight lines.
- **AI crews:** they angle their hulls, pick weak spots using the same armour model as the player, lead moving targets, and choose ammunition.

**Modes:**
- **Frontline:** 5v5, 7v7 or 10v10, with three capture points, tickets and respawns where you can switch tanks.
- **Last Stand:** survive waves.
- **Proving Ground:** place any tank at any range and angle; hits are logged with penetration vs effective armour.

The map covers 3.2 km, with 2.2 km playable. It has three villages, a church hill, a railway embankment, roads, fields, forests you can knock down and houses that collapse.

Phones (iOS Safari and Android Chrome) get on-screen driving, aim, fire and sight controls, plus a hangar and HUD laid out for landscape play. Desktop mouse and keyboard stay the default.

## Difficulty & aim assist
Recruit / Regular / Veteran (`PZ.DIFF` in `src/data.js`) scale your dispersion, aim time, reload and damage taken, set the aim-assist snap radius and auto-lead, and set enemy crew skill (team-mates stay steady). **E** locks the target nearest the crosshair. In Frontline you can redeploy at any village your side holds that isn't under attack; AI reinforcements do the same.

## Balance & driving
Frontline teams are filled to equal total combat value (`PZ.COST` in `src/data.js`), with at most two Tiger I/Jagdpanther/Tiger II per side. Tickets lost per death scale with that value. Calibrate with `node tools/sim.mjs <tankIds> <matchesPerTank> [maxSeconds] [difficulty]`, which plays fast AI-vs-AI matches and reports results by side. Driving defaults to cruise control: W/S step the throttle (REV … FULL) and X stops. The hangar option **Driving → Hold W** restores the old press-and-hold driving.

## Atlas (maps) and battlefield props
The four maps live in `src/maps.js`. Each one defines its layout, terrain, palette, vegetation, houses, battle damage and per-map balance (`axisValue`):
- **Kilian Valley:** Rhineland, autumn 1944.
- **Prokhorovka:** steppe, July 1943.
- **Breslau:** city siege, spring 1945.
- **Ardennes:** snow and forest, December 1944.

Pick a map in the hangar's Battlefield card, which opens the atlas.

**Battlefield props:**
- Ruins, apartment blocks, factory, chimney, hedgehogs, dragon's teeth, sandbags, wire, truck and AT-gun wrecks, rubble and shattered trees are modelled in Blender by `blender/war_props.py`. Booleans with the cutter material transferred show brick in the blast holes.
- Rebuild the props with `blender -b --factory-startup --python-exit-code 1 --python blender/war_props.py -- --out ../assets/props.glb`, then embed them with `node tools/embed_props.mjs`.
- `src/props.js` parses the GLB, applies triplanar materials (with snow), instances the props and gives them colliders.
- Craters and trenches are carved into the heightfield and dressed with decals. Burnt-out tanks at the wreck sites are real dead vehicles: they block movement and stop shells.

`tools/sim.mjs` takes a fifth argument, the map id.

## Development
- `index.html` loads `src/*.js` directly.
- `node tools/build.mjs` builds the single-file version.
- Add `?touch=1` to force the phone controls on a desktop browser.
- `node tools/play.mjs <frontline|survival|range> <tankId> <seconds> <outPrefix> [js]` runs a headless Edge test and reports fps, state, kills and a per-tank roster.
- `tools/viewer.html?ids=tiger1,panther` is a static model viewer.
