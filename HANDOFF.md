# Cold Smoke: hand-off

**Play it:** https://cold-smoke-2.vercel.app (open on a phone, turn it sideways, then Share, Add to Home Screen)

That address is public to anyone who has it. It redeploys by itself on every push to this branch.

## Run it yourself
Needs Node 22 or newer.

```
npm install
npm run dev        # live version, also reachable from a phone on the same Wi-Fi
npm run build      # finished site in dist/
npm run preview    # serve dist/ at http://localhost:4173
npm run typecheck
npm test           # 71 physics, trail and tape tests, a few seconds
```

`dist/` is plain static files and works on any web host that uses https. Offline mode and installing need https.

Browser tests need Playwright (`npm i -D playwright`, then `npx playwright install chromium`). With `npm run dev -- --port 5199` running:

| Test | What it proves |
|---|---|
| `node tests/e2e/lesson.cjs` | A new player finishes the lesson with real touch events |
| `node tests/e2e/layout.cjs` | Every screen fits small, notched and large-text phones |
| `node tests/e2e/features.cjs` | Ghost links, clips, photo, lifts, collectibles, one-handed mode |
| `node tests/e2e/events.cjs` | Contests, races and Line Hunter run to a result |
| `node tests/e2e/camera.cjs` | The camera stays behind and centred in turns, stops, jumps, trees and the halfpipe, and trees never hide you |
| `node tests/e2e/rewind.cjs` | Rewind appears after crashes and big falls only, and lands you with room to stop |
| `node tests/e2e/tape.cjs` | Cliff tape tears, stays torn, comes back after a storm or a rewind, and matches in ghosts and clips |
| `node tests/e2e/rotate.cjs` | The picture keeps its shape when the phone turns or the browser bars move |
| `node tests/e2e/wild.cjs` | Avalanches, caves, storm-only runs, tilt steering |
| `node tests/e2e/season.cjs 37` | A whole season without a crash, save survives a reload |
| `node tests/e2e/scaler.cjs` | Quality settles on five modelled phones |
| `node tests/e2e/perf.cjs` | Game logic time in heavy snow |
| `node tests/e2e/load.cjs` | A dropped download is retried, and a failed load says so (uses `dist/`) |
| `node tests/e2e/offline.cjs` | Install, offline start and load time (uses `dist/`, so build first) |

## Controls
| Touch | Does |
|---|---|
| Left thumb sideways | Lean onto an edge. Further is more edge |
| Left thumb forward or back | Weight on nose or tail. Straight back and hold to brake |
| Right thumb down, then flick up | Load, then ollie. Off a lip it adds height |
| Right thumb flick in the air | Sideways spins, up and down flips |
| Hold a corner in the air | Four grabs. Hold longer to tweak |
| Settings, Riding | Camera: behind (default), filmer or helmet |

Keyboard: A D lean, W S weight, Space load and pop, arrows spin and flip, U J O L grabs, C camera, Esc pause, F photo. Game controllers work too. All of it can be remapped in Settings.

## What is done
- **Feel:** edge-based board physics, seven snow surfaces that ride, sound, spray and buzz differently, tracks that last the session, ragdoll bails.
- **Cliff tape:** orange tape in front of every edge with no safe landing; it bends, snaps, stays torn until the next storm and comes back on a rewind.
- **Tricks:** spins, flips, corks, grabs with tweaks, rails, boxes, butters, five-part judging, flow meter, combos.
- **Mountain:** four peaks plus a secret one, 25 trails, 12 ways up ridden in real time, village, park, halfpipe, boardercross, caves, avalanches, storms, day and season cycle, traffic, grooming, snowmaking and avalanche control.
- **Game loop:** levels, three skill trees, 21 pieces of gear with tradeoffs, board graphic editor, daily report, Powder Days, weekly contests, leaderboards.
- **Career:** six sponsors, contest tour to a World Final, four rivals, season video part.
- **Polish:** ten Line Hunter lines, 23 collectibles, photo mode, ghost links, Slam of the Day, two-minute lesson, one-handed mode, tilt, subtitles, colourblind-safe colours, text size, offline install.

## Your phase checks
| Check | Result |
|---|---|
| Frame rate on a mid-range phone in heavy snow | **Not proven.** See below |
| Touch-only controls, notches, rounded corners | Passed with emulated touch and safe areas |
| New player lands a jump in under 3 minutes | Passed: a scripted player finished the lesson in 40 to 69 seconds |
| Progress survives, works offline | Passed |
| No real brands, resorts, riders or music | Every name reviewed by hand. Not a legal search |

## Known issues and limits
1. **Real phone frame rate is unmeasured.** This was built on a machine with no graphics card, so nothing here is a true phone reading. What was measured: game logic takes about 3 ms a frame (6 ms at worst 5%) on a processor slowed four times, with about 85 draw calls and 470,000 to 720,000 triangles. The quality scaler was tested against modelled phones, not real ones. **This is the first thing to check.** Turn on Settings, Picture, Show frame rate for a live readout while you ride.
2. **Never run on a real iPhone or in Safari.** Only Chromium was available. Sound start, full screen and tilt permission are written to Apple's rules but untested there.
3. **iPhones do not let web pages vibrate.** Haptics work on Android only.
4. **iPhone may clear progress** if the game is only used in a browser tab and left alone for a week. Adding it to the Home Screen avoids that.
5. **Slow 4G misses the 10 second target.** Menu is up in 7.1 s at 9 Mbps and 10.8 s at 4 Mbps.
6. **Tuning was done by numbers, pictures and scripted riders,** not by a person holding a phone. Expect to want small changes to thumb sensitivity and jump timing.
7. Riders on distant chairs are simple figures and look blocky if you zoom in with photo mode.
8. **The name.** "Cold smoke" is common ski slang for dry powder, and other products use it. Worth a trademark check before selling anything.

## What I would do next
1. Ride it on two or three real phones and adjust the quality levels in `src/render/engine.ts`.
2. Hand-feel pass on turning, pop and landings: `src/sim/params.ts` and `src/sim/rider.ts`.
3. Split the mountain data so slow connections reach the menu sooner.

## Where things live
| Folder | Holds |
|---|---|
| `src/sim` | Board physics, autopilot |
| `src/world` | Terrain, trails, lifts, features, snow state |
| `src/render` | Everything drawn |
| `src/game` | Day, scoring, progression, events, lifts, avalanches, replays |
| `src/ui` | Menus and dashboard |
| `src/audio`, `src/input` | Sound, touch, keyboard, controller, tilt |
| `tools` | Mountain generator, cliff tape finder (`npm run bake:tape`), offline packager |

Choices and their reasons are in `DECISIONS.md`.
