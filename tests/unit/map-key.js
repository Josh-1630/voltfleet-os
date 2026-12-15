// The deploy step that writes the MapTiler key into the published config (tools/set-map-key.cjs).
const { ROOT } = require('../lib.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path'); const { execFileSync } = require('child_process');
const { setKey, MARK } = require('../../tools/set-map-key.cjs');
let f = 0; const ok = (c, m) => { if (!c) f++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const src = fs.readFileSync(ROOT + '/js/config.js', 'utf8');
const KEY = 'TESTONLY_notarealkey_1234';

ok(src.split(MARK).length === 2, 'the repository config holds the placeholder exactly once (no key committed)');
ok(/provider: 'maptiler'/.test(src) && /fallback: 'carto'/.test(src), 'config: MapTiler for launch, CARTO as the fallback');
const none = setKey(src, '');
ok(!none.changed && none.src === src, 'no key: file left as it is');
const set = setKey(src, KEY);
ok(set.changed && set.src.includes(`key: '${KEY}',`) && !set.src.includes(MARK), 'a key: written in place of the placeholder');
ok(set.src.length - src.length === `key: '${KEY}',`.length - MARK.length, 'nothing else in the file changes');
for (const bad of ["abc'; alert(1); '", 'short', 'has space in it 12345', 'x'.repeat(200), 'line\nbreak_0123456789']) {
  let threw = false; try { setKey(src, bad); } catch (e) { threw = !e.message.includes(bad); }
  ok(threw, `rejected without echoing it: ${JSON.stringify(bad.slice(0, 24))}`);
}
let threw = false; try { setKey(set.src, KEY); } catch (e) { threw = true; } ok(threw, 'refuses a file without the placeholder');

// the command as the deploy job runs it
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-mapkey-')); const file = path.join(dir, 'config.js'); fs.writeFileSync(file, src);
const out = execFileSync('node', [ROOT + '/tools/set-map-key.cjs', file], { env: { ...process.env, MAPTILER_KEY: KEY } }).toString();
ok(fs.readFileSync(file, 'utf8').includes(`key: '${KEY}',`) && !out.includes(KEY), 'command: writes the key and never prints it');
fs.writeFileSync(file, src);
let code = 0, errOut = ''; try { execFileSync('node', [ROOT + '/tools/set-map-key.cjs', file], { env: { ...process.env, MAPTILER_KEY: "bad'key" }, stdio: 'pipe' }); } catch (e) { code = e.status; errOut = String(e.stderr); }
ok(code === 1 && !errOut.includes("bad'key") && fs.readFileSync(file, 'utf8') === src, 'command: a malformed key stops the deploy, unprinted, file untouched');
fs.rmSync(dir, { recursive: true, force: true });
process.exitCode = f ? 1 : 0;
