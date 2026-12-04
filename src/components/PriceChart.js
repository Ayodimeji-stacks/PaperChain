'use client';

// Candle chart built on TradingView Lightweight Charts. The page passes in
// candles, lines and settings only, so this one component can be swapped for
// TradingView's Advanced Charts library later without touching anything else.

import { useEffect, useRef, useState } from 'react';
import { createChart, CandlestickSeries, HistogramSeries, LineSeries, ColorType, CrosshairMode } from 'lightweight-charts';
import { formatCompact, formatPct, formatPrice } from '@/lib/format';
import { INDICATORS, bollinger, ema, macd, rsi, sma, vwap } from '@/lib/indicators';

const UP = '#16c784';
const DOWN = '#ea3943';
const DEF = Object.fromEntries(INDICATORS.map((i) => [i.id, i]));

const fmtFor = (mode) => (p) => (mode === 'mcap' ? formatCompact(p) : formatPrice(p, { symbol: '' }));

function precisionFor(value, mode) {
  if (mode === 'mcap') return 0;
  if (!value || value >= 1) return 4;
  return Math.min(15, -Math.floor(Math.log10(value)) + 3);
}

/** Series to create for each indicator: [key, seriesType, options, compute(candles) -> data] */
function seriesSpec(id) {
  const c = DEF[id]?.color;
  const tiny = { type: 'custom', minMove: 1e-18, formatter: (v) => (v === 0 ? '0' : Math.abs(v) >= 1 ? v.toFixed(2) : v.toPrecision(3)) };
  const line = (color, extra = {}) => ({ color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, ...extra });
  switch (id) {
    case 'sma20': return [['sma20', LineSeries, line(c), (k) => sma(k, 20)]];
    case 'sma50': return [['sma50', LineSeries, line(c), (k) => sma(k, 50)]];
    case 'ema20': return [['ema20', LineSeries, line(c), (k) => ema(k, 20)]];
    case 'ema50': return [['ema50', LineSeries, line(c), (k) => ema(k, 50)]];
    case 'ema200': return [['ema200', LineSeries, line(c), (k) => ema(k, 200)]];
    case 'vwap': return [['vwap', LineSeries, line(c, { lineWidth: 2 }), vwap]];
    case 'bb': return [
      ['bb.upper', LineSeries, line(c), (k) => bollinger(k).upper],
      ['bb.middle', LineSeries, line(c, { lineStyle: 2 }), (k) => bollinger(k).middle],
      ['bb.lower', LineSeries, line(c), (k) => bollinger(k).lower],
    ];
    case 'rsi': return [['rsi', LineSeries, line(c, { lastValueVisible: true, priceFormat: { type: 'price', precision: 1, minMove: 0.1 } }), rsi]];
    case 'macd': return [
      ['macd.hist', HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: tiny },
        (k) => macd(k).histogram.map((p) => ({ ...p, color: p.value >= 0 ? 'rgba(22,199,132,.5)' : 'rgba(234,57,67,.5)' }))],
      ['macd.line', LineSeries, line(c, { priceFormat: tiny }), (k) => macd(k).line],
      ['macd.signal', LineSeries, line('#ff8a3d', { priceFormat: tiny }), (k) => macd(k).signal],
    ];
    default: return [];
  }
}

/**
 * @param {object} props
 * @param {object[]} props.candles  already scaled to market cap when mode === 'mcap'
 * @param {'price'|'mcap'} props.mode
 * @param {{symbol:string, name:string, interval:string, chain:string, pair?:string}} props.legend
 *   `pair` is the chain's coin shown after the ticker (e.g. SOL). Only the title uses it: values stay in USD.
 * @param {string[]} props.indicators  ids from INDICATORS
 * @param {{price:number,label:string,color:string}[]} props.lines
 * @param {boolean} props.drawing  when true, the next click on the chart reports a price
 * @param {(price:number) => void} props.onPick
 * @param {(id:string, price:number) => void} props.onLineMove  called when a draggable line is dropped
 */
export default function PriceChart({ candles, mode = 'price', legend, indicators = ['volume'], lines = [], drawing = false, onPick, onLineMove }) {
  const el = useRef(null);
  const chartRef = useRef(null);
  const main = useRef(null);
  const volume = useRef(null);
  const extra = useRef(new Map()); // key -> {series, compute}
  const priceLines = useRef([]); // [{ line, def }]
  const drag = useRef(null); // { line, def, price } while dragging
  const lastClose = useRef(null);
  const onLineMoveRef = useRef(onLineMove);
  onLineMoveRef.current = onLineMove;
  const fitted = useRef(false);
  const drawingRef = useRef(drawing);
  const onPickRef = useRef(onPick);
  const [hover, setHover] = useState(null);
  drawingRef.current = drawing;
  onPickRef.current = onPick;

  // Create the chart once.
  useEffect(() => {
    const chart = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#8a93a6', attributionLogo: true, panes: { separatorColor: '#1f2633' } },
      grid: { vertLines: { color: '#1a2030' }, horzLines: { color: '#1a2030' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: '#1f2633' },
      timeScale: { borderColor: '#1f2633', timeVisible: true, secondsVisible: false },
    });
    main.current = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN });
    volume.current = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: '', lastValueVisible: false, priceLineVisible: false });
    volume.current.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });

    chart.subscribeCrosshairMove((param) => {
      const bar = param.time ? param.seriesData.get(main.current) : null;
      setHover(bar || null);
    });
    chart.subscribeClick((param) => {
      if (!drawingRef.current || !param.point || (param.paneIndex ?? 0) !== 0) return;
      const price = main.current.coordinateToPrice(param.point.y);
      if (price > 0) onPickRef.current?.(price);
    });

    chartRef.current = chart;

    // Dragging lines (stop loss, take profit, drawn lines). Grab within 6px of a line.
    const node = el.current;
    const yOf = (e) => e.clientY - node.getBoundingClientRect().top;
    const near = (y) => {
      let best = null;
      for (const pl of priceLines.current) {
        if (!pl.def.draggable) continue;
        const c = main.current.priceToCoordinate(pl.def.price);
        const d = c == null ? Infinity : Math.abs(c - y);
        if (d <= 6 && (!best || d < best.d)) best = { ...pl, d };
      }
      return best;
    };
    const dragTitle = (def, price) => {
      if (def.dragLabel) return def.dragLabel(price); // e.g. SL with the P&L at that level
      const ref = lastClose.current;
      return ref ? `${def.label} ${formatPct((price / ref - 1) * 100)}`.trim() : def.label;
    };
    const down = (e) => {
      const hit = near(yOf(e));
      if (!hit) return;
      e.stopPropagation();
      e.preventDefault();
      chart.applyOptions({ handleScroll: false, handleScale: false });
      drag.current = { line: hit.line, def: hit.def, price: hit.def.price };
      node.style.cursor = 'ns-resize'; // up/down only while holding the line
      node.setPointerCapture?.(e.pointerId);
    };
    const move = (e) => {
      const y = yOf(e);
      if (!drag.current) {
        node.style.cursor = near(y) ? 'pointer' : drawingRef.current ? 'crosshair' : '';
        return;
      }
      e.stopPropagation();
      const price = main.current.coordinateToPrice(y);
      if (!(price > 0)) return;
      drag.current.price = price;
      drag.current.line.applyOptions({ price, title: dragTitle(drag.current.def, price) });
    };
    const up = (e) => {
      if (!drag.current) return;
      e.stopPropagation();
      const { def, price, line } = drag.current;
      drag.current = null;
      chart.applyOptions({ handleScroll: true, handleScale: true });
      node.style.cursor = near(yOf(e)) ? 'pointer' : '';
      line.applyOptions({ title: def.label });
      if (price !== def.price) onLineMoveRef.current?.(def.id, price);
    };
    node.addEventListener('pointerdown', down, true);
    node.addEventListener('pointermove', move, true);
    node.addEventListener('pointerup', up, true);
    node.addEventListener('pointercancel', up, true);

    const extras = extra.current;
    return () => {
      node.removeEventListener('pointerdown', down, true);
      node.removeEventListener('pointermove', move, true);
      node.removeEventListener('pointerup', up, true);
      node.removeEventListener('pointercancel', up, true);
      chart.remove();
      chartRef.current = null;
      extras.clear();
      fitted.current = false;
    };
  }, []);

  // Axis formatting follows price / market-cap mode.
  useEffect(() => {
    chartRef.current.applyOptions({ localization: { priceFormatter: fmtFor(mode) } });
  }, [mode]);

  // Add / remove indicator series when the selection changes.
  const key = indicators.join(',');
  useEffect(() => {
    const chart = chartRef.current;
    for (const { series } of extra.current.values()) chart.removeSeries(series);
    extra.current.clear();
    for (let i = chart.panes().length - 1; i > 0; i--) chart.removePane(i);

    let nextPane = 1;
    for (const id of indicators) {
      const specs = seriesSpec(id);
      if (!specs.length) continue;
      const pane = DEF[id].pane ? nextPane++ : 0;
      for (const [k, type, opts, compute] of specs) {
        extra.current.set(k, { series: chart.addSeries(type, opts, pane), compute, id });
      }
      if (id === 'rsi') {
        const s = extra.current.get('rsi').series;
        s.createPriceLine({ price: 70, color: '#5a6377', lineStyle: 2, lineWidth: 1, axisLabelVisible: false });
        s.createPriceLine({ price: 30, color: '#5a6377', lineStyle: 2, lineWidth: 1, axisLabelVisible: false });
      }
    }
    chart.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 3 : 1));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Push data into every series.
  useEffect(() => {
    if (!main.current || !candles) return;
    lastClose.current = candles.at(-1)?.close ?? null;
    const p = precisionFor(candles.at(-1)?.close, mode);
    main.current.applyOptions({ priceFormat: { type: 'price', precision: p, minMove: 10 ** -p } });
    main.current.setData(candles.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
    volume.current.setData(
      indicators.includes('volume')
        ? candles.map((c) => ({ time: c.time, value: c.volume || 0, color: c.close >= c.open ? 'rgba(22,199,132,.35)' : 'rgba(234,57,67,.35)' }))
        : [],
    );
    for (const { series, compute } of extra.current.values()) series.setData(candles.length ? compute(candles) : []);
    if (!fitted.current && candles.length) {
      chartRef.current.timeScale().fitContent();
      fitted.current = true;
    }
  }, [candles, key, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Entry / stop loss / take profit / drawn lines.
  useEffect(() => {
    if (drag.current) return; // don't yank a line out from under the cursor
    const s = main.current;
    priceLines.current.forEach(({ line }) => s.removePriceLine(line));
    priceLines.current = lines
      .filter((l) => l.price > 0)
      .map((def) => ({
        def,
        line: s.createPriceLine({ price: def.price, color: def.color, lineWidth: def.draggable ? 2 : 1, lineStyle: def.style ?? 2, axisLabelVisible: true, title: def.label }),
      }));
  }, [lines]);

  const bar = hover || candles?.at(-1);
  const fmt = fmtFor(mode);
  const change = bar ? ((bar.close - bar.open) / bar.open) * 100 : null;

  return (
    <>
      <div ref={el} style={{ position: 'absolute', inset: 0, touchAction: 'none' }} />
      {legend && (
        <div className="chart-legend">
          <div className="row">
            <b>{legend.symbol}/{legend.pair || 'USD'}</b>
            <span className="muted legend-extra">{legend.name}</span>
            <span className="faint legend-extra">· {legend.interval} · {legend.chain} · {mode === 'mcap' ? 'Market cap' : 'Price'}</span>
          </div>
          {bar && (
            <div className={`row mono small ${change >= 0 ? 'up' : 'down'}`}>
              <span><span className="faint">O</span> {fmt(bar.open)}</span>
              <span><span className="faint">H</span> {fmt(bar.high)}</span>
              <span><span className="faint">L</span> {fmt(bar.low)}</span>
              <span><span className="faint">C</span> {fmt(bar.close)}</span>
              <span>{formatPct(change)}</span>
            </div>
          )}
          {indicators.filter((i) => i !== 'volume').length > 0 && (
            <div className="row small wrap">
              {indicators.filter((i) => i !== 'volume').map((i) => (
                <span key={i} style={{ color: DEF[i]?.color }}>{DEF[i]?.label}</span>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
