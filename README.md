# Hytale reference viewer

**[Open the live viewer](https://mitchelltlarsen.github.io/hytale-particle-viewer/)**

Browse Hytale's particles, sounds, models, server assets and prefabs from your installed
game. You need a browser with WebGL2 and a local Hytale installation. The viewer keeps
game files on your device. You can start without Python or a generated bundle.

## Open your game assets

1. Open the viewer and choose your operating system. Click **Copy path**.
2. Click **Open Assets.zip** and use the shortcut below to paste the folder path.
3. Select the `Assets.zip` file inside that folder. For a custom installation, locate
   the file in your Hytale installation.

If the file picker doesn't open, drag `Assets.zip` from your file manager onto the viewer.

| System | Default folder | How to open it in the picker |
| --- | --- | --- |
| Windows | `%APPDATA%\Hytale\install\release\package\game\latest` | Paste into the address bar and press Enter. |
| macOS | `~/Library/Application Support/Hytale/install/release/package/game/latest` | Press ⌘ Shift G, paste and press Return. |
| Linux | `~/.local/share/Hytale/install/release/package/game/latest` | Press Ctrl L, paste and press Enter. Use your `XDG_DATA_HOME` if configured. |

The [Hytale Server Manual](https://support.hytale.com/hc/en-us/articles/45326769420827-Hytale-Server-Manual)
lists the launcher installation paths. If your browser blocks folder access because the
folder contains system files, cancel the dialog and use **Open Assets.zip**.

The viewer reads `Assets.zip` in your browser and loads media and prefabs as you open them.
With **Select assets folder**, you can choose the folder containing `Assets.zip` or the
Hytale install root. This lets the viewer read the version from `Server/HytaleServer.jar`
when available. Direct file selection gives access to the archive alone, so the version
and release filters are unavailable. Your first folder
import establishes a baseline for release markers. Later imports compare paths with that
browser's previous import.

In browsers that support saved file and folder handles, the viewer reopens your last
selection on startup while read permission lasts. If you previously selected the ZIP,
choose it once more to save access. Use **Reconnect Assets.zip** or **Reconnect folder**
to renew permission. Drag and drop and the standard file picker grant access for one visit.
**Change source** returns to the picker, where **Forget saved source** clears the saved
handle and release history.

## What you can explore

- **Particles:** every particle system, with an approximate live preview in WebGL2.
- **Sounds:** every sound event, playable in the browser, with the played file's waveform.
- **Screen:** camera shakes and view bobbing (applied to the preview camera) and the
  full-screen overlay images (fire, poison, spyglass and so on).
- **Models:** every `.blockymodel` (NPCs, characters, items, blocks, cosmetics) with its texture
  and animations.
- **Assets:** every server and cosmetic JSON asset (NPC roles, model assets, items, interactions,
  entity effects, drops, spawns and so on), plus each trigger volume in an instance on its own.
  NPC roles, interactions and trigger volumes also get a plain-English card: a role's states and
  rules ("When state is Idle and a player is within 64 blocks in line of sight: start timer..."),
  an interaction's steps, a volume's rules by event with their delays. Roles and volumes open in a
  **Flow** view (a List switch shows the text): a role as a state diagram, a variant through its
  template; a volume with what signals it and what it signals, enables, disables or spawns, and the
  interactions those NPCs run that signal back. NPC roles (through their
  `Appearance`), model assets and items with a model show that model in the view, with its
  animations and textures, the model asset's attachments (eyes, hair, gear) and its attached
  particles. Other cards: weather colours through the day as 24-hour strips; drop lists as a tree
  with chances; spawn rules (where, when, which NPCs); a crafting node view (ingredients → recipe
  → item, and what the item is used in); "Dropped by" on items and "Where it spawns" and drops on
  NPC roles; and a top-down or side **Map** of an instance's trigger volumes and points (on each
  volume and on the instance's `config` page).
- **Prefabs:** every prefab under `Server/Prefabs`, built from its blocks in the view, with its
  block palette and spawn markers.

**Search everything** (top bar) finds names in every tab and text inside every server file.
Items and model assets show their icon in lists. Every item can be pinned (a Pinned group tops its
tab's list) and given notes; both stay in this browser.

Each tab has its own accent colour; nodes, arrows, volume events and Used by categories are
colour-coded by kind. The view's playback controls float over it; model pickers (Animate, animation, texture) sit at
its top left. Drag the bar under the view to resize it; the height is remembered.

**✦** marks an asset added since the previous build. Hover over the symbol or open the
asset to see its release. The sidebar filter shows all new entries or one release across
the six tabs. It combines with the name search and test visibility. Follow a link outside
the selected release to clear the filter.

A **Used by** panel on the right lists the server assets that use the picked item (NPC roles,
items and blocks, interactions, entity effects, trigger volumes and so on), when there are any;
each entry opens in the Assets tab. Every JSON view is colour-coded, and names of things the
viewer can show are links: a role's `Appearance` opens its model asset, the asset's `Model` opens the model, an
interaction's `SystemId` opens the particle system, and so on.

## Run locally

To generate the indexes and serve the viewer locally, use Python 3 and a browser.

```bash
python3 build_site.py                    # reads Assets.zip, writes site/data and site/assets
python3 -m http.server --bind 127.0.0.1 -d site 8000
open http://localhost:8000
```

`build_site.py --assets <path>` points at a different `Assets.zip`; the default is the launcher
install at `~/Library/Application Support/Hytale/install/release/package/game/latest/Assets.zip`.
`--no-sounds` skips copying the sound files. The Sounds tab still lists the events.
`--no-prefabs` skips the prefab index and conversion. Each build replaces the generated
directories after extraction, so removed assets and files skipped by these options disappear.

The generated `site/data/` and `site/assets/` contain Hypixel's assets. They are git-ignored;
keep them on your machine and check Hytale's terms before publishing them anywhere.

**Open bundle** still accepts a private `.htviewer` file made with
`python3 scripts/pack_viewer.py bundle local.htviewer` after a local build.
For a local web server with generated data, append `?choose=1` to the viewer URL
to open the picker instead.

## Preview and publish the GitHub Pages package

The Pages archive contains the HTML, CSS, JavaScript and `.nojekyll`. To preview it
under a project subpath, extract it into a fresh directory and serve the parent directory.

```bash
python3 scripts/pack_viewer.py pages pages.zip
python3 -m zipfile -e pages.zip preview/hytale-particle-viewer
python3 -m http.server --bind 127.0.0.1 -d preview 8000
```

Open `http://127.0.0.1:8000/hytale-particle-viewer/` and select `Assets.zip`.
The Pages package blocks network requests for game data. Pins and notes stay in browser storage.

For a Pages release, run CI and review the file list with `python3 -m zipfile -l pages.zip`.
Use only the extracted code package as the `gh-pages` branch root after publication approval.

## Updating for a stable Hytale release

For the live viewer, update Hytale and reload the page. Reconnect Assets.zip or the folder,
or select the source again if prompted. The viewer reads the current archive on each import.

For a local compatibility check, use this workflow.

1. Update the local release install and stop the viewer server. Run `python3 build_site.py`
   for a full build. For a standalone archive use
   `python3 build_site.py --assets /path/to/Assets.zip --game-version 0.8.3` with the
   actual version. The launcher layout supplies the version and revision from the adjacent
   `Server/HytaleServer.jar` manifest. Without either source the version is unknown.
2. Check the warnings and `site/data/build.json`. It records the archive SHA-256 and size,
   game version, build options, counts and changes from the previous output in the same
   directory. The first upgrade from older indexes compares counts with an unknown version.
   Compare full builds for release checks. The header shows the version and its tooltip
   shows the archive hash.
   `data/releases.json` tracks introductions by tab and path, including renamed paths.
   The first build establishes a baseline. Rebuild into the same output directory to
   retain markers through patches. A major update such as 0.8 → 0.9 clears earlier
   markers and marks paths added since the last build. Skipping prefabs preserves their
   last full baseline. A partial release label indicates incomplete historical coverage.
3. Restart the local server and reload the page. Check an animated particle, a sound
   and its waveform, a camera shake and overlay, a textured model, a server asset and
   a prefab. Follow an item’s model link and the model’s **Used by** link back. Check
   global search and a volume map. Inspect changed JSON fields when a preview differs.
4. Run `bash scripts/ci.sh` and record the version, count changes, browser checks and
   remaining gaps on the compatibility ticket. Keep generated files local.

The release monitor should search Linear project **P-VET-9** for the exact stable version
across all statuses, including completed tickets. Update the existing compatibility issue
with new release evidence. If absent, create one VET issue titled
`Refresh reference viewer for Hytale <version>` with the release link and this checklist.
Ignore prereleases. For 0.8.3 use VET-232, which covers the 0.8 upgrade.

The full 0.8.3 build has 831 particle systems, 2,565 spawners, 1,576 sound events,
120 camera assets, 14 overlays, 3,252 models, 21,535 asset entries and 10,080 prefabs.
The previous local indexes had 820 systems, 2,534 spawners, 1,569 sounds, 3,201 models,
15,212 asset entries and 9,282 prefabs. Most of the asset increase comes from 6,207
`Server/WorldGen` files. Unnamed trigger volumes use their dictionary keys for links.

## Continuous integration

GitHub Actions runs `bash scripts/ci.sh` on every pull request and on `main`. CI does not
need a Hytale install: it syntax-checks the Python and JavaScript, builds the site from a
synthetic fixture zip, and smoke-tests the served pages. Pull requests should keep that
check green.

Without a local `Assets.zip`, you can still open the viewer against the same fixture:

```bash
bash scripts/serve-fixture.sh
```

Do not commit generated `site/data/` or `site/assets/`, and do not upload game assets to
GitHub Actions artifacts or GitHub Pages.

## How it works

- The live viewer uses `site/index-worker.js` and `site/archive-index.js` to index the
  selected archive in the browser. `site/archive.js` reads ZIP entries on demand.
- For a local build, `build_site.py` writes eight JSON indexes and `build.json`, copies the textures,
  sound files and models they reference from `Common/`, and copies every scanned server and
  cosmetic JSON file to `site/data/json/` for the Assets tab:
  - `particles.json`: `Server/Particles/**/*.particlesystem` and `*.particlespawner`.
  - `sounds.json`: `Server/Audio/SoundEvents/**/*.json`.
  - `screen.json`: `Server/Camera/**/*.json` (camera shakes, camera effects, view bobbing) and
    the `Common/ScreenEffects/*.png` overlays.
  - `references.json`: for each particle system, sound event, camera asset, model, model asset,
    overlay and server asset, the server and cosmetic assets that mention it (trigger volumes in
    instances by volume name). `Server/Prefabs`, `Server/World` and `Server/HytaleGenerator` are
    not scanned.
  - `assets.json`: the list for the Assets tab, with each item's and model asset's `Icon`.
  - `search.json`: each server file's distinct strings up to 120 characters, for the search box.
  - `prefabs.json`: the prefab list and a block index (each block item's `BlockType`, resolved
    through `Parent`: cube face textures, or `CustomModel` and its texture). Each prefab up to
    5 MB is converted to `site/data/prefabs/` as a palette plus a flat list of x, y, z and
    palette index per block, without air, and its spawn markers; the 60 bigger ones in 0.8.3 are only
    listed.
  - `models.json`: every `Common/**/*.blockymodel` with its textures. A texture comes from the
    server or cosmetic assets that pair it with the model (`Texture`, `CustomModelTexture`,
    `GreyscaleTexture`), most used first; failing that, from images beside the model. Animations
    come from the `AnimationSets` of the `Server/Models` assets that use the model (inheriting
    from `Parent`). The model and animation files are copied to `site/assets/` and loaded when picked.
- `site/sim.js` simulates systems, spawners and particles from that JSON.
- `site/render.js` draws the particles as textured quads and the picked model, with an orbit camera.
- `site/sounds.js` is the Sounds tab; `site/screen.js` and `site/shake.js` are the Screen tab;
  `site/models.js`, `site/blockymodel.js` and `site/blockyanim.js` are the Models tab.
- `site/assets.js` is the Assets tab, `site/behaviour.js` its role, interaction and volume cards,
  `site/world.js` its weather, loot, spawn and crafting cards, `site/flow.js` the node views,
  `site/map.js` the instance map, `site/related.js` the Used by panel and `site/links.js` the
  linked JSON views.
- `site/prefabs.js` is the Prefabs tab, `site/search.js` the search box, `site/pins.js` pins and
  notes.
- `site/app.js` is the tabs, the list, the particle details and the controls.

Field meanings come from the documentation strings in the server's asset codecs in the
decompiled server: particles in `com/hypixel/hytale/server/core/asset/type/particle/config/`,
sounds in `server/core/asset/type/soundevent/config/`, camera in `builtin/adventure/camera/asset/`.
The `.blockymodel` layout follows how the Hytale Blockbench plugin
(github.com/JannisX11/hytale-blockbench-plugin) reads it; node transforms also match the
server's `server/core/asset/type/model/BlockyModelBoundsParser.java`.

## Approximations

The game client draws particles and plays sounds and camera effects, and its code is not
available, so the previews are close guesses rather than exact matches. Known gaps:

### Particles

- **Units:** scale is read as blocks; `DampingMultiplier` is read as velocity kept per second.
- **Erosion:** opacity is treated as an alpha cut-off with a soft edge; the in-game glow is not drawn.
- **Distortion:** drawn as a faint grey ghost instead of bending the scene behind it.
- **Not simulated:** `UVMotion` flow maps, soft particles, lighting, block collision,
  intersection highlight, velocity stretch, sprite-frame blending, trail multipliers (the
  preview never moves the system), camera fades.
- **Timing rules:** a burst with no `WaveDelay` fires once; a burst with no `SpawnRate`
  releases its whole `TotalParticles`; a `MaxConcurrentParticles` of 0 means the 512 cap.
- **Duplicate ids:** some ids exist in two folders (usually a `_Test` copy); spawners resolve
  to the one in the system's own top folder first.

### Sounds

- Volume (decibels), pitch (semitones), random ranges, `Probability`, `StartDelay` and
  `Looping` follow the codec docs. Fields left out of an event come from its `Parent`.
- The Volume slider scales every sound; it starts at 25% and the browser remembers it.
- Volume above 0 dB plays at full slider volume (an `<audio>` element cannot go louder).
- **Not simulated:** distance attenuation and 3D position, `SpatialBlend`, audio categories,
  ducking, state bindings, `MaxInstance`, round-robin, `FadeIn`, `MaxStartOffset`,
  `ProbabilityRerollDelay`.
- The files are Ogg Vorbis. If a browser cannot play them, the Sounds tab says so; Chrome and
  Firefox can.

### Screen

- **Units:** `Frequency` is read as radians per second, offsets as blocks and rotations as
  radians, all scaled by the intensity. The intensity defaults to the matching camera
  effect's `Value` (most are 0.05), or 1 when there is none; the box in the details panel
  changes it.
- **Noise:** `Perlin_*` types are one simple 1D gradient noise; easings other than `Linear`
  and `QuadInOut` (the only two in the data) play as `Linear`.
- **View bobbing** plays continuously, as if the player kept moving that way.
- **Camera:** first and third person profiles both shake the same orbit camera.
- **Overlays** are drawn at full opacity, stretched to cover the preview. In game, effects may
  fade, pulse or tint them.
- Weather colour filters and screen tints (`ColorFilters`, `ScreenEffectColors` in
  `Server/Weathers`) are not shown.

### Models

- **Scale:** models under `Blocks/` use 32 units per block, all others 64. The second figure
  comes from the player model's height against its 1.85-block hitbox.
- **Animations:** off by default; the Animate box plays the picked animation set (202 models
  have some). Only the first animation of each set is offered, and when several model assets
  share a model and name the same set, the first by id wins. Looping animations wrap from each
  track's last keyframe round to its first, since most looping tracks stop well before the
  animation's end. `smooth` keyframes are read as Catmull-Rom curves with tangents scaled to
  the keyframe spacing, orientations as quaternions on top of the rest pose, `shapeStretch` as
  stretch factors on the node's own shape. Blending between animations, `shapeUvOffset`
  (unused in the data) and animation speed changes in game are not reproduced.
- **Bare models:** attachments (hair, faces, gear from `Server/Models` `DefaultAttachments`)
  are not added, so a base character can look incomplete; the player's head has no front face
  because the face is an attachment.
- **Colour:** greyscale textures are drawn grey; gradient tints (`GradientSet`) are not applied.
- **Look:** one fixed light; `shadingMode` is only honoured for `fullbright`. Pixels under half
  opacity are cut out, so glass-like parts are either solid or missing.
- 333 models in 0.8.3 have no texture to be found (mostly block structures that take their block's
  textures) and are drawn grey.

### Used by

- Model files and overlays match by path. Ids of particle systems, sound events, camera assets
  and model assets only count under a key that names their kind (`System`/`Particle`, `Sound`,
  `Camera`/`Shake`/`Bobbing`, `Appearance`/`Model`), so a reference under another key is missed.
- NPC roles reach a model through a model asset: the role's `Appearance` names the asset, the
  asset's `Model` names the file. Roles that only inherit an appearance from a template are not
  linked to it.
- Server assets are named by their file name, which is not unique (1,368 names are shared in 0.8.3, such
  as a role and its model asset). An asset name counts when it has an underscore, or under an
  id-like key (`...Id`, `Parent`, `Reference`, `Appearance`). So "used by" can list a file that
  meant another asset of the same name, and a link to a shared name opens the folder the key
  suggests (`NpcType` a role, `Appearance` a model asset and so on), else the first match.

### Behaviour cards

- Rule order follows the server's instruction docs: the first rule whose sensor holds runs and
  ends the list unless it has `Continue` ("then keeps checking the next rules").
- The wording for sensors and actions ("a player is within 24 blocks in line of sight", "start
  timer ... at 30 s") is read from their parameter names, not from the server code. Types
  without wording show as their type and parameters; `‹Name›` is a template parameter.
- A rule that uses a shared component (`Reference`) links to it rather than expanding it.
- A trigger volume's effects run when the conditions with the same event and `Entry` pass
  (verified in the server's `TriggerVolumeTickingSystem`); "rule 2" is `Entry` 1.

### Asset previews

- The model an asset shows comes from its own `Model` and `Texture` (a model asset inherits them
  from `Parent`; the texture only from the asset that sets the model or a child of it), a role's
  `Appearance` model asset, or an item's `Model`/`Texture` or `BlockType.CustomModel`/
  `CustomModelTexture`. Template parameters (`‹Name›`) are not resolved, so such roles show none.

### Flow views

- A role's diagram has a box per state and an arrow per rule that sets a state, from the states
  the rule runs in (its `State` sensors, or its parent rule's). Rules that keep the state are
  listed in the state's box. A state written `.Sub` is read as a sub-state of the main state it
  is used in (`Combat` + `.Sub`); this reading comes from the data, not the server code.
- A variant draws its template's rules (following `Reference` up to six levels), with each
  `{"Compute": "Name"}` replaced by the variant's `Modify` value or the template's parameter
  default when that is a plain value. Shared rule components are not expanded.
- A volume's flow goes one hop out: volumes and interactions whose signals it listens for (with
  the NPC roles that run those interactions and the volumes that spawn them), and the volumes it
  signals, enables or disables, the NPCs it spawns, and the interactions those NPCs run that
  signal volumes in the instance. Signals match by name and `MatchKey` tag; distances (`Radius`)
  are ignored, so a far volume with the same signal name shows too. More than eight targets of
  one effect fold into a "+N more" box.
- Labels longer than a few words are numbered on the arrow and listed under the view.

### Loot, spawns and crafting

- Drop chances follow the server's `ItemDropContainer` classes: in a Multiple each child drops
  when its `Weight` beats a roll out of 100 (so `Weight` is a percent chance, 100 by default); a
  Choice picks one child by `Weight` against the total, `RollsMin` to `RollsMax` times.
- "Dropped by" goes one step: the drop lists naming the item and the roles using those lists
  (`DropList`), not lists nested in other lists. A role's `DropList` or `Appearance` set through
  its own template parameters is resolved.
- The crafting view shows at most 16 recipes per item. A recipe that only uses the item shows
  that input alone, not its other ingredients. Resource-type inputs ("any item of type") link to
  the resource type, not to the items in it.

### Instance map

- Volumes are drawn from their `Position` and `Shape`; rotation is not applied. In the side view
  a cylinder is drawn centred on its `Center`, since the data does not say where its height
  starts. Points come from the instance's `PointData.json`.

### NPC look

- Attachments come from the model asset's `DefaultAttachments` (not `RandomAttachmentSets`); an
  attachment root named like a bone takes that bone's place and turn, as the Hytale Blockbench
  plugin attaches pieces. Gradient tints are not applied.
- Attached particles run at their `TargetNodeName`; `PositionOffset` is read as blocks, and
  `Scale` and `RotationOffset` are not applied.

### Prefabs

- Block `rotation` codes are not decoded, so rotated logs, rails and models face their default
  way. Block models are placed with their origin at the bottom centre of their block. Blocks
  with no cube textures or model in their `BlockType` (such as fluids) are counted as "not
  drawn". Faces are hidden only against blocks whose `Opacity` is unset or `Solid`.
