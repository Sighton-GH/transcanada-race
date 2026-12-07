import type { ChapterDefinition, StoryState } from './types';
export const CHAPTERS: readonly ChapterDefinition[] = [
  { id: 'pacific-launch', title: 'Pacific Launch', region: 'Coastal British Columbia', speaker: 'Celia', text: 'Morning lifts from the bay. Sixteen engines settle into silence. We made a promise: cross this country, keep each other honest, and bring every story to the other shore.', objective: 'Leave Horseshoe Bay and settle into the journey.' },
  { id: 'canyon-run', title: 'Canyon Run', region: 'Interior British Columbia', speaker: 'Mara', text: 'The hills do not care about the order on the board. Listen to the car. We have a long way to go.', objective: 'Read the terrain and protect your vehicle.' },
  { id: 'continental-divide', title: 'Continental Divide', region: 'Rocky Mountains', speaker: 'Ari', text: 'Every road has a point where the water chooses a different ocean. Perhaps this is ours.', objective: 'Cross the mountains with a sustainable reserve.' },
  { id: 'out-of-mountains', title: 'Out of the Mountains', region: 'Alberta foothills', speaker: 'Noah', text: 'The horizon has opened. A long view changes what feels urgent.', objective: 'Establish a consistent rhythm for the open country.' },
  { id: 'redline', title: 'Redline', region: 'Prairies', speaker: 'Sana', text: 'Everyone is watching the numbers. I am watching how far we still have to go.', objective: 'Balance pace, temperature and energy.' },
  { id: 'prairie-pursuit', title: 'Prairie Pursuit', region: 'Prairies', speaker: 'Leila', text: 'Last time, I mistook pressure for purpose. This time, I know what matters.', objective: 'Keep the journey controlled as fictional race pressure rises.' },
  { id: 'canadian-shield', title: 'Canadian Shield', region: 'Canadian Shield', speaker: 'Jules', text: 'Between the lakes, the radio goes quiet. There are some things a recording cannot hold.', objective: 'Find a measured pace through the changing landscape.' },
  { id: 'into-night', title: 'Into the Night', region: 'Ontario', speaker: 'Theo', text: 'The dark makes every light feel closer. Leave room for what you cannot see.', objective: 'Maintain visibility and mechanical condition.' },
  { id: 'capital-run', title: 'Capital Run', region: 'Ontario', speaker: 'Mei', text: 'I built a thousand simulations of this journey. None included how much the company would matter.', objective: 'Complete the regional sector without abandoning your reserve.' },
  { id: 'autoroute', title: 'Autoroute', region: 'Quebec', speaker: 'Inès', text: 'On connaît la route par les histoires. The names change, but the promise remains.', objective: 'Continue east through the regional road network.' },
  { id: 'atlantic-pursuit', title: 'Atlantic Pursuit', region: 'New Brunswick', speaker: 'Ren', text: 'The finish is close enough to imagine. That is when patience becomes the hardest part.', objective: 'Prepare the car for the final crossing.' },
  { id: 'final-escape', title: 'Final Escape', region: 'Prince Edward Island', speaker: 'Celia', text: 'Another shore. Another beginning. Whatever the board says, this road belongs to all of us now.', objective: 'Complete the crossing, then follow the fictional finale objective.' },
];
export function chapterById(id: string): ChapterDefinition {
  const chapter = CHAPTERS.find(c => c.id === id);
  if (!chapter) throw new Error(`Unknown narrative chapter: ${id}`);
  return chapter;
}
export function createStory(): StoryState {
  const first = CHAPTERS[0]!;
  return { chapterId: first.id, visited: [first.id], visible: true, currentText: first.text, speaker: first.speaker, objective: first.objective };
}
export function enterChapter(state: StoryState, id: string): boolean {
  if (state.visited.includes(id)) return false;
  const chapter = chapterById(id);
  state.chapterId = id; state.visited.push(id); state.visible = true;
  state.currentText = chapter.text; state.speaker = chapter.speaker; state.objective = chapter.objective;
  return true;
}
