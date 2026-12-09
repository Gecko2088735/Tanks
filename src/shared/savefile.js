/* Reads and writes the save file. Node only (used by the main process and tests). */
'use strict';
const fs = require('fs');
const path = require('path');
const SAVE = require('./save');

function load(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return SAVE.sanitize(JSON.parse(text));
  } catch (e) {
    if (e.code !== 'ENOENT') {
      try { fs.copyFileSync(file, file + '.bad'); } catch (e2) { /* ignore */ }
    }
    return SAVE.defaultSave();
  }
}

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(SAVE.sanitize(data), null, 2));
  fs.renameSync(tmp, file);
}

module.exports = { load, write };
