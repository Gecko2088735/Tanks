# Tanks

A top-down tank arena game by Swiftness. Everything (art, sound, music) is made with code.

## Play
- Move: W A S D or arrow keys
- Aim: mouse
- Fire: left click
- Drop a mine: B
- Pause: P or Esc
- Mute: M
- Fullscreen: F11 (on a Mac, the green window button also works)

## Online (co-op and 1v1)
Co-op runs inside the app. There is no website to visit. The two games talk through a small relay
server (in the `server` folder) that has to be online.

1. Put the relay server online once (free): see `server/README.md` and `render.yaml`.
2. Player 1: Online, then Co-op or 1v1, type the server address, click Host a Game, and share the 5 letter code.
3. Player 2: Online, then the same choice, type the same server address, type the code, click Join Game.

You share the lives. A mission fails when both players are down. The host picks when to go on.

## Develop
```bash
npm install
npm start        # run the game
npm test         # simulation and rules tests
npm run shots    # launch the app on a virtual display and save screenshots (needs xvfb)
npm run coopcheck # two real game windows play together through a local relay (needs xvfb)
npm run dist     # build the Windows installer and portable exe
npm run dist:mac # build the macOS dmg files (run this on a Mac)
```

The simulation in `src/shared` has no drawing code. It takes input commands and produces plain state,
runs at 60 ticks per second, and uses a seeded random number generator.
All tunable numbers are in `src/shared/config.js`.

## 1v1 modes
The host picks the mode, then the map and the sliders. You are always blue on your own screen.
- Classic 1v1: one tank each.
- Points: One Pick: 3 rounds, buy tanks once before round 1.
- Points: Every Round: buy new tanks each round, rounds can be changed.
- Custom: choose rounds, buying (off, once, every round), points and mines.
The start points swap every round and keep swapping across rematches.
