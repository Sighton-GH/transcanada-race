import type { Note } from './types.ts';
const titles: [Note['level'], string][] = [['stop', 'To mend'], ['left-out', 'Left out'], ['made', 'Made or moved'], ['default', 'Taken by default'], ['note', 'Worth knowing']];
/** What was found, for a reader: every kind once, worst first, with how often it was found, the first places and the reason. All of it is in report.json. */
export function findings(notes: Note[], show = 6): string[] {
  const out: string[] = [];
  for (const [level, title] of titles) {
    const kinds = new Map<string, Note[]>();
    for (const n of notes)
      if (n.level === level) {
        // Numbers and names of single things differ from place to place, the kind of finding does not.
        const key = (n.what.replace(/(Overlaps|Crosses|Clear zone|Missing|Incomplete|from) \S*[-_\d]\S*/, '$1 …').replace(/-?\d+(\.\d+)?(e[-+]?\d+)?/g, '#') + '|' + n.why.replace(/-?\d+(\.\d+)?/g, '#'));
        kinds.set(key, [...kinds.get(key) ?? [], n]);
      }
    if (!kinds.size)
      continue;
    out.push('', '## ' + title, '');
    for (const list of kinds.values()) {
      const [first] = list, places = [...new Set(list.map(n => n.where))], what = list.length === 1 ? first.what : first.what.replace(/ \S*[-_]\S*\d\S*$/, '') + ' (' + list.length + ' times)';
      out.push('- **' + what + '**: ' + places.slice(0, show).join(', ') + (places.length > show ? ' and ' + (places.length - show) + ' more' : '') + '. ' + first.why + '.');
    }
  }
  return out;
}
