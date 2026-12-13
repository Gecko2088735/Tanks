/* Tanks: all tunable constants live here. No drawing, no DOM. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});

  // Speeds are in tiles per second.
  var SPEED = { immobile: 0, low: 1.4, normal: 2.5, high: 3.9, extreme: 4.8 };

  var CONFIG = {
    title: 'Tanks',
    creator: 'Swiftness',

    // Co-op: the relay server address people use by default (they can type another one). Empty means ask.
    net: { defaultServer: 'wss://tanks-relay.onrender.com', inputDelayTicks: 6 },

    tickRate: 60,
    // Full grid including the dark border ring. Playable interior is (w-2) by (h-2).
    grid: { w: 24, h: 16 },
    tilePx: 48,
    hudPx: 48,

    tankRadius: 0.38,
    bulletRadius: 0.07,
    bulletCancelRadius: 0.25,
    // Ticks before a bullet can hit its own shooter (stops muzzle self hits).
    bulletSelfGrace: 14,
    freezeTicks: 70,           // short pause at mission start before anyone can act
    endDelayTicks: 80,         // delay between the last kill and the result
    whiteInvisibleAfter: 240,  // ticks after the freeze ends

    mine: {
      fuseSeconds: 12,          // longest a mine can tick before it goes off
      proximitySeconds: 3,      // when an enemy comes close the mine goes off in this long instead
      proximityRadius: 2.5,     // tiles. Only the other team sets this off. It can shorten the fuse, never lengthen it.
      blastRadius: 2.0,        // tiles
      blockRadius: 1.7,        // oak blocks whose center is this close to a blast break
      triggerRadius: 0.3,      // a bullet this close to a mine sets it off
      blastTicks: 36           // how long the blast effect stays in the state
    },

    // Extra lives are a reward for beating the hard missions listed here (uneven on purpose).
    lives: { start: 3, coopStart: 2, rewardMissions: [13, 28, 40, 48, 63, 78, 94, 111] },

    medals: [
      { id: 'bronze', name: 'Bronze', tanks: 40, color: '#c8814a' },
      { id: 'silver', name: 'Silver', tanks: 100, color: '#c9ced6' },
      { id: 'gold', name: 'Gold', tanks: 220, color: '#f2c230' },
      { id: 'platinum', name: 'Platinum', tanks: 400, color: '#9fe3f2' }
    ],

    missions: {
      total: 120,
      actOne: 40,              // the hand built opening campaign; clearing the last one earns Gold
      openAtStart: 40,         // missions open in Level Select before the first act is beaten
      // [first mission, enemy count] for normal (random) missions
      countBreakpoints: [[41, 5], [54, 6], [81, 7], [101, 8], [111, 9]],
      // Arenas that random missions never use (the tiny and wide open ones):
      randomArenaExclude: [1, 2, 3, 4, 27],
      randomMinSpawnDistance: 7
    },

    player: {
      speed: 3.4,
      maxBullets: 5,
      maxMines: 2,
      bounces: 1,
      bulletSpeed: 6.5,
      cooldownTicks: 7,
      mineCooldownTicks: 18,
      bodyTurn: 11,       // radians per second
      colors: [
        { body: '#2a5bd7', dark: '#16348a', light: '#6f98f5', turret: '#3f72ee' },
        { body: '#d93a3a', dark: '#8c1c1c', light: '#f58a8a', turret: '#ee5252' },
        { body: '#e08a1e', dark: '#8a500a', light: '#f7c37a', turret: '#f09a30' },
        { body: '#d95fa8', dark: '#8a2a66', light: '#f5a8d3', turret: '#ea78bb' }
      ]
    },

    // Enemy tank table. Colors and rules follow the community data in the brief.
    enemies: {
      brown: {
        name: 'Brown', first: 1, speed: SPEED.immobile, maxBullets: 1, bounces: 1, maxMines: 0,
        shot: 'bullet', bulletSpeed: 6.0, cooldownTicks: 150, turretTurn: 1.6, bodyTurn: 3,
        smarts: 'Low', colors: { body: '#9a6330', dark: '#5c3a17', light: '#c58a50', turret: '#b07840' }
      },
      grey: {
        name: 'Grey', first: 2, speed: SPEED.low, maxBullets: 1, bounces: 1, maxMines: 0,
        shot: 'bullet', bulletSpeed: 6.0, cooldownTicks: 120, turretTurn: 2.2, bodyTurn: 4,
        smarts: 'Low', colors: { body: '#8d949b', dark: '#575d63', light: '#bcc3c9', turret: '#a3abb2' }
      },
      teal: {
        name: 'Teal', first: 9, speed: SPEED.low, maxBullets: 1, bounces: 0, maxMines: 0,
        shot: 'rocket', bulletSpeed: 11, cooldownTicks: 100, turretTurn: 4.5, bodyTurn: 4,
        smarts: 'Normal-High', colors: { body: '#23a99c', dark: '#12665e', light: '#6fd9cd', turret: '#35c1b3' }
      },
      yellow: {
        name: 'Yellow', first: 15, speed: SPEED.high, maxBullets: 1, bounces: 1, maxMines: 4,
        shot: 'bullet', bulletSpeed: 6.2, cooldownTicks: 110, turretTurn: 3, bodyTurn: 8,
        smarts: 'Extremely low', colors: { body: '#e4be22', dark: '#8f7410', light: '#f8e27a', turret: '#f1d04a' }
      },
      red: {
        name: 'Red', first: 20, speed: SPEED.normal, maxBullets: 3, bounces: 1, maxMines: 0,
        shot: 'bullet', bulletSpeed: 6.5, cooldownTicks: 28, turretTurn: 5, bodyTurn: 6,
        smarts: 'Normal', colors: { body: '#cf3a30', dark: '#7e1a14', light: '#f08a82', turret: '#e24d42' }
      },
      green: {
        name: 'Green', first: 24, speed: SPEED.immobile, maxBullets: 2, bounces: 2, maxMines: 0,
        shot: 'rocket', bulletSpeed: 8.5, cooldownTicks: 55, turretTurn: 6.5, bodyTurn: 3,
        smarts: 'Extremely high', colors: { body: '#38983f', dark: '#1d5a22', light: '#7fd286', turret: '#4bb352' }
      },
      purple: {
        name: 'Purple', first: 29, speed: SPEED.high, maxBullets: 5, bounces: 1, maxMines: 2,
        shot: 'bullet', bulletSpeed: 6.8, cooldownTicks: 22, turretTurn: 6, bodyTurn: 8,
        smarts: 'High', colors: { body: '#8445c0', dark: '#4a2272', light: '#c192ee', turret: '#9a5ad6' }
      },
      white: {
        name: 'White', first: 37, speed: SPEED.normal, maxBullets: 5, bounces: 1, maxMines: 2,
        shot: 'bullet', bulletSpeed: 6.5, cooldownTicks: 26, turretTurn: 4.5, bodyTurn: 6,
        smarts: 'Normal-Low', colors: { body: '#eeeeee', dark: '#9a9a9a', light: '#ffffff', turret: '#dcdcdc' }
      },
      black: {
        name: 'Black', first: 63, speed: SPEED.extreme, maxBullets: 2, bounces: 0, maxMines: 2,
        shot: 'rocket', bulletSpeed: 12, cooldownTicks: 45, turretTurn: 8, bodyTurn: 10,
        smarts: 'Extremely high', colors: { body: '#2b2b32', dark: '#101014', light: '#5b5b66', turret: '#3a3a44' }
      }
    },

    // Order used in menus and for the music layers.
    enemyOrder: ['brown', 'grey', 'teal', 'yellow', 'red', 'green', 'purple', 'white', 'black']
  };

  if (isNode) module.exports = CONFIG; else TK.config = CONFIG;
})();
