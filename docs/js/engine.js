// Stockfish 10 as WebAssembly in a background worker. Loaded the first time it is needed.
// If it cannot start, or stops answering twice, it is switched off for this visit and the app goes on without it.
let worker;
let queue = Promise.resolve();
let failures = 0;
export const engine = { off: false };

function stop() { worker?.terminate(); worker = null; }

function start() {
  return new Promise((ok, no) => {
    const w = new Worker(new URL('../vendor/stockfish.wasm.js', import.meta.url));
    const fail = () => { clearTimeout(timer); w.terminate(); engine.off = true; no(new Error('The engine could not start')); };
    const timer = setTimeout(fail, 15000);
    w.onerror = fail;
    w.onmessage = ({ data }) => { if (data === 'uciok') { clearTimeout(timer); worker = w; ok(); } };
    w.postMessage('uci');
    w.postMessage('setoption name Hash value 16');
  });
}

async function run(fen, depth, multipv) {
  if (engine.off) throw new Error('The engine is off');
  if (!worker) await start();
  return new Promise((ok, no) => {
    const lines = [];
    const fail = () => { clearTimeout(timer); stop(); if (++failures >= 2) engine.off = true; no(new Error('The engine stopped')); };
    const timer = setTimeout(fail, 30000);
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (typeof data !== 'string') return;
      if (data.startsWith('bestmove')) { clearTimeout(timer); ok(lines.filter(Boolean)); return; }
      const m = /^info .*?\bmultipv (\d+) .*?score (cp|mate) (-?\d+)\b(?! (?:lower|upper)bound).*? pv (.+)$/.exec(data);
      if (m) lines[m[1] - 1] = { [m[2]]: +m[3], pv: m[4].trim().split(' ') };
    };
    worker.postMessage(`setoption name MultiPV value ${multipv}`);
    worker.postMessage(`position fen ${fen}`);
    worker.postMessage(`go depth ${depth}`);
  });
}

// Best lines for the side to move: [{ cp | mate, pv: [uci, …] }]. One request at a time.
export function analyse(fen, { depth = 12, multipv = 1 } = {}) {
  const job = queue.then(() => run(fen, depth, multipv));
  queue = job.catch(() => {});
  return job;
}

// Winning chances from 0 to 100, for the side to move.
export function chances(line) {
  if (!line) return 50;
  if (line.mate !== undefined) return line.mate > 0 ? 100 : 0;
  return 100 / (1 + Math.exp(-0.00368208 * line.cp));
}
