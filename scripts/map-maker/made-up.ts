import type { Atlas, XY, Props } from './types.ts';
export const cases = ['pass', 'cliff', 'valley', 'town', 'plain', 'motorways', 'ridge', 'rail', 'seam', 'short', 'long', 'missing', 'loop'];
/** The river winds across the road twice and flows west. */
const bendOfValley = (x: number) => 650 * Math.cos(x * Math.PI / 4000);
export function madeUp(name = 'short'): Atlas {
  const length = name === 'long' ? 300000 : name === 'short' ? 3000 : 8000;
  const meta = {
    schema: 'tcr-map/1', id: name, seed: 7, frame: { kind: 'flat', unit: 'm' }, build: [{ road: 'main' }], choices: {}, licences: ['Original']
  };
  const m: Atlas = { meta, cover: [], styles: [], features: [], grids: [], notes: [] };
  function add(layer: string, path: XY[], p: Props = {}, shape = 'LineString') { m.features.push({ layer, id: p.id ?? layer, shape, path, p }); }
  add('roads', name === 'pass' ? [[0, 0], [2100, 0], [2170, 55], [1300, 180], [1240, 290], [length, 500]] :
    name === 'loop' ? [[0, 0], [800, 800], [0, 800], [length, -4000]] :
      name === 'town' ? [[0, 0], [4000, 0], [length, 1100]] : [[0, 0], [length, 0]], { id: 'main', class: 'motorway' });
  if (name === 'missing')
    return m;
  for (const west of name === 'seam' ? [-1000, 4000] : [-1000]) {
    const cols = (name === 'seam' ? 5000 : length + 2000) / 250 + 1;
    m.grids.push({
      west, north: 2000, cell: 250, rows: 17, cols, values: Float32Array.from({ length: cols * 17 }, (_, i) => {
        const x = west + i % cols * 250, y = 2000 - Math.floor(i / cols) * 250;
        return name === 'pass' ? 120 + x * .09 : name === 'cliff' ? Math.max(0, 100 + y * .4) : name === 'ridge' ? 30 + 95 * Math.exp(-(((x + y * .1 - 5000) / 330) ** 2)) : name === 'valley' ? 20 + x * .002 + 70 * (1 - Math.exp(-(((y - bendOfValley(x)) / 420) ** 2))) : 30;
      })
    });
  }
  if (name === 'valley')
    add('water', Array.from({ length: 46 }, (_, i): XY => [length + 500 - i * 200, bendOfValley(length + 500 - i * 200)]), { kind: 'river', widthM: 22, name: 'Winding River' });
  if (name === 'ridge') {
    add('water', [[1500, 1900], [1540, 700], [1480, 100], [1520, -500], [1500, -1900]], { id: 'creek', kind: 'creek', widthM: 3, name: 'Mill Creek' });
    add('water', Array.from({ length: 25 }, (_, i): XY => [3000 + 260 * Math.cos(i * Math.PI / 12), 420 + 170 * Math.sin(i * Math.PI / 12)]), { id: 'lake', kind: 'lake', name: 'Round Lake' }, 'Polygon');
  }
  if (name === 'cliff')
    add('coast', [[0, -250], [length, -250], [length, -2000], [0, -2000], [0, -250]], { kind: 'sea' }, 'Polygon');
  if (name === 'town') {
    add('buildings', [[3980, -15], [4010, -15], [4010, 15], [3980, 15], [3980, -15]], {}, 'Polygon');
    add('places', [[4000, 0]], { kind: 'village', population: 600, name: 'Elm' }, 'Point');
  }
  if (name === 'motorways')
    add('roads', [[4000, -1800], [4000, 1800]], { class: 'motorway' });
  if (name === 'rail')
    add('railways', [[0, 30], [length, 30]]);
  return m;
}
