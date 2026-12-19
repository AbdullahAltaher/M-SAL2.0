/** The coin's drawing: the same gold coin as the floating wallet (shared/components/floating-wallet.ts). */
const COIN = `<svg viewBox="0 0 30 30" width="100%" height="100%" aria-hidden="true">
  <defs><linearGradient id="cfGold" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#FFE7A3"/><stop offset=".55" stop-color="#F4BF45"/><stop offset="1" stop-color="#D4931F"/>
  </linearGradient></defs>
  <circle cx="15" cy="15" r="14" fill="url(#cfGold)"/>
  <circle cx="15" cy="15" r="9.8" fill="none" stroke="#B87A12" stroke-width="1.5" opacity=".7"/>
  <path d="M8.5 9.5a9 9 0 0 1 7-3.5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".7"/>
</svg>`;

const SIZE = 30;
/** The last part of the flight: the coin has landed and sinks in */
const SINK = 0.2;
let landsAt = 0;

/** How long until the coin in the air touches its target; 0 when none is flying */
export function untilCoinLands(): number {
  return Math.max(0, landsAt - performance.now());
}

/**
 * After saving an expense (DESIGN.md D-10, D-24, D-49): a coin leaves the + button and goes to the
 * account card in one round curve, gathering speed and slowing down again, then sinks in. Nothing
 * flies with "reduce motion" (D-27), or when either end is not on screen. Says whether it flew;
 * what follows it (the numbers, the message, the thanks) waits for `untilCoinLands`.
 */
export function flyCoin(from: Element | null, to: Element | null, delay = 0): boolean {
  if (!from || !to || typeof document === 'undefined') return false;
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (b.bottom < 0 || b.top > window.innerHeight) return false;

  const coin = document.createElement('div');
  coin.className = 'coin-flight';
  coin.innerHTML = COIN;
  coin.style.cssText = `position:fixed;left:0;top:0;width:${SIZE}px;height:${SIZE}px;z-index:90;pointer-events:none;will-change:transform`;
  document.body.appendChild(coin);

  const x0 = a.left + a.width / 2 - SIZE / 2;
  const y0 = a.top + a.height / 2 - SIZE / 2;
  // lands on the card's big number, which sits on its left in a right-to-left page
  const x1 = b.left + b.width * 0.25 - SIZE / 2;
  const y1 = b.top + b.height * 0.5 - SIZE / 2;
  // the point the curve bends toward: above both ends, leaning toward the start
  const xc = (x0 + x1) / 2 + 70;
  const yc = Math.min(y0, y1) - 90;
  const duration = Math.min(1350, Math.max(1050, 900 + Math.hypot(x1 - x0, y1 - y0)));

  // Drawn point by point: a few keyframes with straight lines between them make corners
  const frames: Keyframe[] = [];
  const steps = 48;
  for (let i = 0; i <= steps; i++) {
    const p = i / steps;
    const way = Math.min(1, p / (1 - SINK));
    const u = (1 - Math.cos(Math.PI * way)) / 2;
    const x = (1 - u) ** 2 * x0 + 2 * u * (1 - u) * xc + u * u * x1;
    const y = (1 - u) ** 2 * y0 + 2 * u * (1 - u) * yc + u * u * y1;
    const sink = p <= 1 - SINK ? 0 : soft((p - 1 + SINK) / SINK);
    const scale = 0.55 + 0.5 * Math.sin(Math.PI * Math.min(0.8, way * 0.8)) - 0.35 * sink;
    frames.push({ offset: p, opacity: soft(Math.min(1, p / 0.14)) * (1 - sink), transform: `translate(${x}px, ${y}px) scale(${scale}) rotate(${u * 300}deg)` });
  }
  landsAt = performance.now() + delay + duration * (1 - SINK);
  coin.animate(frames, { duration, delay, fill: 'both' }).finished.catch(() => undefined).finally(() => coin.remove());
  return true;
}

const soft = (k: number) => k * k * (3 - 2 * k);
