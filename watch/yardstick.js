// The yardstick: measures the computer itself. The code of these small tasks never changes, so when they get slower or faster, it is the computer.
// GitHub hands out very different computers under one name; the same program can take three times as long on the next one.
import { spawnSync } from 'node:child_process';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';

const RING = 1 << 22;

function tasks() {
  const ring = new Uint32Array(RING), flags = new Uint8Array(20000), M = 24, a = Float64Array.from({ length: M * M }, (_, i) => (i * 7919) % 97), c = new Float64Array(M * M);
  for (let i = 0; i < RING; i++) ring[i] = (Math.imul(i, 1664525) + 1013904223) & (RING - 1);                  // one circle through all places, in an order that no computer guesses
  const numbers = Uint32Array.from({ length: 1000 }, (_, i) => Math.imul(i + 1, 2654435761) >>> 0), thing = Array.from({ length: 30 }, (_, i) => ({ id: i, name: 'row ' + i, value: i * 1.37, tags: ['a', 'b'] }));
  const text = Buffer.from(JSON.stringify(thing).repeat(3)), file = path.join(os.tmpdir(), `yardstick-${process.pid}`);
  let at = 0, from = 0, sink = 0;
  return {
    count() { for (let u = 0; u < 20; u++) { flags.fill(1); for (let i = 2; i < flags.length; i++) if (flags[i]) for (let j = 2 * i; j < flags.length; j += i) flags[j] = 0; } sink += flags[7]; },
    float() { for (let u = 0; u < 40; u++) { c.fill(0); for (let i = 0; i < M; i++) for (let k = 0; k < M; k++) { const f = a[i * M + k]; for (let j = 0; j < M; j++) c[i * M + j] += f * a[k * M + j]; } } sink += c[5]; },
    walk() { for (let u = 0; u < 10000; u++) at = ring[at]; sink += at; },
    sweep() { let s = 0; for (let i = from, end = from + (RING >> 2); i < end; i++) s += ring[i]; from = (from + (RING >> 2)) % RING; sink += s; },
    sort() { for (let u = 0; u < 20; u++) sink += numbers.slice().sort()[3]; },
    objects() { for (let u = 0; u < 20; u++) { const m = new Map(); for (let i = 0; i < 300; i++) m.set('k' + i, { i }); for (let i = 0; i < 300; i++) sink += m.get('k' + i).i; } },
    text() { for (let u = 0; u < 40; u++) sink += JSON.parse(JSON.stringify(thing)).length; },
    zip() { for (let u = 0; u < 10; u++) sink += deflateRawSync(text).length; },
    files() { for (let u = 0; u < 5; u++) { writeFileSync(file, text); sink += readFileSync(file).length; unlinkSync(file); } },
    start() { spawnSync('git', ['--version']); },
  };
}

export const TASKS = Object.keys(tasks());

/** { cpu, marks }: the name of the processor, and for every task the middle time of one round in nanoseconds. */
export function measure(milliseconds = 180) {
  const marks = {};
  for (const [name, work] of Object.entries(tasks())) {
    for (const start = performance.now(); performance.now() - start < milliseconds / 6;) work();                 // the first rounds are slower: the program is still being translated
    const times = [];
    for (let begin = process.hrtime.bigint(), last = begin; Number(last - begin) < milliseconds * 1e6 || times.length < 3;) {
      work();
      const now = process.hrtime.bigint();
      times.push(Number(now - last));
      last = now;
    }
    marks[name] = Math.round(times.sort((x, y) => x - y)[times.length >> 1]);
  }
  return { cpu: os.cpus()[0]?.model.trim() ?? 'unknown', marks };
}
