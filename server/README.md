# Tanks co-op relay

A tiny server that puts up to four players in one party and passes their messages along. It does not run the game. Version 2 of this server is needed for the new party screen, so redeploy it after updating the game.

Run it on your own computer to test:

```bash
cd server
npm install
node relay.js
```

Then type `ws://localhost:8080` as the server address in the game (Online screen).

To put it online for free, use the `render.yaml` file in the main folder with Render (see the main README).
