# Tanks co-op relay

A tiny server that pairs two players and passes their messages along. It does not run the game.

Run it on your own computer to test:

```bash
cd server
npm install
node relay.js
```

Then type `ws://localhost:8080` as the server address in the game (Co-op screen).

To put it online for free, use the `render.yaml` file in the main folder with Render (see the main README).
