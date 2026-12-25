/** The race as a line from start to finish, with its towns in their real places along it and a mark for the car. */
export interface StripStop { name: string; atM: number }
const share = (atM: number, lengthM: number) => `${Math.max(0, Math.min(100, atM / Math.max(1, lengthM) * 100)).toFixed(2)}%`;
const escape = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
export function routeStrip(stops: readonly StripStop[], lengthM: number, carM: number | null = null): string {
  const names = stops.map(stop => stop.name).join(', ');
  return `<div class="route-strip" role="img" aria-label="${escape(`The route: ${names}.${carM === null ? '' : ` You are at km ${Math.round(carM / 1000)}.`}`)}">${carM === null ? '' : `<i class="strip-done" style="width:${share(carM, lengthM)}"></i>`}${stops.map((stop, i) => `<span class="strip-stop${i === 0 ? ' first' : i === stops.length - 1 ? ' last' : ''}" style="left:${share(stop.atM, lengthM)}"><b>${escape(stop.name)}</b></span>`).join('')}${carM === null ? '' : `<i class="strip-car" style="left:${share(carM, lengthM)}"></i>`}</div>`;
}
