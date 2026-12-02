import { runBars } from './vendor/makefun-bars.ts';
import type { OrderInput } from './vendor/makefun-bars.ts';

const UNIVERSE = ['NVDAX', 'QQQX', 'SPYX', 'TSLAX'];
const SYM = 'SPYX';
const SLEEVE_USD = 638n;
const ENTRY_BAR = 24;
const EXIT_BAR = 1338;
const GRID_USD = 49n;
const GRID_EVERY = 55;
const TP_BPS = 87n;
const SL_BPS = -109n;
const PACER_USD = 6n;
const PACER_FLIP = 41;
const PACER_START = 116;
const PACER_UNTIL_TRADES = 30;
const RESERVE_USD = 42n;
const CASH_KEEP_USD = 16n;
const BUY_SLIP_BPS = 60;
const SELL_SLIP_BPS = 120;

let filledTrades = 0;
let sleeveQty = 0n;
let sleeveCost = 0n;
let pacerQty = 0n;
let pacerCost = 0n;
let sleeveState: 'wait' | 'in' | 'done' = 'wait';
let entryBar = -1;
let nextPacerBar = PACER_START;
let pendingId = '';
let pendingKind = '';
let counter = 0;

function minBig(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

await runBars({
  onBatch(state, batch) {
    const i = batch.seq - state.warmupBars;
    for (const f of batch.fills) {
      const isPending = f.client_id === pendingId;
      if (f.status === 'filled') {
        filledTrades += 1;
        const qty = BigInt(f.qty);
        const notional = BigInt(f.notional_quote_units);
        if (f.client_id.startsWith('b172s')) {
          if (f.side === 'buy') {
            sleeveQty += qty;
            sleeveCost += notional;
            sleeveState = 'in';
          } else {
            const before = sleeveQty;
            sleeveQty = qty >= sleeveQty ? 0n : sleeveQty - qty;
            sleeveCost = before > 0n ? (sleeveCost * sleeveQty) / before : 0n;
            if (sleeveQty === 0n) sleeveState = 'done';
          }
        } else if (f.client_id.startsWith('b172p')) {
          if (f.side === 'buy') {
            pacerQty += qty;
            pacerCost += notional;
          } else {
            const before = pacerQty;
            pacerQty = qty >= pacerQty ? 0n : pacerQty - qty;
            pacerCost = before > 0n ? (pacerCost * pacerQty) / before : 0n;
          }
          nextPacerBar = i + PACER_FLIP;
        }
      } else if (isPending) {
        if (pendingKind === 'entry') {
          sleeveState = 'wait';
          entryBar = -1;
        }
        if (pendingKind.startsWith('pacer')) nextPacerBar = i + 1;
      }
      if (isPending) {
        pendingId = '';
        pendingKind = '';
      }
    }
    if (i < 0 || pendingId !== '') return [];
    if (!UNIVERSE.includes(SYM) || !state.symbols.has(SYM)) return [];
    if (state.close(SYM) === null) return [];

    const unit = 10n ** BigInt(state.hello.capital.quote_scale);
    const usd = (d: bigint): bigint => d * unit;
    const heldQty = state.positions.get(SYM)?.qty ?? 0n;
    const orders: OrderInput[] = [];

    const sendBuy = (kind: string, amount: bigint): OrderInput[] => {
      counter += 1;
      pendingId = `${kind === 'pacerBuy' ? 'b172p' : 'b172s'}${counter}`;
      pendingKind = kind;
      orders.push({
        side: 'buy',
        symbol: SYM,
        notional_quote_units: amount,
        max_slippage_bps: BUY_SLIP_BPS,
        client_id: pendingId,
      });
      return orders;
    };
    const sendSell = (kind: string, legQty: bigint): OrderInput[] => {
      const qty = minBig(legQty, heldQty);
      if (qty <= 0n) return [];
      counter += 1;
      pendingId = `${kind === 'pacerSell' ? 'b172p' : 'b172s'}${counter}`;
      pendingKind = kind;
      orders.push({
        side: 'sell',
        symbol: SYM,
        qty,
        max_slippage_bps: SELL_SLIP_BPS,
        client_id: pendingId,
      });
      return orders;
    };

    if (sleeveState === 'in' && sleeveQty > 0n) {
      const value = state.value(SYM, sleeveQty);
      const gainBps = sleeveCost > 0n ? ((value - sleeveCost) * 10000n) / sleeveCost : 0n;
      if (i >= EXIT_BAR || gainBps >= TP_BPS || gainBps <= SL_BPS) {
        return sendSell('sleeveSell', sleeveQty);
      }
    }
    if (pacerQty > 0n && (i >= EXIT_BAR || i >= nextPacerBar)) {
      return sendSell('pacerSell', pacerQty);
    }
    if (sleeveState === 'wait' && i >= ENTRY_BAR && i < EXIT_BAR) {
      const cap = minBig(
        SLEEVE_USD * unit,
        minBig(state.weightRoom(SYM) - usd(RESERVE_USD), state.cash - usd(CASH_KEEP_USD + RESERVE_USD)),
      );
      if (cap > 0n) {
        entryBar = i;
        sleeveState = 'in';
        return sendBuy('entry', cap);
      }
      return [];
    }
    if (
      sleeveState === 'in' &&
      entryBar >= 0 &&
      i > entryBar &&
      i < EXIT_BAR &&
      (i - entryBar) % GRID_EVERY === 0
    ) {
      const cap = minBig(
        GRID_USD * unit,
        minBig(state.weightRoom(SYM) - usd(RESERVE_USD), state.cash - usd(CASH_KEEP_USD + RESERVE_USD)),
      );
      if (cap >= (GRID_USD * unit) / 2n) return sendBuy('grid', cap);
    }
    if (pacerQty === 0n && i >= nextPacerBar && i < EXIT_BAR && filledTrades < PACER_UNTIL_TRADES) {
      const cap = minBig(PACER_USD * unit, minBig(state.weightRoom(SYM), state.cash - usd(CASH_KEEP_USD)));
      if (cap >= usd(1n)) return sendBuy('pacerBuy', cap);
      nextPacerBar = i + 1;
    }
    return [];
  },
});
