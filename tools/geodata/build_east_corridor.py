#!/usr/bin/env python3
"""Surveys of the 40 sections beyond Banff (km 944 to 5,844): lanes, divided stretches, medians, speed limits and
structures from the National Road Network and OpenStreetMap.

  python tools/geodata/build_east_corridor.py check   # works everything out again and says what differs; writes nothing
  python tools/geodata/build_east_corridor.py build   # writes the files below

  tools/corridor/hwy1-<id>.json                              the surveys
  tools/hwy1/<id>.json                                       the stages (input of scripts/hwy1/build-leg.mjs)
  assets/geodata/national-eastbound-line-v1.json.gz          the line where the planned one runs on the westbound carriageway
  artifacts/temp/east-corridor/leg-entries.json              entries for tools/legs/highway-1-legs.json, which is kept by hand

Both take under a minute and need numpy only, no network: the answers of the two services asked are kept in
tools/geodata/east_corridor/sources. To read the map anew, move those files away and add --fetch (one request at a time;
both services are free and shared, so do it seldom). After a build the changed sections' packages have to be made again
(docs/RACE-ROUTE.md, "Adding a section").

A wrong lane count or limit is best put right in OpenStreetMap and fetched, or by hand in the survey; `check` then
names that survey as different from its data.
"""
from __future__ import annotations

import argparse
import gzip
import json
import sys

from east_corridor import attributes, carriageways, legs, places, sections, surveys
from east_corridor.common import EASTBOUND_LINE, ROOT, Answers, Line


def survey(fetch=False):
    """Every step in order: ({file: bytes}, leg entries)."""
    line, answers = Line(), Answers(fetch)
    ways = carriageways.map_ways(line, answers)
    s, right, left = carriageways.other_carriageway(line)
    eastbound = carriageways.already_eastbound(s, ways, answers)
    offsets, from_map = carriageways.fill_holes(line, carriageways.offsets_to_eastbound(line, s, eastbound), answers)
    spans = carriageways.eastbound_spans(line, offsets, from_map, answers)
    at, divided = attributes.road_attributes(line, s, right, left, ways, spans, offsets, carriageways.ways_on_moved_line(line, offsets, answers))
    answers.save()
    names, plan = places.places(line, s, fetch), sections.plan_sections(line, spans, divided)
    files = {EASTBOUND_LINE: surveys.eastbound_file(spans)}
    files.update((name, text.encode()) for name, text in surveys.write_surveys(line, at, plan, names).items())
    return files, legs.leg_entries(at, plan, names)


def differences(files):
    """Files that are missing or say something else. Compressed ones are compared unpacked: another zlib packs them differently."""
    unpack = lambda name, data: gzip.decompress(data) if name.endswith('.gz') else data.replace(b'\r\n', b'\n')
    return [name for name, data in files.items() if not (ROOT / name).exists() or unpack(name, (ROOT / name).read_bytes()) != unpack(name, data)]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', choices=('build', 'check'))
    parser.add_argument('--fetch', action='store_true', help='ask the services for answers that are not kept')
    options = parser.parse_args()
    files, entries = survey(options.fetch)
    changed = differences(files)
    for name in changed:
        print(('written: ' if options.command == 'build' else 'out of date: ') + name)
        if options.command == 'build':
            (ROOT / name).write_bytes(files[name])
    other = legs.leg_differences(entries)
    for name in other:
        print('the list says something else: ' + name)
    if options.command == 'build':
        work = ROOT / 'artifacts/temp/east-corridor'
        work.mkdir(parents=True, exist_ok=True)
        (work / 'leg-entries.json').write_text(json.dumps(entries, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'{len(files)} files, {len(changed)} different')
    return 1 if options.command == 'check' and (changed or other) else 0


if __name__ == '__main__':
    sys.exit(main())
