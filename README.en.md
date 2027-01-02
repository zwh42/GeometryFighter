# 新星裂隙

[Support](https://beyondthisday.cc/en/nova-rift/support/) · [Privacy](https://beyondthisday.cc/en/nova-rift/privacy/)

[简体中文](README.md) · **English**

新星裂隙 is a portrait arcade shooter for WeChat and TapTap. Steer with one thumb while the ship tracks nearby threats. Boss Expedition is the only game mode in 4.3.0. The browser, TapTap, Xiaohongshu and WeChat builds use Simplified Chinese. [Design and playtest notes](docs/research/expedition-3.6.md)

Fly a twin-engine jet over a harbor and you might spot a lone pixel insect among the enemy planes. Shoot down a pencil-drawn airship and the sea turns to paper as your jet sprouts a propeller. The game uses TypeScript, a custom WebGL 1 renderer, offscreen Canvas text, and Web Audio. See the [expedition guide](docs/endless.md) for current rules and the [3.1.1 design document](docs/game-design.md) for earlier balance values.

## Play on WeChat

Scan the mini-game code below with WeChat to open **新星裂隙**.

<img src="docs/screenshots/wechat/minigame-code.png" width="180" alt="WeChat mini-game code for 新星裂隙">

## Pixel art preview

Open either image for a closer look at the local development build. The lighting comparisons use the same camera and projectile positions in both frames. Local lights are disabled in the reference frames for testing only.

| All 18 sectors | Hangar and combat lighting |
| :---: | :---: |
| <a href="docs/screenshots/pixel/sectors.webp"><img src="docs/screenshots/pixel/sectors.webp" width="410" alt="Battle scenes and the player ship in each sector"></a> | <a href="docs/screenshots/pixel/refit-and-lighting.webp"><img src="docs/screenshots/pixel/refit-and-lighting.webp" width="328" alt="Refit cards, friendly missiles, enemy rockets, cast shadows and a boss explosion frame by frame"></a> |

The [combat guide](docs/endless.md#弹幕与操控) lists 20 changes to movement, weapon handling and feedback. These frames show homing missiles, a locked beam, a spiral volley, a pulse and a last-second save.

[![Five combat frames showing how the fighter responds to incoming fire](docs/screenshots/pixel/barrage.webp)](docs/screenshots/pixel/barrage.webp)

## WeChat simulator screenshots (3.0)

These frames were captured from the 3.0 development build in the WeChat DevTools iPhone 12/13 (Pro) simulator and exported at **1170 × 2532**. Click any image to view it at full size.

| Enemy waves | Ship refit | Boss fight | Boss salvage |
| :---: | :---: | :---: | :---: |
| <a href="docs/screenshots/wechat/01-combat.webp"><img src="docs/screenshots/wechat/01-combat.webp" width="200" alt="Combat with the hull bar and refit salvage counter visible"></a> | <a href="docs/screenshots/wechat/02-refit.webp"><img src="docs/screenshots/wechat/02-refit.webp" width="200" alt="First refit, choosing between the Lancer and Shearwing airframes"></a> | <a href="docs/screenshots/wechat/03-boss.webp"><img src="docs/screenshots/wechat/03-boss.webp" width="200" alt="A boss launches an area attack and projectile barrage"></a> | <a href="docs/screenshots/wechat/04-boss-salvage.webp"><img src="docs/screenshots/wechat/04-boss-salvage.webp" width="200" alt="Salvage scatters from the destroyed boss during the victory effects"></a> |

## Boss Expedition and controls

- **Boss Expedition (首领远征)** starts automatically. Collect fragments at full hull to pay for three refits costing **8, 32, and 64** fragments. Unspent fragments carry over. You can refit once per sector, outside boss encounters and their warnings. After choosing a route, you have at least five seconds of flight before another refit.
- **First refit.** Before you fit an airframe, your pickup radius while moving gradually doubles between 8 and 18 seconds into the run. Choose one of two airframes. Lancer pierces enemy ranks with sustained aim, Shearwing fires from both wings during a strafe, and Wayfarer sends out a pod that fires when you circle back to it. Every refit raises the main gun by one tier. Drag again or press a movement key to resume combat. [Ship build design history](docs/roguelite-airframe-plan-2026-12-09.md)
- **Routes.** After each victory, tap a card or press **1** or **2** to pick an upgrade and your next encounter together. Patrol restores one hull if damaged and gives you 30 seconds before the boss. Assault gives you 22 seconds, heavier fire, a possible equipment failure and double boss points. Complete optional flight objectives to bank up to two rerolls. Press **R** or tap the reroll button to change both upgrades without changing the bosses.
- **Boss encounters.** Face 24 bosses in each shuffled cycle until hull depletion. The first boss supplies a core and a matching upgrade option. The right pairing adds an action to each successful airframe maneuver. In even sectors, rescue an attack escort on the left or a collector on the right.
- **Focus.** Drag a short distance or hold **Shift** to slow down, tighten the volley and turn the central hit marker blue. Push farther or release Shift to return to amber. Bullets and beams check the four-pixel core. A collision with another ship still checks the hull.
- **Swarm volleys.** From sector two, red darts aim directly at you. Blue shots follow about 0.6 seconds later and lead your movement. Reverse direction or use focus to absorb the blue volley. Cyan shields absorb five frontal hits. Side and rear hits bypass them.
- **Match or counter.** Match a blue ring or amber star to absorb it for 5% charge. A near miss gives 4%. Dodge red rounds and lasers. Fire the opposite color at marked bosses for double damage. A point-blank hit deals 2.2× damage. Only the stronger bonus applies.
- **Pulse.** At full charge, tap the lower-right button or press **X** or **Space**. The wave converts bullets to score crystals and protects you for 1.2 seconds. On a lethal hit at full charge you have **120 ms** to lift your steering finger, tap or hit the same key to save your hull and gain 1.5 seconds of protection.
- **Steering and aiming.** Drag in the lower half of the portrait screen. The ship tracks nearby targets, including pursuers behind it. With no target, it fires along the drag direction and remembers that heading when you center the stick. Your ship keeps firing at a locked target when you let go. A close pursuit lasting about 1.6 seconds can give a moving ship a 32% speed boost for about 1.25 seconds. Centering or releasing the stick ends the boost.
- **Keyboard and display.** Use **WASD** or the arrow keys to move in the browser and **P** or **Escape** to pause. Rotate back to portrait to continue if the browser shows the landscape notice. In WeChat, the results screen may show an interstitial if rewarded video is unavailable. Closing the ad or a failed display returns control to the results screen.

## Hull, salvage, and equipment

- **Hull.** You start at 5 hull. Enemy collisions and ordinary enemy projectiles deal 1 damage. Heavy boss attacks deal 2 after their warning. Taking hull damage grants 1.25 seconds of protection. Hits that leave 2 or 1 hull briefly tint the screen red and show a reminder to collect green fragments for repairs. At 2 hull, the hull bar, arena border, and red chevrons beside your ship pulse together. The pulse speeds up at 1 hull. Reaching zero hull ends the run after the destruction effect. The Hull Expansion card in Boss Expedition increases maximum hull by 1 and restores 1 point, up to a maximum of 7.
- **Salvage.** Destroyed enemies drop fragments. Bosses drop **24** fragments in sector one, **36** in sector two and **48** thereafter. Six fragments restore 1 hull. From sector two, avoid further hull damage for 1.5–6 seconds during waves to finish a repair. Only one point can be queued. Boss fights remove the delay. At full hull, fragments count toward the next refit unless a field repair is underway. The score multiplier rises by one per fragment up to ×50, then by one per 12 fragments up to ×999. The HUD shows hull, repair progress, and refit progress. Score crystals from canceled shots award points only.
- **Supply pickups.** Move during seconds 4–8 of the opening sector for a homing missile drop. Later sectors rotate through splitting shells, ricochets, wingmen, chain lightning, overdrive and shields. Fly around a pickup to keep your current loadout. Super weapons remain disabled.
- **Field repairs.** On Assault routes, one installed component can malfunction per wave. Fly close to green fragments and collect 12 in 5 seconds. These pickups can also repair hull damage. On timeout you lose one fire control or armor tier, or the faulty wing and its evolution. The airframe stays attached.
- **Refit cards.** After choosing an airframe, tap a card or press **1–4**. The first two cards upgrade fire control or armor. The other two offer Echo Vanes and Recovery Fins, or two ways to upgrade the wing module you already have. When every auxiliary shot lands, Fire Control I, II, and III add 25%, 50%, and 75% of the main gun volley’s base damage, respectively. Each armor tier adds one plate that absorbs a hit. Recover one plate per sector by collecting 6 fragments while at full hull or landing 3 main-gun volleys in a single core exposure window. With both fire control and armor installed, the first plate break in each sector charges a counterattack.
- **Echo Vanes** follow up 0.32 seconds after the airframe attack. Lancer pierces the enemy line, Shearwing fires at the original crossing, and Wayfarer echoes from the pod. Split Echo adds branching beams, a second crossing volley, or twin pods respectively. Hunter Echo reacquires the target, doubles total echo damage and halves the Slip Counter cooldown.
- **Flight challenges.** In odd sectors, cross two gates in sequence, catch a moving comet or charge a ring. Each optional objective lasts eight seconds and rewards five seconds of rapid fire, piercing shots or ricochets respectively.
- **Boss cores** occupy one slot. The first victory automatically fits a core. If the second offers a different core, stay in its ring for 0.8 seconds within the six-second exchange window or fly past to keep your current core. From the third victory, pick an upgrade to keep your current core or tap the third card (key **3**) to swap. Duplicate cores are omitted. Preview the [refit](http://127.0.0.1:8765/play.html?demo=evolution) or [core draft](http://127.0.0.1:8765/play.html?demo=cores) on the local server.
- **Recovery Fins** grant a one-hit guard and extend pickup range by one-third while charged. When the guard breaks, Lancer fires a heavy piercing round and Shearwing sends blades in eight directions. Wayfarer slows nearby projectiles around its pod while charged. After the guard breaks, wait 8 seconds and collect 6 fragments at full hull to recharge it. Recoil Fins reduce that cost to 3 fragments and trigger an airframe counterattack when the guard breaks. Phase Fins fully restore the guard on a successful Slip Counter, even during the guard cooldown.
- **Slip Counter.** Strafe past a boss projectile with an airframe equipped to bank the ship toward the passing shot and charge its signature attack. Once you have a target, the ship fires the attack, including an echo follow-up if equipped. The standard cooldown is 3 seconds. Refit installations, airframe attacks, echoes, and armor impacts have distinct particle and audio effects.

## Optional revival

On TapTap, accumulate 60 seconds of flight and clear a sector to unlock revival. If a rewarded video is ready, choose to watch it in full after your first defeat or go straight to results. You resume the same run at full hull, with three seconds of protection starting when you steer. A second defeat ends the run. TapTap stores scores and opening style history on your device.

## Scores and leaderboards

Each completed run is recorded once. The score panel flashes briefly when you first pass your previous best in a run. All routes share the expedition leaderboard. Earlier Foundry scores are archived separately. Tap the friend leaderboard to refresh it. Local records remain available if the WeChat leaderboard fails to load. [WeChat leaderboard verification notes](docs/research/wechat-friend-leaderboard-validation-2026-12-09.md)

## Visuals, audio, and runtime

- **Every boss defeat changes the art style.** The boss and its turrets preview the next sector. As the fireworks go up, your wings fold back. A glint crosses the cockpit and the new wings unfurl. You can keep steering, firing and collecting shards throughout. The arena, cannon rounds, missiles and style name change together. Starts and sectors each shuffle all eighteen styles independently, avoiding repeats across cycle boundaries. Pausing and reviving preserve the current style.
- **All 18 sectors use pixel art.** The hangar shows the equipped fighter on its service platform. Each card previews the result of a refit. Short screens keep the controls and hide the large preview.
- **A missile lights the ground and nearby wings.** Its guidance light follows the sector palette, while its exhaust burns orange. A muzzle flash, a cool impact spark and a rolling fireball mark different stages of a hit. A boss breaks apart in several bursts that reflect off the harbor.
- **Ten new landscapes join Boss Expedition.** Fly past a carnival above the clouds, a watermill on a pixel-art river or a mountain range painted in ink. Each vista has its own aircraft, boss emblems and atmospheric motion. [See all ten scenes](docs/endless.md#十幅飞行场景).
- **Each style has 28 enemy designs.** Nine enemy types each have three silhouettes, plus a dedicated head for the serpent. Watch for twin-boom aircraft and flying wings over the harbor, or biplanes and airships in the paper skies. Their attack cues and collision sizes stay the same. An occasional enemy flies in from another sector. Rescued wingmen keep the opening style.
- **Acid Radio** blends acid graphics, glitch art, and cyberpunk. Chrome wings edged in neon lime fly past a marbled halftone planet and a backlit skyline. Color shifts and torn scan lines stay clear of incoming fire, warnings and controls.
- Exhaust bends through turns, usually fading from gold and white into orange sparks. In Acid Radio the trail shifts from cyan to violet. Its separate particle pool holds 256 particles, with emission adjusted to the quality tier. The exhaust fades when the ship stops and freezes when paused.
- In the neon arena, the hangar walls, ledge and perforated deck move in parallax beneath the combat grid at medium and high quality. Low quality retains a perspective wireframe.
- Each launch selects one of six color themes for the arena grid, stars, and boundary. Ships and heavy objects warp the grid around them. Explosions and bullet streams disturb the main grid. The finer grid appears only on the title screen at medium and high quality.
- The world and panels render at 360 pixels across. Labels are drawn at display resolution after nearest-neighbor enlargement. The highest quality tier uses a quarter-size glow texture and a two-pass Gaussian blur. Lower tiers preserve core outlines and attack warnings. Glowing particles and trails use additive blending. The renderer uses instancing where available and can draw vertices directly on other devices.
- Rings, particle buffers, collision proxies, and draw batches reuse storage. The fireworks particle buffer holds up to 2,048 particles. Swept bullet collisions resolve the first intersection along the flight path, and ship movement uses analytical damping to limit differences across refresh rates.
- Three adaptive quality tiers respond to sustained frame cost during combat. The renderer queues the next frame before doing the current frame’s work, and the grid evaluates only areas affected by a gravity source. GPU resources and HUD textures can be rebuilt after a WebGL context loss. The game pauses when sent to the background or when it loses the WebGL context. Best scores are saved on backgrounding or settlement. [Performance measurements and reproduction steps](docs/performance-2026-11-16.md)
- WeChat shuffles 15 tracks from a music subpackage and plays each once per round. The game saves listening history on the device so a new session opens with a different song from the previous session’s first and last tracks. Pausing preserves the playback position. Enemy spawns can follow the beat on mapped tracks. The browser preview, itch.io and TapTap use the same 15 tracks. Each track has its own loudness trim.
- The five cannon tiers rotate three distinct reports per tier and vary pitch and accents during sustained fire. A hull hit, an armor strike, an exposed core and a pass-through each have a distinct sound. An impact leads into one of three explosion sizes. From the second sector onward, a short whistle marks each enemy volley at its origin. A close pass sweeps across the stereo field and ends with a brief counter cue.
- All 24 bosses have distinct sounds from approach to defeat. Three lock-on pulses follow the warning window. The last note of a victory lands as the wings unfold. Each core, block, shield break, hull warning and repair has its own cue. Overlapping effects fade under sustained fire. Key alerts briefly lower the music. The mixer uses up to 20 voices, with 15 new air combat samples and six earlier boss samples from OpenAI Sound alongside eight ElevenLabs recordings. [Research and listening guide](docs/space-audio.md) · [Audio and visual tuning notes](docs/av-polish-2026-09-16.md) · [Music prompts](docs/music-generation-prompts.md)

The home screen uses a Chinese pixel wordmark. Chinese text uses Nova Pixel SC, a subset of Fusion Pixel 12px Mono, while standalone numbers and Latin text use arcade fonts. WeChat friend nicknames retain the player’s wording and are truncated when needed. Font licenses ship with the build. [Branding and share assets](art/branding/README.md) · [Visual design specification](DESIGN.md)

## Build and verify locally

Run `node scripts/benchmark-expedition.js 48 60 --visitors --barrage` to replay both routes with focus and pulse inputs. Omit `--barrage` for the same seeds with movement alone. The benchmark records results in memory.

Run `npm run release:preflight` to inspect existing packages or add `-- --local` to check the four local builds. See the [multi-platform release checklist](docs/releases/README.md) for batch selection, size limits and reports.

Use a Node.js version that supports built-in TypeScript type stripping. The documented test run used Node.js 26.7.0.

```sh
npm install
npm test
npm run check
npm run build:wechat
```

See the [Wet Pixels guide](scripts/pixel/README.md) for the original artwork, sprite sheets and export checks. After changing the [aircraft and map artwork](scripts/aircraft), run `node scripts/aircraft/bake.js` to regenerate the embedded atlas and `node scripts/aircraft/bake.js --check` to verify it. Use `node scripts/benchmark-visual-eras.js` to measure the rendering budget for all eighteen styles. Add `--direct` to test without instancing or `--fallback` to test vector scenery when images are unavailable. Every platform uses the same indexed PNG [landscapes](art/skies). The original JPEG paintings remain available as reference art.

Run `node scripts/benchmark-expedition.js 48 60 --visitors` to check how often visitors appear on each route. Each array counts cleared sectors with zero, one or two visitors. The report separates selections from aircraft whose centers entered the screen after materializing.

Import `build/wechat-4-0-0` into WeChat DevTools. To serve the browser preview locally, run the following command.

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory build/web-preview
```

Open the [browser preview](http://127.0.0.1:8765/) or the [centered portrait layout](http://127.0.0.1:8765/play.html) on desktop. The preview accepts `?demo=play`, `?demo=boss`, [low hull warning](http://127.0.0.1:8765/play.html?demo=warning), [Fission Core](http://127.0.0.1:8765/play.html?demo=fission), [Swarm Queen](http://127.0.0.1:8765/play.html?demo=swarm), `?demo=missile`, and `?demo=showcase`. The showcase displays six weapon types and the shield pickup. Add `renderer=direct` to compare the direct rendering path.

Run `npm run build:xhs` with `fonttools` and `zip` installed to generate `build/xhs/nova-rift-xhs-4.3.0.zip`. The Xiaohongshu mini tool uses a root HTML entry, four music tracks and container-local scores. It needs no personal data permissions. Match the version and tipping setting in `XHS_RELEASE` to the release form. Voluntary tips from the results screen require client 9.53.3+ and never affect gameplay. Verify the ZIP in [Builder Hub](https://creator.xiaohongshu.com/new/red-app) and on Android and iOS.

Run `npm run build:taptap` to generate `build/taptap/nova-rift-4.3.0.zip` with the portrait H5 entry at `html5/index.html`.

Run `npm run build:itch` to generate `build/itch/nova-breach-html5.zip`.

## Project documentation

- [One-thumb control, exhaust trails, and video verification](docs/optimization-video-2026-09-08.md) · [Pursuit and escape boost](docs/close-pursuit-2026-09-17.md)
- [Controls, firing cadence, and quality tuning](docs/optimization-round3-2026-09-08.md) · [Combat and performance fixes](docs/optimization-2026-09-08.md)
- [Hit, shatter, audio, and camera effects](docs/impact-feedback-2026-09-08.md) · [Gravity grid](docs/gravity-grid-2026-09-16.md)
- [Earlier ship silhouettes and support items](docs/carrier-charge-2026-09-09.md) · [Difficulty and support item design](docs/progression-plan-2026-09-08.md) · [Implementation verification](docs/progression-results-2026-09-08.md)
- [2.0 release notes and screenshots](docs/releases/2.0/RELEASE.md) · [Early leaderboard and storage verification](docs/leaderboard-2026-09-16.md)
- [Geometry Wars reference study](GEOMETRY-WARS-ESSENCE.md) · [Game references, design notes, and music candidates](docs/research-expansion-2026-11-15.md)
