# Decisions

Choices made while building, with the reason. Newest thinking wins where two entries touch the same thing.

## World
- **6.1 km square, baked once.** The Hollow Range is generated offline (`tools/bake-*.mjs`) into about 3 MB of height, material and trail data, so every phone rides exactly the same mountain and Line Hunter times are comparable.
- **Four peaks plus a hidden fifth.** Hearth Hill (family front side), The Anvil (north face), Mount Halo (alpine bowl), Hollowback (hike or heli). The Thimble opens through The Forgotten Single once you have found the three missing chairlift parts.
- **Far mountains.** Everything inside the square is rideable terrain. The outermost skyline ring is backdrop only.
- **25 trails, 35 km, 12 ways up.** Two double blacks (Tongs, Eclipse) are roped off until a big storm fills them in.
- **Names.** "Corona" and "Secret Stash" were renamed Penumbra and Cold Storage late on, because both were too close to real brands. Internal ids kept their old names.

## Time
- **One mountain hour is five real minutes.** A full 8:30 to 4:00 day is about 38 minutes if you ride all of it. You can call it a day early.
- **A season is 35 days:** early (1 to 6), mid-winter (7 to 24), spring (25 to 35). Then the video part, then a new season.
- **Powder Day** falls on one random day of each week.

## Feel
- **Physics runs at a fixed 120 Hz** in plain TypeScript with no engine, separate from drawing, so a slow phone rides the same as a fast one.
- **Turn radius comes from sidecut and edge angle.** Skidding costs speed, carving does not, and there is no boost anywhere.
- **Halfpipe airs go straight up.** Pure ballistic launch threw riders onto the deck, so speed leaving the lip is turned vertical and the landing drifts just inside the wall.
- **Landings after jumps have long run-outs.** Short ones bounced riders straight into the next feature.
- **Light assist** squares you up a little in the air and checks speed before a kicker. It lets go the moment you lean forward. Off scores most, Full scores least.

- **Brakes are strong:** about 2 seconds to stop from 65 km/h, even on a steep run.
- **Braking holds the edge you are sliding on.** A thumb that wanders across the middle no longer swaps edges under a sliding board, which had caused unfair falls. Asking firmly for the other side swings through straight first. Real edge catches still happen with assist off.
- **A stopped board stays stopped,** even on ice, and a Push off button appears after a couple of seconds.

- **Steering is direct.** Thumb distance maps straight to edge angle, and the turn is capped at the grip the snow has left, so pushing harder never turns you less. With assist off you can still overcook it.
- **A held turn settles into a traverse** (light and full assist) instead of circling back up the hill. A hard carve costs speed, so turning is how you slow down.
- **Knees soak up small bumps.** If the snow drops away less than half a metre the board follows it down. Built jumps always launch you.
- **The camera is locked behind you.** It follows your line of travel closely in turns, jumps and crashes, always centred, and never dodges: branches between it and you thin out so you can always see yourself. Filmer and helmet views are only in Settings (or C on a keyboard); the two-finger tap that switched views is off by default because two busy thumbs set it off by accident.
- **Rewind is only offered after a crash or a fall of 6 m or more** off something that is not a built jump. It goes back at least 2 seconds and 12 m (30 m for a cliff) and resumes at 30 km/h or less. Points and time from the undone part go too; the crash still counts against "no bails" goals. Not available in contests, races, the lesson, or an avalanche.

## Cliff tape
- **"Deadly" is measured, not guessed.** Ten riders are sent over every lip beside every run at 40 to 70 km/h. If at least three in four of the real falls end in a crash, that edge gets tape. That came to 34 stretches, about 11 km, on 13 runs.
- **It stands 6.8 m back from the lip and up to 11 m on fast sections.** On narrow ridges it gives up some of that, never below about 6 m, so there is still a run to ride.
- **Never on anything meant to be ridden:** built drops, pillows, Line Hunter lines and other runs are excluded. Side hits that stood at a cliff edge moved inside the tape.
- **Orange now means one thing.** The old orange corner ropes are gone, and storm-closure ropes are blue with red discs.
- **It holds a lean and lets go of a hit.** Closing on it slower than about 9 km/h bends it; faster snaps it and costs a few km/h at most.
- **"Storm reset" means the morning of a storm day or a powder day.** Until then a tear is saved, even if you close the game.
- **A ghost's tears last for that race only,** so racing one never leaves your own hill damaged. Rivals and crashes tear it for real. Other guests turn before it.
- **It has dark slanted bars, flying tails and dark-banded canes** so it does not rely on colour, and storm haze hides it less than other things.

## Look
- **WebGPU first, WebGL2 fallback,** same shaders for both (three.js node materials).
- **No downloaded textures or models.** Snow, rock, bark, faces, clothes and board art are generated on the phone at start-up. That keeps the first load at 3.6 MB.
- **Interface looks like painted trail signs:** spruce enamel, white keyline, rope orange. Trail ratings always have a shape as well as a colour.

## Sound
- **All synthesised.** Board, wind, lifts and six original music tracks are made live in the browser. Nothing is sampled or licensed.

## Frame rate
- **The game measures itself.** It drops resolution, shadow size, particles and draw distance until it holds 60. If a phone cannot hold 60 it locks to an even 30, because a steady 30 feels better than a wobbling 45. Settings can override.

## Social
- **Ghost links carry the whole run in the address.** No server, no accounts. About 2,700 characters for a 100 second run, which most messaging apps accept.
- **Leaderboards are against the regulars on the mountain,** not other people, because a real online board would need a server and accounts.

## Safety and tone
- **Avalanches use an airbag.** Being caught is dramatic and funny, never grim.
- **Money is in-game only.** There is no shop connected to anything real.
