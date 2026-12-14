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

## Online parties (up to 4 players)
Online play runs inside the app. There is no website to visit. The games talk through a small relay
server (in the `server` folder) that has to be online. After you update the game, the relay server
has to be updated too (it is a new version): see `server/README.md` and `render.yaml`.

1. Put the relay server online once (free).
2. Player 1: Online, type the server address, click Create a Party, and share the 5 letter code.
3. Players 2 to 4: Online, type the same address and the code, click Join a Party.

In the party screen:
- Click Edit profile to change your name and picture. They are saved on your computer.
- The host can hand the party to someone else, make a co-host, remove a player, and set teams (A or B).
- A co-host can pick and set up a game, but the host has to approve it. A co-host can never remove or replace the host.
- Choose Game offers: Co-op Levels, Co-op Pick Tanks (each player starts as a tank the host picks), and 1v1 or team battles.
- In a game, hold Back to Party for 3 seconds in the pause menu to leave. Everybody goes back to the party.
- If a player tabs out the game keeps running. If someone is gone for 10 seconds a Leave Game button appears.

Co-op starts with 2 lives that all players share. A mission fails when everybody is down.

## Develop
```bash
npm install
npm start        # run the game
npm test         # simulation and rules tests
npm run shots    # launch the app on a virtual display and save screenshots (needs xvfb)
npm run partycheck # four real game windows play together through a local relay (needs xvfb)
npm run dist     # build the Windows installer and portable exe
npm run dist:mac # build the macOS dmg files (run this on a Mac)
```

The simulation in `src/shared` has no drawing code. It takes input commands and produces plain state,
runs at 60 ticks per second, and uses a seeded random number generator.
All tunable numbers are in `src/shared/config.js`.

## 1v1 and team battles
The host (or a co-host) picks the mode, then the map and the sliders. There are 4 pages of 8 maps.
You are always blue on your own screen. With 3 or 4 players the party splits into team A and team B.
- Classic: one tank each.
- Points: One Pick: 3 rounds, buy tanks once before round 1.
- Points: Every Round: buy new tanks each round, rounds can be changed.
- Custom: choose rounds, buying (off, once, every round), points and mines, and build your own map in the Map Editor.
  The map you draw is used for the whole match. Tanks you place belong to Start 1 or Start 2.
  Save up to 8 maps with Save Map, then use Load Map to open them (click one to load it, X twice to delete it).
  Every battle mode can use your own map: press Custom Map on the first page of maps.
The start points swap every round and keep swapping across rematches.
If both players are gone and the leftover tanks cannot reach each other, or nobody has died for a minute,
Sudden Death starts: everyone is visible and bullets bounce for ever, so somebody always wins.

## Admin
The ADMIN button (code protected) is on the main menu, the pause menu (also online, where its actions
are shared with everybody) and the map screen, where it raises the limits for rounds, points and tanks.

## Statistics
The Statistics button on the main menu shows Solo and Multiplayer numbers and your recent games.

## Tutorial, achievements, map codes and updates
- Tutorial: the main menu has a Tutorial button. It walks you through moving, aiming, shooting and mines on a round where you cannot lose. Nothing from it counts in your statistics.
- Achievements: 17 of them, shown on the Statistics screen under the Achievements tab. A gold message appears when you unlock one.
- Map codes: on the My Maps screen press Code next to a saved map to copy its code. A friend pastes it into the box on their My Maps screen and presses Import.
- Updates: the game asks GitHub for the newest release when it starts, and Options has a Check for updates button. If a newer version exists a gold button appears on the main menu that opens the download page. The game never installs anything by itself.
- In co-op the host and any co-host can press Next Mission to send everybody to the next level.
