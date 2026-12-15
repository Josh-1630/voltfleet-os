#!/usr/bin/env node
/* Writes the MapTiler key into the PUBLISHED copy of js/config.js at deploy time, so the key never sits in the repository.
   Usage (in the deploy job, on the staged _site folder):  MAPTILER_KEY=... node tools/set-map-key.cjs _site/js/config.js
   - No key set: leaves the file alone; the maps use `fallback` (CARTO) and the job carries on.
   - A key that doesn't look like a MapTiler key: stops the deploy rather than write it into a script.
   The key's value is never printed. */
'use strict';
const fs = require('fs');

const MARK = "key: '', // filled in at deploy time; leave empty here";

function setKey(src, key) {
  if (!key) return { src, changed: false, note: 'MAPTILER_KEY is not set: street maps use the fallback provider (CARTO).' };
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(key)) throw new Error('MAPTILER_KEY does not look like a MapTiler key (letters, digits, - and _ only). Nothing was written.');
  const at = src.indexOf(MARK);
  if (at < 0 || src.indexOf(MARK, at + 1) >= 0) throw new Error('js/config.js must contain the map key placeholder exactly once. Nothing was written.');
  return { src: src.slice(0, at) + `key: '${key}',` + src.slice(at + MARK.length), changed: true, note: 'MapTiler key written into the published config.' };
}

if (require.main === module) {
  const file = process.argv[2];
  if (!file) { console.error('usage: node tools/set-map-key.cjs <path to published js/config.js>'); process.exit(2); }
  try {
    const r = setKey(fs.readFileSync(file, 'utf8'), (process.env.MAPTILER_KEY || '').trim());
    if (r.changed) fs.writeFileSync(file, r.src);
    console.log(r.note);
  } catch (e) { console.error(e.message); process.exit(1); }
}
module.exports = { setKey, MARK };
