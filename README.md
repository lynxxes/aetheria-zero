# AETHERIA: ZERO — 8-Bit Autonomous Offline MMO

A standalone, 100% offline-first Progressive Web App (PWA) functioning as a **zero-player 8-bit MMORPG digital terrarium**, blending the bustling town-square culture, vending lanes, sitting-to-regen lawns, and pixel emotes of *Ragnarok Online* with the liminal Chaos Gates and frontier anomalies of *.hack//*.

## Strict Zero-Play Watcher Philosophy
There are no player controls, resource-granting buttons, or intervention mechanics. You are strictly a passive **Watcher**: pan, zoom, follow agents, read the live Server Ticker and Chronicle, listen to the procedural soundtrack, and watch the autonomous shard evolve.

## Highlights
- **Zero External Assets:** Every 8×8, 16×16, 24×24, and 32×32 sprite is procedurally baked on boot from pixel-matrix definitions onto an offscreen HTML5 Canvas 2D sprite atlas (`image-rendering: pixelated`).
- **5-Axis Procedural World & Expansion:** Deterministic 32×32 chunks derived from `elevation`, `moisture`, `temperature`, `fertility`, and `aether` Simplex noise—producing Root Town (`0,0`), Plains, Temperate Forests, Snow Lands (`Ice Wolf` / `Frost Golem`), Rainforests (`Exotic Herbs`), Deep Ocean, sandy Palm Islands, and deterministic Macro-Landmarks (**Sunken Water Temple**, **Rainforest Ziggurat**, **Frozen Keep**). Includes lightweight maritime traversal (shoreline `Dock` deltas + 16×16 `boat` sprites), Desire Paths (`grass → dirt → cobble`), Pioneer Outpost expansion (scaling from 150 up to 1,500 agents with a hardwired `<20%` tree-density sapling conservation rule), and threshold-only Biome Evolution.
- **Autonomous MMO Simulation:** Staggered 1.5–3.0s Utility AI, `SpatialHash` neighbor indexing, viewport-culled off-screen statistical ticks with walkable-tile re-entry, bump-to-attack combat, loot beams, Regional Market Ledger (`[0.5×, 2.5×]` supply/demand pricing), Merchant Vending Lanes, Town Forge (`+0 → +7` gold sinks), offline Town Chat grammar (max 4 simultaneous bubbles), 8 pixel emotes, Guild Charters, 15s Plaza Weddings, 3-word Chaos Gate Dungeon parties, 24×24 MVP Field Bosses with 10-minute clickable Tombstones, evolving tethered Pets, Level-99 Legacy Retirement into golden Memorial Statues, and zero-fanfare outer-frontier Anomalies.
- **30-Track Dynamic JRPG Soundtrack:** 4-channel dual-deck Web Audio API synthesizer routed through a `DynamicsCompressorNode` and `120ms` stereo delay, polling the viewport every `500ms` across a 6-tier priority hierarchy with a `3.5s` anti-whiplash lock and `2.0s` equal-power crossfades. Muted by default.
- **Offline Persistence & Δt Catch-Up:** Dual-slot atomic IndexedDB (`aetheria_zero_db`) with native `CompressionStream('gzip')`, 10-minute discrete macro-tick offline catch-up (up to 72h, press `Shift+O` to simulate +6h), Server Chronicle Drawer, and a cache-first PWA Service Worker.

## Local Development
```bash
npm install
npm run dev
npm run build
```

## Controls (Passive Watcher Only)
- **Drag / Touch Pan & Scroll / Pinch Zoom:** Explore freely with Close / Mid / Far Zoom-Level Detail (LOD).
- **Click Agent / Tombstone / Wanderer:** Open Lock-On Follow Cam & Telemetry Card (`Esc` to release).
- **`0` / `Home`:** Glide back to Root Town Plaza.
- **`Shift + O`:** Trigger a simulated +6 Hours Offline catch-up pass (36 macro-ticks).
