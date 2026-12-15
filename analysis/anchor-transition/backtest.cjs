/* Read-only public market data and price proposals; never sends buy requests. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const babel = require('@babel/core');
const WebSocket = require('ws');

const root = path.resolve(__dirname, '../..');
const utilDir = path.join(root, 'src/external/bot-skeleton/services/tradeEngine/utils');
const originalJs = require.extensions['.js'];
require.extensions['.js'] = (module, filename) => {
    if (!filename.startsWith(utilDir + path.sep)) return originalJs(module, filename);
    const transformed = babel.transformSync(fs.readFileSync(filename, 'utf8'), {
        filename, babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs'],
    });
    module._compile(transformed.code, filename);
};
const { createAnchorTransitionMatrixStrategy } = require(path.join(utilDir, 'anchor-transition-matrix.js'));
require.extensions['.js'] = originalJs;

const symbol = '1HZ75V';
const sizes = [100, 250, 500, 750, 1000];
const chunks = 25;
const chunkSize = 2000;
const stakeCents = 100;
const payoutCents = 109;
const endpoint = 'wss://api.derivws.com/trading/v1/options/ws/public';

function generator(seed) {
    let state = seed >>> 0;
    return () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 4294967296; };
}

async function fetchData() {
    const socket = new WebSocket(endpoint);
    const pending = new Map();
    let sequence = 0;
    await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
    socket.on('message', raw => {
        const value = JSON.parse(String(raw));
        const request = pending.get(value.req_id);
        if (!request) return;
        pending.delete(value.req_id);
        clearTimeout(request.timer);
        if (value.error) request.reject(new Error(JSON.stringify(value.error)));
        else request.resolve(value);
    });
    socket.on('close', () => { for (const item of pending.values()) item.reject(new Error('Public connection closed')); pending.clear(); });
    const request = body => new Promise((resolve, reject) => {
        const id = ++sequence;
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out request ${id}`)); }, 20000);
        pending.set(id, { resolve, reject, timer });
        socket.send(JSON.stringify({ ...body, req_id: id }));
    });
    try {
        const quotes = await Promise.all(Array.from({ length: 10 }, (_, barrier) => request({
            proposal: 1, amount: 1, basis: 'stake', contract_type: 'DIGITDIFF', currency: 'USD',
            duration: 1, duration_unit: 't', underlying_symbol: symbol, barrier: String(barrier),
        })));
        const proposals = quotes.map(q => ({ barrier: q.echo_req.barrier, ask_price: q.proposal?.ask_price,
            payout: q.proposal?.payout, spot_time: q.proposal?.spot_time })).sort((a, b) => +a.barrier - +b.barrier);
        if (proposals.some(q => q.ask_price !== 1 || q.payout !== 1.09)) throw new Error(`Unexpected proposal: ${JSON.stringify(proposals)}`);
        const latest = await request({ ticks_history: symbol, end: 'latest', count: 1, style: 'ticks' });
        const latestEpoch = latest.history.times[latest.history.times.length - 1];
        const batches = [];
        for (let offset = 0; offset < chunks; offset += 4) {
            const batch = await Promise.all(Array.from({ length: Math.min(4, chunks - offset) }, (_, j) => {
                const end = latestEpoch - (offset + j) * chunkSize;
                return request({ ticks_history: symbol, end: String(end), count: chunkSize, style: 'ticks' });
            }));
            batches.push(...batch);
            console.log(`Fetched ${batches.length}/${chunks} historical batches`);
        }
        const ticks = [];
        for (const batch of batches) {
            const { prices, times } = batch.history || {};
            if (!Array.isArray(prices) || !Array.isArray(times) || prices.length !== chunkSize || times.length !== prices.length || +batch.pip_size !== 2) {
                throw new Error(`Unexpected history: count ${prices?.length}, precision ${batch.pip_size}`);
            }
            times.forEach((epoch, i) => ticks.push({ epoch: Number(epoch), quote: prices[i], digit: Number(Number(prices[i]).toFixed(2).slice(-1)) }));
        }
        ticks.sort((a, b) => a.epoch - b.epoch);
        for (let i = 1; i < ticks.length; i++) {
            if (ticks[i].epoch !== ticks[i - 1].epoch + 1) throw new Error(`Gap or duplicate at ${ticks[i - 1].epoch} -> ${ticks[i].epoch}`);
        }
        return { source: endpoint, symbol, pip_size: 2, fetched_at_utc: new Date().toISOString(), proposals, ticks };
    } finally { socket.close(); }
}

function makeStats() {
    return { trades: 0, wins: 0, losses: 0, currentWin: 0, currentLoss: 0, maxWin: 0, maxLoss: 0,
        equity: 0, peak: 0, maxDrawdown: 0, grossProfit: 0, grossLoss: 0,
        reference: Array.from({ length: 10 }, () => ({ trades: 0, wins: 0 })),
        barrier: Array.from({ length: 10 }, () => ({ trades: 0, wins: 0 })) };
}
function record(stats, anchor, barrier, exitDigit) {
    const won = exitDigit !== barrier;
    const pnl = won ? payoutCents - stakeCents : -stakeCents;
    stats.trades++; stats.wins += Number(won); stats.losses += Number(!won);
    stats.currentWin = won ? stats.currentWin + 1 : 0; stats.currentLoss = won ? 0 : stats.currentLoss + 1;
    stats.maxWin = Math.max(stats.maxWin, stats.currentWin); stats.maxLoss = Math.max(stats.maxLoss, stats.currentLoss);
    stats.equity += pnl; stats.peak = Math.max(stats.peak, stats.equity);
    stats.maxDrawdown = Math.max(stats.maxDrawdown, stats.peak - stats.equity);
    stats.grossProfit += Math.max(0, pnl); stats.grossLoss += Math.max(0, -pnl);
    for (const row of [stats.reference[anchor], stats.barrier[barrier]]) { row.trades++; row.wins += Number(won); }
}
function backtest(ticks, windowSize) {
    const rule = createAnchorTransitionMatrixStrategy({ symbol, windowSize, random: generator(0xabc000 + windowSize) });
    const state = rule.createDetector();
    const risk = rule.createRisk({ stake: 1 });
    const baselineRandom = generator(0x123000 + windowSize);
    const strategy = makeStats(), baseline = makeStats();
    // Equal out-of-sample period: every configuration receives 1,000 warm-up ticks.
    for (let i = 0; i < 1000; i++) rule.evaluate(state, ticks[i].digit, risk, symbol, ticks[i].epoch, false, true);
    let pending = null;
    for (let i = 1000; i < ticks.length; i++) {
        const tick = ticks[i];
        if (pending) {
            record(strategy, pending.anchor, pending.barrier, tick.digit);
            record(baseline, pending.anchor, pending.randomBarrier, tick.digit);
            pending = null;
        }
        // Do not open a contract which cannot be settled in the observed data.
        const signal = rule.evaluate(state, tick.digit, risk, symbol, tick.epoch, i < ticks.length - 1, true);
        if (signal) pending = { anchor: signal.anchor, barrier: signal.barrier, randomBarrier: Math.floor(baselineRandom() * 10) };
    }
    if (pending) throw new Error('Unsettled trade at end of backtest');
    return { windowSize, strategy, baseline };
}

(async () => {
    const data = process.argv.includes('--replay')
        ? JSON.parse(fs.readFileSync(path.join(__dirname, 'ticks.json'), 'utf8'))
        : await fetchData();
    const dataJson = JSON.stringify(data);
    const hash = crypto.createHash('sha256').update(dataJson).digest('hex');
    const output = { source: data.source, symbol, fetched_at_utc: data.fetched_at_utc, pip_size: data.pip_size,
        total_ticks: data.ticks.length, first_epoch: data.ticks[0].epoch, last_epoch: data.ticks.at(-1).epoch,
        data_sha256: hash, proposals: data.proposals, payoutCents, stakeCents, warmupTicks: 1000,
        assumptions: 'One tick settlement, zero latency, settlement processed before new signal, no trading constraints; baseline uses matched signal opportunities.',
        results: sizes.map(size => backtest(data.ticks, size)) };
    fs.writeFileSync(path.join(__dirname, 'ticks.json'), dataJson);
    fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(output, null, 2));
    console.log(JSON.stringify(output));
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
