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

## Co-op (2 players online)
Co-op runs inside the app. There is no website to visit. The two games talk through a small relay
server (in the `server` folder) that has to be online.

1. Put the relay server online once (free): see `server/README.md` and `render.yaml`.
2. Player 1: Co-op, type the server address, click Host a Game, and share the 5 letter code.
3. Player 2: Co-op, type the same server address, type the code, click Join Game.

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
