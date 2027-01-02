/**
 * G12/G25: a drive that has visited every chapter of the story must still save. The bound on the visited chapters is the
 * story's own length, not a number written down beside it: the day a chapter is added, a hard-coded count would refuse
 * the save of every drive that has reached the last one, and the drive would stop being written at all.
 */
import { expect, it } from 'vitest';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { CHAPTERS } from '../src/race/story';
import type { ChapterDefinition } from '../src/race/types';
import { validateSnapshot } from '../src/storage/save';

type ChapterSave = { campaign: { story: { visited: string[]; chapterId: string; currentText: string; speaker: string; objective: string; presentation?: unknown } } };
const base = () => (JSON.parse(gunzipSync(readFileSync('tests/fixtures/old-saves/9ace6ca-chase.json.gz')).toString()) as { snapshot: ChapterSave }).snapshot;
const extraChapter = { id: 'pei-crossing', title: 'The last shore', region: 'Atlantic', objective: 'Reach the far coast.', speaker: 'Celia', text: 'One more road.', beats: [{ speaker: 'Celia', text: 'One more road.', durationS: 2 }] } as unknown as ChapterDefinition;
/** A save of a drive that has been through every chapter the story has. */
function throughEveryChapter() {
  const snapshot = base();
  snapshot.campaign.story.visited = CHAPTERS.map(chapter => chapter.id);
  snapshot.campaign.story.chapterId = CHAPTERS.at(-1)!.id;
  snapshot.campaign.story.currentText = CHAPTERS.at(-1)!.text; snapshot.campaign.story.speaker = CHAPTERS.at(-1)!.speaker; snapshot.campaign.story.objective = CHAPTERS.at(-1)!.objective;
  delete snapshot.campaign.story.presentation;
  return snapshot;
}

it('saves a drive that has visited every chapter, including one the story gains later', () => {
  expect(() => validateSnapshot(throughEveryChapter())).not.toThrow();
  const story = CHAPTERS as unknown as ChapterDefinition[], was = CHAPTERS.length;
  story.push(extraChapter);
  try {
    expect(() => validateSnapshot(throughEveryChapter())).not.toThrow();
  } finally { story.length = was; }
});

it('still refuses a chapter the story does not have, and the same chapter twice', () => {
  // One name the story does not have, in place of a real one so the list is still the story's length.
  const unknown = throughEveryChapter(); unknown.campaign.story.visited = [...unknown.campaign.story.visited.slice(1), 'not-a-chapter'];
  expect(() => validateSnapshot(unknown)).toThrow(/Unknown visited chapter/);
  const twice = throughEveryChapter(); const visited = twice.campaign.story.visited as string[]; visited[visited.length - 1] = visited[0]!;
  expect(() => validateSnapshot(twice)).toThrow(/Inconsistent visited chapters/);
});
