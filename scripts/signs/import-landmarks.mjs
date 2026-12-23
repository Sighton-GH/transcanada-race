/**
 * Reads the road sign rows of BC's Landmark Kilometre Inventory (the text of lki_bc_YYYYMM.pdf)
 * and writes tools/signs/highway-1-signs.json: one record per sign on eastbound Highway 1, as the
 * kilometre and side the inventory gives and a face in this game's own terms (what the sign says,
 * not a copy of its panel). Hand corrections live in FACES below, so a newer edition can be read
 * again with the same script:
 *
 *   node scripts/signs/import-landmarks.mjs lki_bc_202607.pdf.txt 202607
 *
 * The inventory's file is read as data only. It is not kept in the repository.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

/** Eastbound Highway 1 in road order; `twoWay`: the segment lists both directions' signs, the left side facing westbound traffic. */
export const SEGMENTS = [
  ['0512'], ['0504'], ['0514'], ['0516'], ['0518'], ['0520'], ['0522'], ['0526'], ['0798'],
  ['0930', true], ['0932', true], ['0934', true], ['0936', true], ['0938', true], ['2052'], ['2062'], ['2072'],
  ['2079', true], ['1810', true], ['1812', true], ['1815', true], ['1817', true], ['1819', true], ['1822', true], ['1829', true],
];

const KEEP = new Set(['USA', 'SFU', 'KM', 'SW', 'NE', 'NW', 'SE', 'BC', 'HOV', 'RV']);
const WORDS = { CR: 'Creek', LK: 'Lake', ISL: 'Island', CDN: 'Canada', UNI: 'University', UNIV: 'University', TN: 'Town', DIST: 'District', MUN: 'Municipality', MTN: 'Mountain', BNDRY: 'Boundary', AVE: 'Ave', BLV: 'Blvd', BLVD: 'Blvd', PR: 'Prince', FT: 'Fort', REC: 'Recreation', 'THOMOSON': 'Thompson', CHILLWACK: 'Chilliwack', STREET: 'St' };
/** "MT SEYMOUR PKWY" -> "Mt Seymour Pkwy". */
export function pretty(text) {
  return text.trim().split(/\s+/).map(w => {
    if (KEEP.has(w) || /^\d/.test(w)) return w.replace(/(\d)(ST|ND|RD|TH)$/, (_, d, s) => d + s.toLowerCase());
    if (WORDS[w]) return WORDS[w];
    if (['TO', 'OF', 'IN', 'THE', 'VIA', 'AND', 'FROM', 'FOR'].includes(w)) return w.toLowerCase();
    return w.split('-').map(p => p.charAt(0) + p.slice(1).toLowerCase()).join('-').replace(/^(Mc|O')([a-z])/, (_, head, c) => head + c.toUpperCase());
  }).join(' ').replace(/^[a-z]/, c => c.toUpperCase());
}
const tch = direction => ({ network: 'tch', number: '1', ...(direction ? { direction } : {}) });
const bc = (number, direction) => ({ network: 'bc', number, ...(direction ? { direction } : {}) });
const panel = (colour, lines, extra = {}) => ({ kind: 'panel', colour, lines, ...extra });
const guide = (lines, extra) => panel('green', lines, extra), blue = (lines, extra) => panel('blue', lines, extra), brown = (lines, extra) => panel('brown', lines, extra), white = (lines, extra) => panel('white', lines, extra), yellow = (lines, extra) => panel('yellow', lines, extra);
const HOPE = guide(['Hope'], { shields: [tch('E')], arrow: 'down' });
const exitDirection = (exit, lines, shields, extra = {}) => ({ kind: 'exit-direction', exit, ...(shields ? { shields } : {}), lines, ...extra });
const exitAdvance = (exit, lines, distance, shields) => ({ kind: 'exit-advance', exit, ...(shields ? { shields } : {}), lines, distance });
const rows = (kind, list) => ({ kind, rows: list });
const warning = (symbol, plate) => plate ? [{ kind: 'warning', symbol }, { kind: 'plate', lines: [plate] }] : [{ kind: 'warning', symbol }];
const vms = (...lines) => ({ kind: 'vms', lines });
const VMS = vms('ROAD REPORTS', 'DRIVEBC.CA');
const kmh = n => ({ kind: 'speed', kmh: n });

/** Hand-written faces where the row's text is cut short, abbreviated or needs more than one panel: "segment@km". */
const FACES = {
  '0512@0.21': [guide(['Vancouver'], { shields: [tch('E')], arrow: 'down' }), exitDirection('0', ['Squamish'], [bc('99', 'N')])],
  '0504@1.45': [blue(['Bowen Island', 'Gibsons', 'Nanaimo', 'Use Exit 4'])],
  '0504@9.01': [guide(['Vancouver', 'alternate route'], { shields: [tch('E'), bc('99', 'S')] })],
  '0504@4.54': [brown(['Cypress', 'Provincial Park', '2 km'])],
  '0504@5.56': [brown(['Cypress', 'Provincial Park', 'Next exit'])],
  '0504@5.09': [exitAdvance('8', ['Cypress Bowl Rd', 'Ski area'], '1100 m')],
  '0514@1.12': [{ kind: 'community', name: 'North Vancouver', detail: 'District · next exit' }],
  '0514@2.08': [{ kind: 'community', name: 'North Vancouver', detail: 'City · next 3 exits' }],
  '0514@2.55': [rows('next-exits', [['Westview Dr', '600 m'], ['Lonsdale Ave', '1.7 km'], ['Lynn Valley Rd', '3.7 km']])],
  '0514@6.72': [exitAdvance('21', ['Mountain Hwy', 'south'], '1000 m')],
  '0514@7.59': [exitDirection('21', ['Mountain Hwy', 'south'])],
  '0514@6.8': [yellow(['Trucks gear down', 'next 1 km'])],
  '0514@8.33': [exitAdvance('22', ['Mt Seymour Pkwy', 'Ski area'], '300 m')],
  '0514@9.26': [exitDirection('23A', ['Main St'], undefined, { band: 'EXIT ONLY' })],
  '0514@10.37': [HOPE, exitAdvance('25-26', ['McGill St', 'Hastings St'], '1 km')],
  '0514@11.11': [HOPE, exitAdvance('25-26', ['McGill St', 'Hastings St'], '400 m')],
  '0514@11.48': [HOPE, exitDirection('25-26', ['McGill St', 'Hastings St'])],
  '0514@13.12': [HOPE, exitAdvance('27', ['1st Ave', 'Rupert St'], '500 m')],
  '0514@13.58': [guide(['Hope', 'Boundary Rd 1 km'], { shields: [tch('E')] }), exitDirection('27', ['1st Ave', 'Rupert St'])],
  '0514@14.26': [exitAdvance('28', ['Boundary Rd'], '300 m')],
  '0516@0.27': [HOPE, exitDirection('28', ['Boundary Rd'])],
  '0516@1.12': [rows('next-exits', [['Willingdon Ave', '700 m'], ['Sprott St', '3.1 km'], ['Canada Way', '4 km']])],
  '0516@1.87': [HOPE, exitDirection('29', ['Willingdon Ave'])],
  '0516@3.34': [rows('next-exits', [['Sprott St', '900 m'], ['Canada Way', '1.8 km'], ['Gaglardi Way', '5.8 km']])],
  '0516@4.32': [HOPE, exitAdvance('33', ['Canada Way'], '800 m')],
  '0516@5.26': [HOPE, exitDirection('33', ['Canada Way'])],
  '0516@6.11': [rows('next-exits', [['Gaglardi Way', '3.1 km'], ['Brunette Ave', '6.2 km'], ['United Blvd', '8.7 km']])],
  // The toll ended in 2017 and the row is a leftover of the toll years.
  '0516@6.5': null,
  '0516@7.41': [guide(['Simon Fraser University', 'Use Exit 37'])],
  '0516@9.31': [HOPE, exitDirection('37', ['Gaglardi Way'])],
  '0516@10.58': [white(['Burlington Northern Railway'])],
  '0516@11.35': [rows('next-exits', [['Brunette Ave', '900 m'], ['United Blvd', '3.5 km'], ['152 St', '8.9 km']])],
  '0516@11.78': [{ kind: 'community', name: 'Coquitlam', detail: 'City · next 2 exits' }],
  '0516@12.49': [HOPE, exitDirection('40', ['Brunette Ave'])],
  '0516@13.37': [rows('next-exits', [['United Blvd', '1.5 km'], ['152 St', '6.9 km'], ['156 St', '7.4 km']])],
  '0516@13.67': [exitAdvance('44', ['Coquitlam City Centre', 'Maple Ridge'], '1200 m')],
  '0516@14.86': [HOPE, exitDirection('44', ['Coquitlam City Centre'])],
  '0516@15.98': [HOPE, exitAdvance('48', ['152 St', 'Surrey'], '400 m')],
  '0516@16.28': [guide(['Fawcett Rd'])],
  '0516@16.39': [HOPE, exitDirection('48', ['152 St', 'Surrey'])],
  '0516@17.28': [rows('next-exits', [['156 St (HOV)', '3.5 km'], ['104 Ave · 160 St', '4.5 km']])],
  '0516@20.02': [{ kind: 'hov-exit', exit: '49', lines: ['156 St'], distance: '800 m' }],
  '0516@20.4#S3': [HOPE, exitDirection('48', ['152 St', 'Surrey City Centre']), exitAdvance('50', ['104 Ave', '160 St'], '1300 m')],
  '0516@20.49': [{ kind: 'hov-exit', exit: '49', lines: ['156 St'], distance: '400 m' }],
  '0516@20.98': [{ kind: 'hov-exit', exit: '49', lines: ['156 St'], arrow: 'left' }],
  '0516@21.17': [HOPE, exitAdvance('50', ['104 Ave', '160 St'], '800 m')],
  '0516@21.59': [rows('next-exits', [['104 Ave · 160 St', '200 m'], ['Hwy 15 · Hwy 17', '3.6 km'], ['192 St', '7 km']])],
  '0516@21.79': [HOPE, exitDirection('50', ['104 Ave', '160 St'], undefined, { band: 'EXIT ONLY' })],
  '0516@22.47': [guide(['USA border delays'], { tiny: ['Peace Arch 10 min', 'Pacific Hwy 15 min', 'Aldergrove 5 min'] })],
  '0516@23.7': [rows('next-exits', [['Hwy 15 · Hwy 17', '1.5 km'], ['192 St', '5 km'], ['200 St', '6.5 km']])],
  '0516@24.02': [exitAdvance('53', ['USA border · Delta'], '1200 m', [bc('15', 'S'), bc('17', 'W')])],
  '0516@24.62': [exitAdvance('53', ['USA border · Delta'], '600 m', [bc('15', 'S'), bc('17', 'W')])],
  '0516@25.39': [HOPE, exitDirection('53', ['USA border · Delta'], [bc('15', 'S'), bc('17', 'W')])],
  '0518@1.01': [rows('next-exits', [['192 St', '1.7 km'], ['200 St', '3.3 km'], ['202 St (HOV)', '4.1 km']])],
  '0518@1.3': [guide(['Maple Ridge', 'Golden Ears Bridge', 'Next 2 exits'], { shields: [bc('7')] })],
  '0518@1.36': [{ kind: 'hov-exit', exit: '58', lines: ['200 St', 'merge right'], distance: '1000 m' }],
  '0518@2.37': [{ kind: 'hov-exit', exit: '58', lines: ['200 St', 'merge right'], distance: '500 m' }],
  '0518@1.58': [exitAdvance('57', ['192 St north', 'Golden Ears Bridge'], '1200 m')],
  '0518@2.18': [exitAdvance('57', ['192 St north', 'Golden Ears Bridge'], '600 m')],
  '0518@2.74': [{ kind: 'hov', lines: ['STAY IN LANE', 'FOR 1 KM'] }],
  '0518@2.93': [HOPE, exitDirection('57', ['192 St north'])],
  '0518@3.24': [exitAdvance('58', ['200 St', 'Langley City Centre'], '1100 m')],
  '0518@3.54': [yellow(['Low clearance', 'Vehicles over 4.3 m', 'detour via Hwy 10'])],
  '0518@3.73': [HOPE, exitAdvance('58', ['200 St', 'Langley City Centre'], '600 m')],
  '0518@4.02': [{ kind: 'hov-exit', exit: '59', lines: ['202 St'], distance: '1100 m' }],
  '0518@4.33': [HOPE, exitDirection('58', ['200 St', 'Langley City Centre'])],
  '0518@4.63': [{ kind: 'hov-exit', exit: '59', lines: ['202 St'], distance: '400 m' }],
  '0518@5.4': [{ kind: 'hov-exit', exit: '59', lines: ['202 St'], arrow: 'left' }],
  '0518@8.39': [HOPE, exitDirection('61', ['216 St'])],
  '0518@9.12': [yellow(['When flashing', 'vehicles over 4.3 m', 'use pullout 800 m'])],
  '0518@9.53': [yellow(['Overheight vehicles', 'use pullout 400 m'])],
  '0518@10.52': [exitAdvance('66', ['232 St', 'Langley · Fort Langley'], '1200 m', [bc('10')])],
  '0518@11.16': [exitAdvance('66', ['232 St', 'Langley · Fort Langley'], '600 m', [bc('10')])],
  '0518@11.77': [exitDirection('66', ['232 St', 'Langley · Fort Langley'], [bc('10')])],
  '0518@18.36': [exitAdvance('73', ['264 St', 'Aldergrove · USA'], '1200 m', [bc('13', 'S')])],
  '0518@18.96': [exitAdvance('73', ['264 St', 'Aldergrove · USA'], '600 m', [bc('13', 'S')])],
  '0518@19.53': [HOPE, exitDirection('73', ['264 St', 'USA'], [bc('13', 'S')])],
  '0520@3.68': [white(['Abbotsford', 'City in the Country'], { size: 'large' })],
  '0520@8.51': [guide(['Fraser Hwy east', '400 m'])],
  '0520@8.87': [exitDirection('83', ['Fraser Hwy east'])],
  '0520@9.19': [guide(['Fraser Hwy E', 'Mt Lehman Rd N', '350 m'])],
  '0520@17.59': [exitAdvance('92', ['Mission', 'USA border'], '1200 m', [bc('11')])],
  '0520@18.13': [exitAdvance('92', ['Mission', 'USA border'], '600 m', [bc('11')])],
  '0522@10.35': [brown(['Cultus Lake', 'Chilliwack Lake', 'Provincial Parks 2 km'])],
  '0522@11.09': [exitAdvance('104', ['No 3 Rd', 'Cultus Lake'], '1200 m')],
  '0522@12.3': [exitDirection('104', ['No 3 Rd', 'Cultus Lake'])],
  '0522@17.5': [white(['City of Chilliwack'], { size: 'large' })],
  '0522@25.66': [guide(['Hope', 'Vedder Rd 1200 m'], { shields: [tch('E')] }), exitDirection('118', ['Evans Rd'])],
  '0522@26.86': [exitDirection('119', ['Vedder Rd · Yale Rd', 'City Centre'])],
  '0522@39.56': [exitAdvance('135', ['Agassiz', 'Harrison Hot Springs'], '3 km', [bc('9', 'N')])],
  '0522@40.67': [brown(['Bridal Veil Falls', 'Provincial Park', '2 km'])],
  '0522@41.63': [exitAdvance('135', ['Agassiz', 'Harrison Hot Springs'], '1000 m', [bc('9', 'N')])],
  '0522@42.58': [exitDirection('135', ['Agassiz', 'Harrison Hot Springs'], [bc('9', 'N')])],
  '0526@11.85': warning('merge-left'),
  '0526@22.3': [guide(['Weigh scale'], { lamp: 'CLOSED' })],
  '0526@24.29': [exitDirection('160', ['Hunter Creek Rd · St Elmo Rd', 'Rest area'])],
  '0526@25.79': [{ kind: 'community', name: 'Hope', detail: 'Municipality · next 4 exits' }],
  '0526@27.01': [guide(['Flood-Hope Rd', 'Next 2 exits'])],
  '0526@28.85': [exitDirection('165', ['Flood-Hope Rd', 'Hope business route'])],
  '0526@32.78': [guide(['Hope · Cache Creek', 'Prince George', '2 km'], { shields: [tch('E')] })],
  '0526@33.78': [exitAdvance('170', ['Hope · Cache Creek', 'Prince George'], '1000 m', [tch('E')])],
  '0526@33.82': [white(['Hwy 1  OPEN', 'Hwy 3  OPEN', 'Hwy 5  OPEN'])],
  '0526@34.08': [guide(['Hwy 1 east leaves', 'freeway next exit'])],
  '0526@34.66': [exitDirection('170', ['Hope · Cache Creek', 'Prince George'], [tch('E')])],
  '0526@35': [guide(['Merritt · Princeton'], { shields: [bc('5', 'N'), bc('3', 'E')], arrow: 'down' })],
  '0798@0.46': [guide(['Cache Creek'], { shields: [tch('E')], arrow: 'ahead' })],
  '0930@4.79': [guide(['Vancouver', 'alternate route', '159 km'], { shields: [tch('W')] })],
  '0930@5.16': [white(['U-turn route', '500 m'])],
  '0930@27.01': [{ kind: 'warning', symbol: 'winding' }, { kind: 'plate', lines: ['When flashing'] }],
  '0930@65.96': [guide(['North Bend'], { arrow: 'left' })],
  '0930@65.63': [blue(['Forest fire', 'information'])],
  '0930@91.88': [guide(['Thompson-Nicola', 'District'])],
  '0930@104.15': [yellow(['Winding highway', '70 km/h'])],
  '0930@107.45': [guide(['Lytton', 'Lillooet', 'Turn left 1 km'], { shields: [bc('12', 'N')] })],
  '0932@16.9': [yellow(['Curves', '50 km/h'])],
  '0932@35.1': [guide(['Junction', '300 m'], { shields: [bc('8')] })],
  '0934@1.71': [rows('destinations', [['100 Mile House', '161'], ['Williams Lake', '252'], ['Prince George', '491']])],
  '0934@30.69': [rows('destinations', [['100 Mile House', '131'], ['Williams Lake', '222'], ['Prince George', '461']])],
  '0934@6.07': [guide(['Kamloops', 'Forest District'])],
  '0936@2.98': [rows('destinations', [['Ashcroft', '10'], ['Spences Bridge', '48'], ['Junction Hwy 8', '49']])],
  '0938@69.47': [guide(['Vancouver', 'Kelowna', '2 km'], { shields: [bc('5', 'S')] })],
  '0938@70.31': [guide(['Vancouver', 'Kelowna', '1 km'], { shields: [bc('5', 'S')] })],
  '0938@70.94': [rows('destinations', [['Junction Hwy 99', '82'], ['Lillooet', '157'], ['Prince George', '523']])],
  '0938@71.43': [guide(['Kamloops', 'Jasper'], { shields: [tch('E')], arrow: 'down' }), guide(['Vancouver', 'Kelowna'], { shields: [bc('5', 'S')], arrow: 'exit' })],
  '2052@0.26': [exitDirection('362', ['Cache Creek'], [tch('W')], { band: 'EXIT ONLY' })],
  '2052@0.47': null, // over the westbound carriageway only
  '2052@2.23': [rows('next-exits', [['Copperhead Dr', '1.5 km'], ['Pacific Way', '3 km'], ['Hillside Way', '4 km']])],
  '2052@4.78': [exitAdvance('367', ['Pacific Way', 'Thompson Rivers University'], '500 m')],
  '2052@5.14': [guide(['Kamloops', 'Salmon Arm'], { shields: [tch('E')], arrow: 'down' }), guide(['Hillside Way', 'Use Exit 368'])],
  '2052@6.15': [exitDirection('368', ['Hillside Way', 'Merritt'], [bc('5A', 'S')])],
  '2062@0.56': [yellow(['Runaway lane', '2.8 km']), guide(['Salmon Arm · Jasper'], { shields: [tch('E'), bc('5', 'N')], arrow: 'down' }), exitAdvance('369', ['Columbia St', 'City Centre'], '400 m')],
  '2062@0.94': [yellow(['Runaway lane', '2.4 km']), exitDirection('369', ['Columbia St', 'City Centre'])],
  '2062@2.71': [yellow(['Runaway lane', '600 m'])],
  '2062@3.85': [exitAdvance('374', ['Sun Peaks', 'Jasper'], '1000 m', [bc('5', 'N')])],
  '2062@4.35': [exitAdvance('374', ['Sun Peaks', 'Jasper'], '500 m', [bc('5', 'N')])],
  '2072@8.53': [exitDirection('384', ['Kipp Rd · Dallas Dr', 'Barnhartvale Rd'])],
  '2072@24.36': [exitAdvance('399', ['Vernon', 'Kelowna'], '1200 m', [bc('97', 'S')])],
  '2072@24.96': [exitAdvance('399', ['Vernon', 'Kelowna'], '600 m', [bc('97', 'S')])],
  '2079@1.65': [guide(['Okanagan-Shuswap', 'Highways District'])],
  '2079@11.56': [brown(['Pritchard', 'welcomes you'], { size: 'large' })],
  '2079@18.53': [yellow(['Wildlife corridor', 'drive with care', 'next 35 km'])],
  '2079@25.43': [guide(['Shuswap Ave', 'Chase', '1200 m'])],
  '2079@25.93': [guide(['Chase'], { arrow: 'left', tiny: ['Memorial Park'] })],
  '2079@35.98': [guide(['Columbia-Shuswap', 'Regional District'])],
  '2079@36.8': [brown(['Shuswap Lake', 'Provincial Park', '2 km'])],
  '2079@42.66': [yellow(['Sharp right curve', '60 km/h'])],
  '2079@46.3': [blue(['Sorrento 2 km', 'Services'])],
  '2079@52.92': [guide(['Cedar Dr', 'Golf Course Dr', '600 m'])],
  '2079@54.92': null, // a golf club's own stone sign on private land
  '2079@68.09': [brown(['Herald', 'Provincial Park', 'Sunnybrae 2 km'])],
  '2079@74.28': [white(['Slow down and', 'move over', '70 km/h'])],
  '1810@1.41': [guide(['Vancouver · Coast', 'alternate route'], { shields: [bc('97B', 'S')] })],
  '1810@24.03': [{ kind: 'community', name: 'Sicamous', detail: 'District' }],
  '1810@26.33': [guide(['Revelstoke', 'Golden'], { shields: [tch('E')], arrow: 'ahead' }), guide(['Vernon'], { shields: [bc('97A', 'S')], arrow: 'right' })],
  '1812@3.57': [blue(['Sicamous 2 km', 'Services'])],
  '1812@39.71': [blue(['Enchanted Forest', '500 m'])],
  '1812@50.76': [yellow(['Avalanche', 'paths 19.7 & 19.9'])],
  '1815@0.28': [brown(['Revelstoke'], { size: 'large' })],
  '1815@1.61': [guide(['Kamloops'], { shields: [tch('W')], arrow: 'ahead' }), guide(['Mica Creek'], { shields: [bc('23', 'N')], arrow: 'right' })],
  '1815@4.77': [yellow(['Check your fuel', 'Next service 150 km'])],
  '1815@7.28': [yellow(['Check your fuel', 'Next service 150 km'])],
  '1815@17.06': [brown(['Western gateway to the', 'mountain national parks'])],
  '1815@17.65': [blue(['Parks Canada', 'information 1 km'])],
  '1815@19.56': [yellow(['You are in', 'avalanche country'])],
  '1815@21.57': [brown(['Meadows in the Sky', 'Parkway 20 km'])],
  '1815@31.16': [brown(['Mount Revelstoke', 'National Park'], { size: 'large' })],
  '1815@31.82': warning('rockfall', '2 km'),
  '1815@32.89': [white(['Albert Canyon', 'chain up area', '1200 m'])],
  '1815@33.32': [white(['Chain up area', '1 km ahead'])],
  '1815@44.32': warning('slippery', 'Road ices · 5 km'),
  '1815@44.68': [white(['Trucks over 5500 kg', 'check brakes', 'exit 600 m'])],
  '1815@45.14': [white(['Brake check', 'Illecillewaet', '1200 m'])],
  '1815@48.89': [guide(['Rocky Mountain', 'Highways District'])],
  '1819@1.42': [guide(['Rocky Mountain', 'Highways District'])],
  '1817@0.16': [brown(['Glacier', 'National Park'], { size: 'large' })],
  '1817@43.59': [brown(['Glacier', 'National Park'], { size: 'large' })],
  '1817@10.67': [brown(['Rogers Pass', 'National Historic Site'], { size: 'large' })],
  '1817@13.64': [brown(['Loop Brook', 'Campground 700 m', 'Trail 900 m'])],
  '1817@15.18': [brown(['Loop Brook', 'Trail 600 m', 'Campground 800 m'])],
  '1817@19.59': [brown(['Rogers Pass', '1330 m'], { size: 'large' })],
  '1817@20.23': [blue(['Services 500 m', 'Next services 79 km'])],
  '1817@23.14': [yellow(['Caution', 'dark tunnel'])],
  '1817@23.64': [yellow(['Caution', 'use lights'])],
  '1817@23.85': [yellow(['When flashing', 'reduce speed', '40 km/h'])],
  '1817@27.02': [yellow(['When flashing', 'reduce speed', '40 km/h'])],
  '1817@33.07': [brown(['Beaver Valley', 'Bald Mountain'])],
  '1817@42.05': [yellow(['Large areas of park closed', 'for avalanche control'])],
  '1819@25.67': warning('grade', '6% · 4 km'),
  '1819@27.69': warning('grade', '8%'),
  '1819@30.89': [white(['Vehicles over 5500 kg', 'report to scale'])],
  '1819@31.05': [guide(['Median scale', '600 m'])], '1819@33.36': [guide(['Median scale', '600 m'])], '1819@33.86': [guide(['Median scale', '1200 m'])],
  '1819@31.18': [guide(['Hwy 1 west'], { lamp: 'OPEN' })],
  '1819@31.39': [guide(['Median scale'], { lamp: 'CLOSED' })], '1819@33.06': [guide(['Median scale'], { lamp: 'CLOSED' })],
  '1819@31.7': [guide(['Golden', 'Banff'], { shields: [tch('E')], arrow: 'ahead' })],
  '1819@31.7L': [yellow(['Slow trucks merging', 'from left'])],
  '1819@32.62': [guide(['Revelstoke', 'Kamloops'], { shields: [tch('W')], arrow: 'ahead' })],
  '1819@46.11': warning('trucks-entering', '200 m'),
  '1819@48.8': [yellow(['Check your fuel', 'Next service', 'Revelstoke 146 km'])],
  '1822@1': [blue(['Services', 'Next exit'])],
  '1822@2.42': [brown(['Town of Golden'], { size: 'large' })],
  '1822@10.11': [blue(['Kicking Horse', 'rest area', '1200 m'])],
  '1822@10.71': [blue(['Kicking Horse', 'rest area'], { arrow: 'left' })],
  '1822@10.41': [blue(['Ten Mile Hill', 'truck rest stop', '6 km'])],
  '1822@15.86': [blue(['Ten Mile Hill', 'truck rest stop', '600 m'])],
  '1822@13.34': [...warning('elk', 'Next 3 km')], '1822@23.91': [...warning('elk', 'Next 3 km')],
  '1829@0.12': [brown(['Yoho', 'National Park'], { size: 'large' })],
  '1829@0.99': [guide(['Through traffic'], { arrow: 'down' }), brown(['Park pass'], { arrow: 'exit' })],
  '1829@27.03': [brown(['Natural Bridge', 'Emerald Lake'], { arrow: 'left' })],
  '1829@28.39': [guide(['Field', 'Next exit 1 km', 'Services'])],
  '1829@28.96': [guide(['Field', 'Services'], { arrow: 'right' })],
  '1829@30.54': [white(['Chain up area', '1000 m'])],
  '1829@30.88': [guide(['Field', 'Next exit 1.5 km', 'Services'])],
  '1829@33.26': [brown(['Takakkaw Falls', 'Kicking Horse', 'Monarch'], { arrow: 'right' })],
  '1829@38.99': [white(['Chain off area', '800 m'])],
  '1829@39.3': [white(['Overflow', 'chain off area', '2 km'])],
  '1829@42.28': [white(['Trucks over 5500 kg', 'check brakes', 'exit 800 m'])],
  '1829@44.19': [brown(['Banff · Yoho', 'National Park boundary', '1 km'])],
  '1829@45.52': [white(['Welcome to', 'British Columbia'], { size: 'large' })],
  '1829@45.62': [white(['Welcome to Alberta', 'Wild Rose Country'], { size: 'large' })],
};

/** Metres as posted: "1200M", ".6", "2KM", "400 M". */
function distance(text) {
  const m = /^(\d*\.?\d+) ?(M|KM)$/.exec(text.trim());
  return m ? `${m[1]} ${m[2].toLowerCase()}` : null;
}

/** The faces of one row, or null when nothing should stand there. `null` for unreadable text throws, so no row is dropped silently. */
export function facesFor(segment, km, code, text, side) {
  // A hand-written face may name the side or the row's code where two rows share a kilometre.
  const key = `${segment}@${km}`;
  if (code !== 'S4') for (const k of [key + side, `${key}#${code}`, key]) if (k in FACES) return FACES[k];
  const body = text.replace(/^(?:O\/H )?SIGN(?:S| BRIDGE)?(?: BRIDGE)?: /, '').replace(/^O\/H /, '').trim();
  let m;
  if ((m = /^(\d+) KM POST/.exec(body))) return [{ kind: 'km-post', km: Number(m[1]) }];
  if ((m = /^(\d+) KM\/H/.exec(body))) return [kmh(Number(m[1]))];
  if (/^VARIABLE SPEED LIMIT/.test(body)) return [{ kind: 'variable-speed', kmh: 100 }];
  if (/^VARIABLE MESSAGE/.test(body)) return [VMS];
  const parts = body.split(/\s*\/\s*/).filter(Boolean);
  if ((m = /^EXIT (\d+[A-Z]?)(?: (.*))?$/.exec(parts[0]))) {
    const rest = [...(m[2] ? [m[2]] : []), ...parts.slice(1)], lines = []; let posted = null;
    for (const part of rest) {
      const own = /^(.*?) ?(\d+ ?M)$/.exec(part), d = distance(part);
      if (d) posted = d; else if (own && own[1]) { lines.push(pretty(own[1])); posted = distance(own[2]); }
      else if (part !== 'EXIT') lines.push(pretty(part));
    }
    if (!lines.length) return [{ kind: 'exit-gore', exit: m[1] }];
    const two = lines.length > 2 ? [lines[0], lines.slice(1).join(' · ')] : lines;
    return [posted ? exitAdvance(m[1], two, posted) : exitDirection(m[1], two)];
  }
  // "HOPE 47 / KAMLOOPS 248"
  const towns = parts.map(p => /^(.*\D) (\d+)$/.exec(p));
  if (towns.every(Boolean)) return [rows('destinations', towns.map(t => [pretty(t[1]), t[2]]))];
  if ((m = /^(?:SIGNS: )?ENTERING (CITY OF|TOWNSHIP OF|MUNICIPALITY OF|VILLAGE OF)? ?(.*)$/.exec(parts[0]))) {
    if (/FIRE PROT/.test(body)) return [guide([pretty(body.replace(/^ENTERING(\/LEAVING)? /, '').replace(/ FIRE PROT.*/, '').split('/')[0]), 'Fire Protection District'])];
    const kind = m[1] ? pretty(m[1].replace(' OF', '')) : undefined;
    return [{ kind: 'community', name: pretty(m[2]), ...(kind ? { detail: parts[1] ? `${kind} · ${parts[1].toLowerCase()}` : kind } : {}) }];
  }
  if (/FIRE PROT/.test(body)) return null; // the backs of the districts' boundary signs, for the other direction
  if ((m = /^WELCOME TO (.*)$/.exec(body))) return [{ kind: 'community', name: pretty(m[1]), detail: 'Welcome to' }];
  if ((m = /PARK(?: |$)/.exec(parts[0])) || /BOARDWALK|ROCKGARDEN|BEAVER VALLEY|BEAR CREEK FALLS|DISCOVERY CENTRE|SPIRAL TUNNELS|LAKE O'HARA|NATURAL BRIDGE|YOHO VALLEY|JUNIPER BEACH/.test(body)) {
    const lines = parts.flatMap(p => { const own = /^(.*?) (\d+(?:\.\d+)?) ?(M|KM)$/.exec(p), d = distance(p); return d ? [d] : own ? [pretty(own[1]), `${own[2]} ${own[3].toLowerCase()}`] : [pretty(p)]; });
    const unique = lines.filter((l, i) => i === lines.length - 1 || l !== lines.at(-1));
    return [brown(unique)];
  }
  if ((m = /^(?:NEXT )?PASSING LANE(?: \/)? ?(.*?)(?: AHEAD)?$/.exec(body))) return [white(['Next passing lane', distance(m[1]) ?? m[1].toLowerCase()])];
  if (/^RIGHT LANE ENDS/.test(body)) return warning('lane-ends-right', distance(parts[1]));
  if ((m = /^(?:CURVE (LEFT|RIGHT) ARROW|(LEFT|RIGHT) CURVE) \/ (\d+)/.exec(body))) return warning(`curve-${(m[1] ?? m[2]).toLowerCase()}`, `${m[3]} km/h`);
  if ((m = /^REVERSE CURVE (LEFT|RIGHT) \/ (\d+)/.exec(body))) return warning(`reverse-${m[1].toLowerCase()}`, `${m[2]} km/h`);
  if ((m = /^FALLING ROCK(?:.*FOR (\d+) KM)?/.exec(body))) return warning('rockfall', m[1] ? `Next ${m[1]} km` : undefined);
  if ((m = /^([A-Z ]+) (\d+) ?KM$/.exec(body))) return [guide([pretty(m[1]), `${m[2]} km`])];
  if (/^MOT DISTRICT BOUNDARY/.test(body)) return [guide(['Highways District', 'boundary'])];
  throw new Error(`No face for ${key}${side}: ${code} ${text}`);
}

export function parseList(text) {
  const segments = new Map(); let current = null;
  for (const line of text.split(/\r?\n/)) {
    let m = /^Segment: (\d{4})(?: (.*))?$/.exec(line);
    if (m) { current = segments.get(m[1]) ?? { title: '', rows: [] }; if (m[2]) current.title = m[2]; segments.set(m[1], current); continue; }
    m = /^\s*(\d+\.\d\d) ([A-Z][A-Z0-9]) (.*?)(?: ([LRBMAU]))?$/.exec(line);
    if (m && current) current.rows.push({ km: Number(m[1]), code: m[2], text: m[3].trim(), side: m[4] ?? 'R' });
  }
  return segments;
}

export function importList(text, edition) {
  const segments = parseList(text), out = [], left = [], unread = [];
  for (const [id, twoWay = false] of SEGMENTS) {
    const segment = segments.get(id); if (!segment) throw new Error(`Segment ${id} is missing`);
    const signs = [], avalanchePaths = [];
    for (const row of segment.rows) {
      // Avalanche paths: some rows are placed "at sign", the numbered marker beside the road.
      if (row.code === 'V1') {
        avalanchePaths.push(row.km);
        const number = /PATH #([\d.]+).*\(AT SIGN/.exec(row.text)?.[1];
        if (number) signs.push({ km: row.km, side: row.side, mount: 'ground', faces: [yellow(['Avalanche path', number], { size: 'small' })] });
        continue;
      }
      if (!/^S[1-4]$/.test(row.code)) continue;
      let faces;
      try { faces = facesFor(id, row.km, row.code, row.text, row.side); } catch (error) { unread.push(error.message); continue; }
      if (!faces) { left.push(`${id}@${row.km}`); continue; }
      signs.push({ km: row.km, side: row.side, mount: row.code === 'S2' ? 'overhead' : row.code === 'S3' ? 'bridge' : 'ground', faces });
    }
    // Where the inventory puts exits and entrances: the gore an exit's signs belong to.
    const exits = segment.rows.filter(r => r.code === 'B3' && (!twoWay || r.side !== 'L')).map(r => ({ km: r.km, exit: /EXIT (\d+[A-Z]?)/.exec(r.text)?.[1] ?? null })).filter(r => r.exit);
    out.push({ id, title: segment.title, twoWay, lengthKm: Math.max(...segment.rows.map(r => r.km)), exits, ...(avalanchePaths.length ? { avalanchePaths } : {}), signs });
  }
  if (unread.length) throw new Error(`Rows without a face:\n${unread.join('\n')}`);
  return {
    schema: 1,
    source: `BC Ministry of Transportation and Transit, Landmark Kilometre Inventory, edition ${edition}`,
    sourceUrl: 'https://www2.gov.bc.ca/assets/gov/driving-and-transportation/transportation-infrastructure/engineering-standards-and-guidelines/traffic-engineering-and-safety/highway-safety/lki/lki_bc_202607.pdf',
    sourceTextSha256: createHash('sha256').update(text).digest('hex'),
    licence: 'No licence statement was found in the document (checked 2026-12-23). Only facts are taken from it: where a sign stands and what it tells drivers, rewritten as faces of this game. The owner should confirm the reuse terms with the ministry before a release relies on them.',
    left, segments: out,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [file, edition] = process.argv.slice(2);
  if (!file || !/^\d{6}$/.test(edition ?? '')) throw new Error('Usage: node scripts/signs/import-landmarks.mjs <text of the inventory> <YYYYMM>');
  const data = importList(readFileSync(file, 'utf8'), edition);
  const lines = data.segments.map(s => `    {"id": ${JSON.stringify(s.id)}, "title": ${JSON.stringify(s.title)}, "twoWay": ${s.twoWay}, "lengthKm": ${s.lengthKm},\n     "exits": ${JSON.stringify(s.exits)},\n${s.avalanchePaths ? `     "avalanchePaths": ${JSON.stringify(s.avalanchePaths)},\n` : ''}     "signs": [\n${s.signs.map(x => '      ' + JSON.stringify(x)).join(',\n')}\n     ]}`);
  const { segments, ...head } = data; void segments;
  writeFileSync('tools/signs/highway-1-signs.json', JSON.stringify(head, null, 2).replace(/\n}$/, `,\n  "segments": [\n${lines.join(',\n')}\n  ]\n}\n`));
  console.log(data.segments.map(s => `${s.id}:${s.signs.length}`).join(' '), 'left out', data.left.join(' '));
}
