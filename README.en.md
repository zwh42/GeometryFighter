# Geometry Fighter · 新星裂隙

[简体中文](README.md) · **English**

Geometry Fighter is a portrait arcade shooter for WeChat. Steer with one thumb while the ship tracks nearby threats. The 3.2.0 development build includes Ship Foundry, Boss Expedition, and mode-specific WeChat friend leaderboards. The WeChat game and browser demo use Simplified Chinese by default.

The game uses TypeScript, a custom WebGL 1 vector renderer, offscreen Canvas text, and Web Audio. It runs without a game engine. See the [endless combat guide](docs/endless.md) for current rules and the [3.1.1 design document](docs/game-design.md) for earlier balance values.

## Play on WeChat

Scan the mini-game code below with WeChat to open **新星裂隙**.

<img src="docs/screenshots/wechat/minigame-code.png" width="180" alt="WeChat mini-game code for 新星裂隙">

## WeChat simulator screenshots

These frames were captured from the 3.0 development build in the WeChat DevTools iPhone 12/13 (Pro) simulator and exported at **1170 × 2532**. Click any image to view it at full size.

| Enemy waves | Ship refit | Boss fight | Boss salvage |
| :---: | :---: | :---: | :---: |
| <a href="docs/screenshots/wechat/01-combat.webp"><img src="docs/screenshots/wechat/01-combat.webp" width="200" alt="Combat with the hull bar and refit salvage counter visible"></a> | <a href="docs/screenshots/wechat/02-refit.webp"><img src="docs/screenshots/wechat/02-refit.webp" width="200" alt="First refit, choosing between the Lancer and Shearwing airframes"></a> | <a href="docs/screenshots/wechat/03-boss.webp"><img src="docs/screenshots/wechat/03-boss.webp" width="200" alt="A boss launches an area attack and projectile barrage"></a> | <a href="docs/screenshots/wechat/04-boss-salvage.webp"><img src="docs/screenshots/wechat/04-boss-salvage.webp" width="200" alt="Salvage scatters from the destroyed boss during the victory effects"></a> |

## Modes and controls

- **Ship Foundry (战机构筑)** opens by default. Collect fragments at full hull to pay for up to three refits costing **16, 32, and 64** fragments, with one refit per sector. Surplus carries forward. The refit screen stays closed from the boss warning through the victory fireworks. After each of the first two bosses, it opens when the fireworks end if your hull is full and you have enough fragments. Otherwise, you can meet the requirements during the next enemy wave.
- **First refit.** Before you fit an airframe, your pickup radius while moving gradually doubles between 8 and 18 seconds into the run. Choose one of two airframes. Lancer pierces enemy ranks with sustained aim, Shearwing fires from both wings during a strafe, and Wayfarer sends out a pod that fires when you circle back to it. Every refit raises the main gun by one tier. Drag again or press a movement key to resume combat. [Ship build design history](docs/roguelite-airframe-plan-2026-12-09.md)
- **Boss Expedition (首领远征)** is the classic mode. Select it on the home screen after a run or press **2**. Once the fireworks end after each boss, tap a card or press **1** or **2** to choose an upgrade. [Expedition design notes](docs/boss-expedition.md)
- **Boss encounters.** Both modes cycle through shuffled decks of 24 bosses until hull depletion, with about 30 seconds of enemy waves before each fight. The Fission Core splits at half health. Destroy a smaller core to cancel its blast zone. Against the Swarm Queen, shoot down a diving drone to clear its attack lane. Ship Foundry adds a choice of upgrades after every boss starting with the third. From sector two, fly to the left beacon for an attack escort or the right for a collector. The escort lasts one sector.
- **Steering and aiming.** Drag in the lower half of the portrait screen. The ship tracks nearby targets, including pursuers behind it. With no target, it fires along the drag direction and remembers that heading when you center the stick. Ship Foundry continues to fire at a locked target when you let go. Boss Expedition stops firing on release. A close pursuit lasting about 1.6 seconds can give a moving ship a 32% speed boost for about 1.25 seconds. Centering or releasing the stick ends the boost.
- **Keyboard and display.** Use **WASD** or the arrow keys to move in the browser and **P** or **Escape** to pause. Rotate back to portrait to continue if the browser shows the landscape notice. In WeChat, the results screen may show an interstitial if rewarded video is unavailable. Closing the ad or a failed display returns control to the results screen.

## Hull, salvage, and equipment

- **Hull.** Both modes start at 5 hull. Enemy collisions and normal boss projectiles deal 1 damage. Heavy boss attacks deal 2 after their warning. Taking hull damage grants 1.25 seconds of protection. Hits that leave 2 or 1 hull briefly tint the screen red and show a reminder to collect green fragments for repairs. At 2 hull, the hull bar, arena border, and red chevrons beside your ship pulse together. The pulse speeds up at 1 hull. Reaching zero hull ends the run after the destruction effect. The Hull Expansion card in Boss Expedition increases maximum hull by 1 and restores 1 point, up to a maximum of 7.
- **Salvage.** Destroyed enemies drop fragments. Bosses drop **24** fragments in sector one, **36** in sector two and **48** thereafter. While damaged, every 6 collected fragments restore 1 hull. Once the hull is full, subsequent fragments count toward the next Ship Foundry refit. Each pickup also raises the score multiplier by one, up to ×999. The HUD shows hull, repair progress, and refit progress. Pickup drops for temporary weapons, shields, and super weapons are currently suspended in both modes.
- **Refit cards.** After choosing an airframe, tap a card or press **1–4**. The first two cards upgrade fire control or armor. The other two offer Echo Vanes and Recovery Fins, or two ways to upgrade the wing module you already have. When every auxiliary shot lands, Fire Control I, II, and III add 25%, 50%, and 75% of the main gun volley’s base damage, respectively. Each armor tier adds one plate that absorbs a hit. Recover one plate per sector by collecting 6 fragments while at full hull or landing 3 main-gun volleys in a single core exposure window. With both fire control and armor installed, the first plate break in each sector charges a counterattack.
- **Echo Vanes** fire a follow-up shot in the same direction 0.32 seconds after the airframe attack. Split Echo fires two parallel piercing shots. Hunter Echo locks on again before firing a single shot for double echo damage. It also cuts the Slip Counter cooldown to 1.5 seconds.
- **Recovery Fins** grant a one-hit guard and extend pickup range by one-third while charged. After the guard breaks, wait 8 seconds and collect 6 fragments at full hull to recharge it. Recoil Fins reduce that cost to 3 fragments and trigger an airframe counterattack when the guard breaks. Phase Fins fully restore the guard on a successful Slip Counter, even during the guard cooldown.
- **Slip Counter.** Strafe past a boss projectile with an airframe equipped to bank the ship toward the passing shot and charge its signature attack. Once you have a target, the ship fires the attack, including an echo follow-up if equipped. The standard cooldown is 3 seconds. Refit installations, airframe attacks, echoes, and armor impacts have distinct particle and audio effects.

## Scores and leaderboards

Each completed run is recorded once. The score panel flashes briefly when you first pass your previous best in a run. Ship Foundry and Boss Expedition maintain separate local records and WeChat friend leaderboards. Tap the friend leaderboard to refresh it. Local records remain available if the WeChat leaderboard fails to load. [WeChat leaderboard verification notes](docs/research/wechat-friend-leaderboard-validation-2026-12-09.md)

## Visuals, audio, and runtime

- The gold-white exhaust bends through turns and fades into orange sparks. Its separate particle pool holds 256 particles, with emission adjusted to the quality tier. The exhaust fades when the ship stops and freezes when paused.
- Each launch selects one of six color themes for the arena grid, stars, and boundary. Ships and heavy objects warp the grid around them. Explosions and bullet streams disturb the main grid. The finer grid appears only on the title screen at medium and high quality.
- The highest quality tier uses a quarter-size glow texture and a two-pass Gaussian blur. Lower tiers preserve core outlines and attack warnings. Glowing particles and trails use additive blending. The renderer uses instancing where available and can draw vertices directly on other devices.
- Rings, particle buffers, collision proxies, and draw batches reuse storage. The fireworks particle buffer holds up to 2,048 particles. Swept bullet collisions resolve the first intersection along the flight path, and ship movement uses analytical damping to limit differences across refresh rates.
- Three adaptive quality tiers respond to sustained frame cost during combat. The renderer queues the next frame before doing the current frame’s work, and the grid evaluates only areas affected by a gravity source. GPU resources and HUD textures can be rebuilt after a WebGL context loss. The game pauses when sent to the background or when it loses the WebGL context. Best scores are saved on backgrounding or settlement. [Performance measurements and reproduction steps](docs/performance-2026-11-16.md)
- WeChat shuffles 15 tracks from a music subpackage and plays each once per round. The game saves listening history on the device so a new session opens with a different song from the previous session’s first and last tracks. Pausing preserves the playback position. Enemy spawns can follow the beat on mapped tracks. The browser preview uses synthesized music. Shots and explosions layer [recorded samples](docs/audio-refresh-2026-09-16.md) with synthesized sounds. Repeated shots vary slightly in pitch. Blocks, shield breaks, hull damage and repairs each have a distinct cue. The WeChat soundtrack briefly dips for boss warnings and other key signals. Effects use cached PCM with a limit of 20 simultaneous voices. [Audio and visual tuning notes](docs/av-polish-2026-09-16.md) · [Music prompts](docs/music-generation-prompts.md)

The home screen uses a Chinese neon wordmark. Chinese text uses the bundled Noto Sans SC font, while standalone numbers and Latin text use arcade fonts. WeChat friend nicknames retain the player’s wording and are truncated when needed. Font licenses ship with the build. [Branding and share assets](art/branding/README.md) · [Visual design specification](DESIGN.md)

## Build and verify locally

Use a Node.js version that supports built-in TypeScript type stripping. The documented test run used Node.js 26.7.0.

```sh
npm install
npm test
npm run check
npm run build:wechat
```

Import `build/wechat-3-2-0` into WeChat DevTools. To serve the browser preview locally, run the following command.

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory build/web-preview
```

Open the [browser preview](http://127.0.0.1:8765/) or the [centered portrait layout](http://127.0.0.1:8765/play.html) on desktop. The preview accepts `?demo=play`, `?demo=boss`, [low hull warning](http://127.0.0.1:8765/play.html?demo=warning), [Fission Core](http://127.0.0.1:8765/play.html?demo=fission), [Swarm Queen](http://127.0.0.1:8765/play.html?demo=swarm), `?demo=missile`, and `?demo=showcase`. The showcase displays six weapon types and the shield pickup. Add `renderer=direct` to compare the direct rendering path.

Run `npm run build:itch` to generate `build/itch/nova-breach-html5.zip`.

## Project documentation

- [One-thumb control, exhaust trails, and video verification](docs/optimization-video-2026-09-08.md) · [Pursuit and escape boost](docs/close-pursuit-2026-09-17.md)
- [Controls, firing cadence, and quality tuning](docs/optimization-round3-2026-09-08.md) · [Combat and performance fixes](docs/optimization-2026-09-08.md)
- [Hit, shatter, audio, and camera effects](docs/impact-feedback-2026-09-08.md) · [Gravity grid](docs/gravity-grid-2026-09-16.md)
- [Earlier ship silhouettes and support items](docs/carrier-charge-2026-09-09.md) · [Difficulty and support item design](docs/progression-plan-2026-09-08.md) · [Implementation verification](docs/progression-results-2026-09-08.md)
- [2.0 release notes and screenshots](docs/releases/2.0/RELEASE.md) · [Early leaderboard and storage verification](docs/leaderboard-2026-09-16.md)
- [Geometry Wars reference study](GEOMETRY-WARS-ESSENCE.md) · [Game references, design notes, and music candidates](docs/research-expansion-2026-11-15.md)
