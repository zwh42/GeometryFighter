# Geometry Fighter Design System

Runtime update: 2026-09-08. Measured changes and physical-device validation limits are recorded in [the optimization report](docs/optimization-2026-09-08.md).

## 0. Reference Study

- The official [Steam release page](https://store.steampowered.com/app/8400/Geometry_Wars_Retro_Evolved/) establishes the dark reactive grid, white open-claw player, short gold projectile streams, and silhouette-first enemy readability.
- The shipped review snapshot immediately preceding 2026-08-07 19:43 (`be22ffa`) was the binding combat-art reference until the 1.6.6 review feedback (2026-08-16) superseded two primitives: the player hull now traces the original claw silhouette, and the homing missile drops its triangular head for the original round energy-orb language. The same day's 1.7.0 feedback superseded the orb once more: the homing missile now draws a real missile — fuselage, nose cone, swept fins, exhaust flame, and smoke contrail. All other reviewed accents survive.
- The official [Xbox store listing](https://www.xbox.com/en-us/games/store/geometry-wars-evolved/bp5g8k2m71pm) and its gameplay art confirm the core color families: cyan diamonds, green framed cubes, magenta crossed boxes, violet pinwheels, gold segmented snakes, and red/orange black-hole rings.
- The official [PewPew App Store listing](https://apps.apple.com/us/app/pewpew/id314964252) identifies its defining traits as multidirectional shooting, large enemy counts, five rule-driven modes, and sustained high frame rate. Its screenshots establish a cleaner pure-black field, thin luminous vector outlines, sparse magenta guides, grouped danger, and minimal telemetry.
- The official [PewPew Live site](https://pewpew.live/) reinforces fast, diversified play and retro-futurist vector graphics. Geometry Fighter borrows those high-level principles through original silhouettes, rhythm-aligned spawning, and telegraphed enemies; it does not reproduce PewPew assets, level layouts, or interface composition.
- Activision's official [Geometry Wars 3 iOS support page](https://support.activision.com/geometry-wars-3-dimensions/articles/geometry-wars-3-dimensions-for-ios) documents draggable, free, and fixed touch-stick layouts. Portrait therefore keeps a draggable floating stick instead of forcing the thumb to reach a fixed corner.
- Apple's [Archero developer story](https://apps.apple.com/hk/story/id1476782679?l=en-GB) records that its team selected pause-to-fire after iteration because it made moving, shooting, and evading possible with one hand. Geometry Fighter adopts the useful part of that finding: returning the thumb to the stick center stops movement but preserves the last deliberate firing heading.
- Apple's [Survivor.io guide](https://apps.apple.com/ph/iphone/story/id1641743438) distinguishes auto-targeting weapons from shotgun, sword, and bat attacks that follow movement direction. Geometry Fighter uses that directional contract for the default weapon and reserves continuous homing for temporary missiles and allies.
- PewPew Live's official App Store description calls out twin-stick precision. Landscape retains that model; portrait intentionally trades independent aim for a remembered directional sector so one thumb remains sufficient.

## 1. Atmosphere & Identity

Geometry Fighter is a dark neon arcade instrument: a near-black arena, electrically lit geometry, and concise telemetry should make every threat and reward readable at a glance. Its signature is the luminous grid reacting physically to combat through distortion, pulses, trails, and shockwaves.

## 2. Color

| Role | Token | Value | Usage |
|---|---|---:|---|
| Arena | `background` | `#000006` | Primary playfield |
| Grid | `grid` | `#2a7190` | Sparse resting grid lines |
| Grid deep | `gridDeep` | `#1e1e8b` | Interior lattice lines (classic warping-grid blue) |
| Grid energy | `gridHot` | `#15d8ff` | Distortion and strong grid feedback |
| Primary light | `white` | `#ffffff` | Player hull, borders, high-emphasis text |
| Reward / HUD | `hud` | `#b9ff36` | Score, supply, positive reward |
| Reward fill | `hudFill` | `rgba(185, 255, 54, 0.08)` | Translucent supply surface |
| Friendly | `cyan` | `#42efff` | Player systems, allies, ally fire |
| Friendly fill | `cyanFill` | `rgba(66, 239, 255, 0.15)` | Translucent ally surface |
| Enemy / hot | `magenta` | `#ff48ed` | Enemy identity and distortion |
| Success | `green` | `#4dff67` | Enemy variants and positive state |
| Exotic | `violet` | `#9d61ff` | Advanced enemies and level state |
| Projectile | `yellow` | `#ffe45c` | Standard player fire |
| Missile / charge | `orange` | `#ff9f2f` | Homing missiles and high-speed enemy tells |
| Danger | `red` | `#ff554d` | Black holes, damage, collapse |

Colors are centralized in `assets/scripts/design-tokens.ts`. The reviewed combat silhouettes retain their exact legacy accents in `FIGHTER_ART`, `PROJECTILE_ART`, `ALLY_ART`, `SUPER_WEAPON_ART`, `ENEMY_ART_COLOR`, and `SUPER_EVENT_ART`; alpha variants may be derived for glow.

Typography, touch geometry, and fighter primitives follow the same rule: the standalone WebGL renderer consumes the typed token modules under `assets/scripts/`.

## 3. Typography

| Level | Size | Weight | Usage |
|---|---:|---:|---|
| Display | 30–74 px responsive | 700 | Title and game-over state |
| HUD value | 18–23 px | 700 | Score and primary telemetry |
| Message | 20–32 px | 700 | Timed combat state |
| Label | 10–15 px | 700 | HUD labels and controls |
| Body | 13–14 px | 400 | Chinese instructions and summaries |

- Telemetry and arcade titles: `monospace`.
- Chinese instructions: system `sans-serif`.
- HUD text stays short enough to remain on one line at 390 px portrait width; temporary weapon telemetry may use a second line in the HUD raster layer.

## 4. Spacing & Layout

- Base unit: 4 px.
- Arena inset: 8 px in design space.
- HUD edges: `max(28 design units, safe-area side + 12 design units)` so outlines and figures never touch a clipped screen edge.
- Portrait HUD top: `max(24 design units, safe-area top + 12 design units, WeChat menu-button bottom + 12 design units)`; both telemetry columns share this anchor so the right column sits completely below the mini-game capsule. The runtime obtains the capsule from `wx.getMenuButtonBoundingClientRect()` and converts it into design-resolution units.
- The single movement control occupies the lower playfield; the lower-middle region remains clear so supply telemetry cannot be mistaken for a button.
- The renderer scales to the full viewport and uses centered world coordinates.
- Responsive targets: 390 × 844 portrait, 720 × 1280 design portrait, and 800 × 450 landscape developer mode.

## 5. Components

### Reactive Grid

- **Structure**: sparse star field, one low-contrast procedural grid pattern, and a luminous boundary. The background never adds an emphasized center axis.
- **Physics**: every lattice intersection is an under-damped spring (stiffness 90, damping 7.5, ζ≈0.4). Disturbances displace target offsets and the lattice overshoots and wobbles back like fabric, so the arena stays alive between shocks.
- **Influences**: explosion ripples and black-hole wells displace the target; the player hull presses a speed-scaled dimple (radius 180) into the mesh; every projectile injects `0.12×` its speed as a velocity kick inside radius 80, so bullet streams plough visible wakes; respawn slams a cyan shockwave through the field.
- **Pattern**: the runtime uses a reactive orthogonal lattice. Mid-cell lines interpolate existing spring nodes at quality tiers 1–2, increasing visual density without adding physics nodes.
- **States**: rest, pulse, shockwave, and enemy/black-hole distortion. A viewport change rebuilds the lattice to prevent old row indices from stretching across the new arena.
- **Motion**: simulation-driven deformation remains continuous. No decorative pattern swap is currently implemented.
- **Accessibility**: the boundary remains white and readable without relying on glow. Resting pattern opacity stays below enemy fills, telegraphs, projectiles, and HUD strokes so background detail cannot mask a threat.

### Geom (Multiplier Crystal)

- **Structure**: a small rotating lime diamond (`GEOM_ART`) dropped by destroyed enemies — one per light kill, up to four from a black hole. It scatters, drifts, and expires after 8 seconds; the final two seconds blink toward expiry.
- **Economy**: each collected geom raises the score multiplier one step per six crystals, up to ×25. Losing a life resets the multiplier and the collected count while leaving uncollected crystals on the field.
- **Collection**: crystals inside a 160-unit radius magnetize to the player with distance-scaled pull and collect on contact — zero extra input, one thumb stays sufficient.
- **Constraint**: chain-detonation kills drop no crystals, so the clear-screen super remains an escape rather than a multiplier jackpot.
- **Accessibility**: crystal size (≈5 px) and orbit keep it distinct from every enemy silhouette and from the large ringed super supply; color never carries the difference alone.

### Fighter

- **Variants**: player (white/cyan), ally (smaller cyan).
- **Player structure**: the hull traces the original claw ship — one closed polyline whose two arms leave the rear center, sweep outward to the shoulders, then hook inward so the two sharp tips open forward and nearly meet at the nose. A small diamond cockpit mark repeats the bright core glow between the arms, while a moving gold-white exhaust emitter leaves fading orange sparks behind the velocity direction. Paths remain open and unfilled.
- **Display scale**: the reviewed hull geometry and enemy family are rendered at `1.6×` their legacy drawing size for phone readability. The player remains visually distinct through its open hull and cyan-white palette; drawing scale stays independent from the current view-scaled collision geometry.
- **States**: active, invulnerable flicker, destroyed, ally expiring.
- **Motion**: world-space gold exhaust sparks carry thrust feedback, preserving curved paths through turns and fading after movement stops; allies orbit smoothly and aim independently.
- **Accessibility**: the claw's forward-opening tips and rear exhaust point in the firing direction and remain distinct from every closed enemy polygon; allies retain their smaller circular-chevron silhouette so they cannot be mistaken for the player.

### Projectile

- **Variants**: standard yellow bolt, orange-white homing missile, cyan ally bolt, and cyan/magenta overdrive energy pulse.
- **Reviewed model**: standard tails remain 20 px with 12 px glow and 2.8 px core. The 1.7.0 homing missile draws a real missile: a slender fuselage with a rounded nose cone and bright sensor tip, two swept tail fins, an orange flickering exhaust flame with a white-hot core, and a four-segment fading smoke contrail that sways behind the round — nothing in the inventory reads as an arrow. Overdrive replaces the standard bolt with a round white plasma core, cyan containment ring, and parallel magenta stabilizer rails.
- **States**: flight, curved pursuit, impact, boundary impact.
- **Motion**: missiles use bounded angular steering so course changes are visible and interruptible rather than snapping to a target; the flame flickers and the contrail sways every frame.
- **Accessibility**: color, width, tail length, and missile silhouette all distinguish variants.

### Super Supply

- **Structure**: large circular orbital beacon, counter-rotating broken rings, effect-specific white core mark, four cardinal rays, and eight durability pips. Enemy silhouettes do not use this complete grammar.
- **Reviewed model**: the beacon retains the `#bcff49` glow, `#dbff95` shell, and `#f5ffe0` core from `be22ffa`; detonation uses six spokes, overload uses the stepped lightning mark, and ally deployment uses the triangular core with a center dot.
- **States**: spawn scale-in, 8–1 hits remaining, collected burst, expired.
- **Motion**: opposing broken-ring rotations communicate a live pickup; each hit extinguishes one pip.
- **Accessibility**: circular orbit, white core, cardinal rays, larger scale, and pip count distinguish it from hostile polygons without relying on lime color.

### Enemy Family

- **Variants**: violet pinwheel wanderer, cyan diamond grunt, green framed-cube weaver, magenta crossed-box spinner, gold segmented snake with cyan head, open red horseshoe repulsar, and dark red/orange black hole. Cyan diamonds and green squares remain empty; pink crossed squares use diagonals that meet their actual vertices. Snake heads and body segments are outlined.
- **Structure**: every live class owns a distinct vector silhouette from the reviewed combat grammar: pinwheel arms, crossed diamonds, framed cube, segmented chain, directional repulsor shell, or concentric gravity rings.
- **States**: spawn, normal pursuit, class-specific maneuver, damage, and destruction.
- **Motion**: wanderers drift, grunts pursue directly (speed scaling up to 2.05× base as the run matures), weavers weave and sidestep closing fire within 120 units (260 impulse, 0.7 s cooldown), spinners orbit while rotating, snakes follow a segmented leader, repulsars maintain distance, and black holes devour. A black hole pulls enemies from 300 units with inverse-linear force, swallows them for no score, grows, and erupts at critical mass into a six-grunt ring with shockwave, flash, and shake.
- **Fairness**: every edge spawn re-rolls until it lands at least 250 units from the player or exhausts five attempts.
- **Accessibility**: class identity never depends on hue alone; silhouette, rotation, scale, durability, and motion pattern reinforce one another.

### Spawn Director

- **Structure**: difficulty level increments every 20 seconds. Batch size and spawn cadence increase with elapsed time, with a ceiling of 100 live enemies.
- **Rhythm**: batches align to the music’s eighth-note grid when a beat clock is available; downbeat landings add one enemy within the existing ceiling.
- **Placement**: after the early game, up to 30% of eligible enemies may materialize inside the arena with a one-second warning and a 380-unit player berth. Black holes stay edge-bound.
- **Fairness**: ordinary edge spawns require a 250-unit player berth. If retries fail, the farthest arena corner supplies a deterministic fallback. Spawn warnings remain visible at the lowest quality tier.
- **Enemy decisions**: adult spinners split into three 0.58-scale pursuing children with 0.35 seconds of warning. Children never split again or refresh missiles. Snake body segments block rounds and hurt on contact; only their heads take damage.
- **Supply budget**: at most three simultaneous targets. A reward arriving at capacity refreshes the oldest target’s lifetime while preserving its health, effect, position and warning.

## 6. Motion & Interaction

| Mechanism | Timing | Purpose |
|---|---|---|
| Opening guidance | 3.5 s hold + 1 s fade | Teaches the gesture without permanently covering combat |
| Difficulty level | 20 s | Increases batch size and pressure over a run |
| Arrival telegraph | 450–550 ms | Announces a grouped edge breach before enemies become collidable |
| Portrait heading response | 14 s⁻¹, retargetable | Smooths small thumb-angle jitter while preserving fast deliberate turns |
| Portrait directional fire | continuous while touch is held after movement magnitude > 0.18 once | Remembers the last deliberate heading so center hold becomes a stable fire stance |
| Directional assist sector | ±26°, 0.62 × long viewport axis | Selects one eligible target at volley time; selection favors the center ray and does not alter an in-flight bullet |
| Projectile tracking | continuous, 5.4 rad/s response | Shows missile acquisition and course correction |
| Grid spring response | stiffness 90, damping 7.5 | Lattice overshoots and wobbles back after every shock, wake, and hull press |
| Bullet grid wake | 0.12 × bullet speed, radius 80 | Every projectile ploughs a visible furrow through the mesh |
| Geom magnet | 240–2340 px s⁻² inside 160 units | Pulls dropped crystals to the player without a second gesture |
| Geom lifetime | 8 s, final 2 s blinking | Rewards prompt sweeps without littering the field |
| Multiplier growth | +1 per 6 geoms, ceiling ×25, reset on death | Restores the risk-reward loop of sweeping through danger |
| Death slow motion | 0.9 s, time scale 0.32→1 | Reads the collapse beat without breaking the run's flow |
| Screen shake | ≤30 units, exp decay 5.5 s⁻¹ | Impact feedback on kills (≤7), supers (13), and death (18) while the HUD stays stable |
| Death flash | α 80, decays 2.4 s⁻¹ | One white blink frames the loss; black-hole eruption flashes at 0.7 strength |
| Respawn shockwave | cyan ripple + 24-particle burst | Re-entry into the grid reads as a slam, not a fade |
| Supply spawn | 600 ms | Announces a target entering the arena |
| Chain detonation | 65 ms stagger | Makes the full-screen effect legible as a cascade |
| Missile mode | 5 s | Temporary weapon transformation |
| Overdrive | 8 s | Temporary nine-lane barrage |
| Ally wing | 12 s | Temporary autonomous support |

All motion represents gameplay state. Homing is reserved for the temporary missile power-up and allied ships. Default bullets may receive one launch-angle correction toward an eligible target inside the visible sector, then preserve that velocity for their entire flight. Motion updates are frame-delta based and remain retargetable every frame.

## 7. Depth & Surface

Strategy: mixed luminous depth. High quality extracts only additive batches into quarter-size RGBA targets (longest edge capped at 512), runs two separable Gaussian passes, and composites before HUD. Medium/low quality skip this post-process; the world vertex buffer is uploaded once in either case. The arena is flat and near-black; entities gain depth through additive alpha, colored outline, and bounded glow. Filled surfaces stay translucent so the grid remains visible beneath gameplay objects. No raster image substitutes for live entities.

## 8. Standalone WebGL Renderer (1.7.0)

The Cocos Creator engine was removed to eliminate the frame-time degradation its immediate-mode `Graphics` component showed after several minutes of play. The replacement stack under `assets/scripts/`:

- **VectorRenderer** tessellates every battlefield primitive into one preallocated grow-only `Float32Array` (6 floats per vertex: position + RGBA). A full combat frame uploads once and draws contiguous alpha/additive ranges. Batch objects, unit-circle coordinates and the particle pool are reused; other gameplay events and audio nodes still allocate, so a whole-runtime zero-GC guarantee is not claimed.
- **GlSurface** owns the WebGL 1.0 context: one shader for the world batch, one textured pass for HUD labels, and a screen-shake camera offset uniform.
- **TextSurface** rasterizes labels onto offscreen 2D canvases only when needed. Separate raster and GPU upload revisions prevent stale text and restore every visible label after context loss.
- **platform.ts** is the only engine seam: WeChat (`wx.createCanvas`, offscreen 2D, touch, storage, safe area) on one side, browsers (pointer events, `localStorage`) on the other. The game code stays platform-free and unit-testable under Node.
- The current game JavaScript is approximately 200 KB. The main package also contains the approximately 2.1 MB display font; music stays in its own subpackage. These sizes are distinct from total download size.
- The browser preview build (`build/web-preview`) runs the identical bundle for visual QA, with `?demo=play|missile` hands-free hooks.

## 9. Accessibility Constraints & Accepted Debt

### Constraints

- Every friendly, hostile, projectile, and reward class differs by both silhouette and color.
- Critical state changes have a HUD message plus battlefield feedback.
- Chinese labels remain short and centered to avoid unnatural single-character wrapping.
- Pointer play needs only one continuous movement gesture; no secondary action target competes with movement.
- Passive super-supply timing is shown as status text rather than a button, so it does not imply direct activation.
- Score, lives, weapon state, and timed messages remain inside the platform safe area on notched screens.
- Per-frame cleanup preserves entity-array identities; particles are recycled after expiry so long sessions do not create avoidable garbage-collection spikes.
- Visual density remains capped, but optimization must preserve projectile count, enemy silhouettes, grid deformation, and primary destruction bursts before considering any effect reduction.
- A three-tier adaptive quality governor protects frame rate first: a rolling frame-cost average above 18.5 ms steps down (particle budget 640 → 448 → 256, selective Bloom disabled below high, glow passes shed from grid/particles/ripples, then bullets/enemies), and four seconds below a 17.2 ms frame interval and 10 ms measured CPU work permit recovery on a 60 Hz display. Enemy core strokes, player identity and danger telegraphs remain visible at all quality tiers.

### Accepted Debt

| Item | Location | Why accepted | Owner / Exit |
|---|---|---|---|
| Automatic OS reduced-motion detection | WeChat mini-game runtime | The platform layer exposes no stable preference signal; pursuit motion is also gameplay-critical. | Revisit when the target exposes a suitable preference API; reduce decorative particles while preserving trajectories. |

## 10. Short-session Score Challenge

Title and results offer Survival and Deadline cards with the same large touch regions in portrait and landscape. Deadline has a 180-second foreground clock, unlimited respawns and existing multiplier loss; survival retains three lives and score-based extra lives. Mode records use independent storage keys. The timer ignores death slow motion and counts foreground stalls; pause/background/context loss freeze it. A finishing frame stops before further collisions. The last 15 seconds use the existing warning red, and the completion screen offers either mode again.

## 11. Portrait Single-thumb Movement

Portrait always uses single-thumb movement-heading fire, including when an old saved Dual preference exists. The title/results selector and T shortcut are removed. Landscape retains separate movement and aim. This supersedes the earlier selectable-portrait experiment at the user’s request. A floating stick follows an over-travel drag, so reversing depends on the current 48 CSS-pixel stick travel rather than the original touch position. Coordinate and output objects are reused; resize and scheme changes release active input. Firing carries interval remainder across frames to give 30/60/120Hz the same volley count, without catch-up bursts on release. Quality reduction and recovery never share accumulated time across opposite directions.


## 12. Video-reference Exhaust and Formations

The four user-supplied gameplay videos are recorded in [the video pass](docs/optimization-video-2026-09-08.md). Observed cues are a long warm particle plume, a small bright claw hull, hollow enemy outlines, and readable groups of the same enemy type. These are implemented as geometry and simulation behavior, without game footage or copied textures.

`ExhaustEmitter` owns 192 reusable particles and a local random generator, independent of combat randomness. Births interpolate successive nozzle positions; existing particles remain in world space during turns. Low/medium/high tiers emit 65/120/190 particles per second at full thrust. The plume freezes on pause, fades while stationary/dead, and resets between rounds and viewport changes. Teleports cannot create a line across the arena.

After 32 seconds, every fourth spawn batch uses a same-type edge formation (cyan, green or pink). It stays outside the player’s spawn safety distance and gets a 0.7-second telegraph. Natural black-hole spawning is capped at three living holes; killing one releases a slot. Collision footprints and scoring remain governed by the simulation, independently of thinner outlines and reduced ripple brightness.

## 13. Progressive Pressure and Rare Support

The [2026-09-08 progression plan](docs/progression-plan-2026-09-08.md) supersedes earlier supply and missile rules. Live-enemy admission grows from 18 to 100, spawn batches grow and intervals shrink, and speed scales smoothly up to 1.95 for both existing and new enemies. After 45 seconds, short surges and breathers alternate within 36-second cycles. After 90 seconds, some formations enter opposite edges, retaining safe placement and telegraphs.

Spinners no longer grant missiles. Score thresholds still award survival lives but never bypass support timing. A single eight-hit beacon appears initially after 36–44 seconds. Its effect comes from an eight-entry shuffled rotation: two shields, two overloads, one ally wing, one carrier, one detonation and one missile lock. No adjacent repeated effect; missile lock lasts four seconds. Effects are mutually exclusive, with at least 24 seconds after expiry before another activation. Natural beacons arrive after a 30–42 second gap. Death ends support without resetting its cooldown.

Carriers occupy 90% of viewport width and 48% of its height, centered in the upper arena. Ten batteries fire every 0.12 seconds for three seconds, with a final sweep clearing remaining enemies including spawn telegraphs. The hollow violet hull and its panels are explicitly mirrored and closed. Twenty recycled beam slots cap their presentation cost; carrier kills score but do not drop geoms or split spinners. Shields use three animated electric arcs and a faint continuous perimeter for at most eight seconds, absorbing one collision then breaking with one second of escape immunity. Two lower-rate allied drones last eight seconds; directional overload lasts six. These are original adaptations to this game, not claims about Geometry Wars mechanics. Supply colors and central silhouettes distinguish all six types; outer-ring glow no longer obscures the icon. No second action button is added.


## 14. Crisp Hulls and Collection Charge

The [2026-09-09 implementation](docs/carrier-charge-2026-09-09.md) reduces the fighter's local glow to a narrow, low-alpha outer stroke and removes cockpit glow. White core strokes retain the original claw silhouette. Allied wing segments are emitted from the same mirrored loop; carrier outlines repeat their first point because renderer polyline joints do not close paths.

Each collected geom still increments the existing multiplier and also adds one of 48 support-charge units. The left-side vertical meter shows collection progress, or a cyan full meter with remaining support cooldown. It banks at most one reward, uses the existing weighted bag, never bypasses the shared cooldown and triggers after collisions only while the player is alive. Death retains charge within the run; restart clears it. No additional touch control is introduced.
