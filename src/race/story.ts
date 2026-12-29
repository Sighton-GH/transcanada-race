import {look as routeLook} from '../world/styles/active'
import type { ChapterDefinition, DialogueBeat, RivalState, StoryState } from './types';
import { assertStep } from './random';
/** Original fictional dialogue. Geography only selects a chapter through source-derived route markers. */
const SCRIPT: ReadonlyArray<readonly [string, string, string, string, ReadonlyArray<readonly [string, string]>]> = [
  ['pacific-launch', 'Pacific Launch', 'Coastal British Columbia', 'Leave Horseshoe Bay and settle into the journey.', [
    ['Celia', 'The bay is behind us. Sixteen cars, one continuous road, and a promise: the clock matters, but so does the story we bring to the other shore.'],
    ['Jules', 'The archive is recording. Not just engines. Voices, pauses, the things we notice when we stop watching the board.'],
    ['Elias', 'My friend drew this journey in a notebook and never got to make it. There is a blank page at the end. I would like to fill it.'],
    ['Celia', 'Then keep the channel open. Compete honestly, look after the car, and leave room for everybody else. We will meet the next horizon together.'],
  ]],
  ['canyon-run', 'Canyon Run', 'Interior British Columbia', 'Read the terrain and protect your vehicle.', [
    ['Mara', 'The land has changed the rhythm. A line that looked easy from far away asks a different question when you reach it.'],
    ['Luca', 'I thought the fastest answer was always the right one. My temperatures are making a persuasive argument against that.'],
    ['Mara', 'You can give away a moment and keep the rest of the journey. The car will tell you what it needs if you leave enough quiet to listen.'],
    ['Jules', 'Keeping that one. The archive is getting better than the speeches we rehearsed.'],
  ]],
  ['continental-divide', 'Continental Divide', 'Rocky Mountains', 'Cross the mountains with a sustainable reserve.', [
    ['Ari', 'Somewhere in these mountains, water chooses another ocean. I used to think a change of direction meant admitting defeat.'],
    ['Sana', 'Sometimes it just means reading the energy you actually have. The reserve is part of the plan, not a measure of courage.'],
    ['Ari', 'I left the old team because their plan had no room for a person to change. This time I want to finish with my own name on the decisions.'],
    ['Celia', 'It already is. Every kilometre you have driven belongs to you. None of it disappears when the horizon changes.'],
  ]],
  ['out-of-mountains', 'Out of the Mountains', 'Alberta foothills', 'Establish a consistent rhythm for the open country.', [
    ['Noah', 'The view opens, and suddenly every number on the board seems smaller. I had forgotten that feeling.'],
    ['Ava', 'I sketch the places between destinations. People call them empty until you ask them to describe what is there.'],
    ['Noah', 'This is my last long race for a while. I wanted a record of the journey before I started forgetting why I loved it.'],
    ['Jules', 'Then tell me what you see. We can leave the standings in the corner of the frame.'],
  ]],
  ['redline', 'Redline', 'Prairies', 'Balance pace, temperature and energy.', [
    ['Luca', 'I found a little more pace. Then I spent the next stretch watching the reserve fall faster than the distance.'],
    ['Sana', 'A short gain can become a long stop. Heat, drag and energy all collect what you owe them.'],
    ['Owen', 'The tyres keep their own account too. Smooth does not look dramatic from the outside. It feels different after a thousand kilometres.'],
    ['Luca', 'All right. A new goal: reach the next marker with something left to work with. You can put that in the archive.'],
  ]],
  ['prairie-pursuit', 'Prairie Pursuit', 'Prairies', 'Keep the journey controlled as fictional race pressure rises.', [
    ['Leila', 'When the pressure rises, I hear the last race again. I made one bad decision and spent the rest trying to outrun it.'],
    ['Theo', 'A mistake does not ask you for another one. The warning is information. Take the next moment as it comes.'],
    ['Leila', 'I owe the field a better finish than that. Not a grand gesture. Just choices I can stand behind when the channel goes quiet.'],
    ['Ren', 'We are still competing. We are also listening. Both things can be true.'],
  ]],
  ['canadian-shield', 'Canadian Shield', 'Canadian Shield', 'Find a measured pace through the changing landscape.', [
    ['Jules', 'There are stretches where I stop talking because the landscape seems to have already said enough.'],
    ['Elias', 'The notebook has a drawing of water between rock. No place name. He said he would recognize it when he arrived.'],
    ['Ava', 'You do not have to find the exact drawing to keep the promise. You are adding a page, not tracing one.'],
    ['Elias', 'I think that is the first thing anyone has said that makes the blank page feel possible.'],
  ]],
  ['into-night', 'Into the Night', 'Ontario', 'Maintain visibility and mechanical condition as the real-time journey continues.', [
    ['Theo', 'The chapter has a name. The sky keeps its own clock. Whatever light you find here, drive the conditions in front of you.'],
    ['Owen', 'A changing surface can announce itself quietly. I am giving the car time to answer before I ask for more.'],
    ['Jules', 'The recording has all these different rhythms now. Nobody is telling exactly the same story, even when we share the road.'],
    ['Theo', 'Good. A long journey should leave room for more than one way of remembering it.'],
  ]],
  ['capital-run', 'Capital Run', 'Ontario', 'Complete the regional sector without abandoning your reserve.', [
    ['Mei', 'I simulated this journey so many times that I thought surprise would mean the model had failed.'],
    ['Ren', 'Has it?'],
    ['Mei', 'The numbers were useful. They never told me why a voice on the radio could change the weight of a difficult hour.'],
    ['Celia', 'That is why the archive needs the people who made it. The result sheet cannot carry everything.'],
  ]],
  ['autoroute', 'Autoroute', 'Quebec', 'Continue east through the regional road network.', [
    ['Inès', 'On garde les promesses, pas seulement les records. We keep promises, not only records. My family used to say that before every departure.'],
    ['Ava', 'The names and buildings change, and the journey begins to feel new again. I am running out of pages.'],
    ['Inès', 'I used to remember every mistake with perfect clarity. I am trying to give the good moments the same attention.'],
    ['Jules', 'We have room for those. The archive does not have to choose only one version of us.'],
  ]],
  ['atlantic-pursuit', 'Atlantic Pursuit', 'New Brunswick', 'Prepare the car and its reserves for the final crossing.', [
    ['Ren', 'The finish is close enough to imagine. That is when patience becomes the hardest part of the strategy.'],
    ['Leila', 'I kept waiting for one perfect moment that would prove I had changed. It turns out to be a lot of ordinary moments in a row.'],
    ['Sana', 'Then give the final stretch the same care. Check the reserve. Leave the car able to finish what you started.'],
    ['Celia', 'The fictional airfield crew has the archive ready for its last passage. Reach the crossing first. The approach will be marked when it is time.'],
  ]],
  ['final-escape', 'Final Escape', 'Prince Edward Island', 'Complete the crossing, then follow the marked fictional finale objective.', [
    ['Elias', 'I know what belongs on the blank page now. Not a perfect journey. The names of the people who helped me make it.'],
    ['Jules', 'The last recording is waiting. Road, sea, and whatever we say when there is finally nothing left to chase.'],
    ['Celia', 'Another shore. The clock will keep its answer. We get to keep everything that happened between the start and this moment.'],
    ['Inès', 'One last promise, then. Finish the road you actually travelled. Let the story earn its ending.'],
  ]],
];
function beat(speaker: string, text: string): DialogueBeat {
  return { speaker, text, durationS: Math.max(6, Math.min(18, 2 + text.split(/\s+/).length / 2.8)) };
}
export const CHAPTERS: readonly ChapterDefinition[] = SCRIPT.map(([id, title, region, objective, lines]) => {
  const beats = lines.map(([speaker, text]) => beat(speaker, text));
  return { id, title, region, objective, speaker: beats[0]!.speaker, text: beats[0]!.text, beats };
});
export function chapterById(id: string): ChapterDefinition {
  const chapter = CHAPTERS.find(c => c.id === id);
  if (!chapter) throw new Error(`Unknown narrative chapter: ${id}`);
  return chapter;
}
export function createStory(enabled = true): StoryState {
  const first = CHAPTERS[0]!;
  if(routeLook)return {chapterId:first.id,visited:[first.id],visible:false,currentText:routeLook.title,speaker:'Route',objective:routeLook.title,presentation:{beatIndex:0,beatElapsedS:0,completed:true}};
  return { chapterId: first.id, visited: [first.id], visible: enabled, currentText: first.text, speaker: first.speaker, objective: first.objective,
    presentation: { beatIndex: 0, beatElapsedS: 0, completed: !enabled } };
}
export function enterChapter(state: StoryState, id: string): boolean {
  if (routeLook || state.visited.includes(id)) return false;
  const chapter = chapterById(id);
  state.chapterId = id; state.visited.push(id); state.visible = true;
  state.currentText = chapter.text; state.speaker = chapter.speaker; state.objective = chapter.objective;
  state.presentation = { beatIndex: 0, beatElapsedS: 0, completed: false };
  return true;
}
/** Advances only by active simulation time. Legacy v1 story saves begin at their current chapter. */
export function stepStory(state: StoryState, dt: number, rivals: readonly RivalState[] = []): void {
  assertStep(dt);
  if (routeLook || !state.visible || dt === 0) return;
  const chapter = chapterById(state.chapterId);
  const presentation = state.presentation ??= { beatIndex: 0, beatElapsedS: 0, completed: false };
  if (presentation.completed) { state.visible = false; return; }
  presentation.beatElapsedS += dt;
  while (presentation.beatElapsedS >= chapter.beats[presentation.beatIndex]!.durationS) {
    presentation.beatElapsedS -= chapter.beats[presentation.beatIndex]!.durationS;
    if (presentation.beatIndex === chapter.beats.length - 1) {
      presentation.completed = true; presentation.beatElapsedS = 0; state.visible = false; return;
    }
    presentation.beatIndex++;
  }
  const current = chapter.beats[presentation.beatIndex]!;
  const speaker = rivals.find(rival => rival.name.split(' ')[0] === current.speaker);
  state.speaker = speaker?.status === 'failed' ? `${current.speaker} · recorded message` : current.speaker;
  state.currentText = current.text;
}
export function dismissStory(state: StoryState): void {
  state.visible = false;
  state.presentation = { ...(state.presentation ?? { beatIndex: 0, beatElapsedS: 0 }), completed: true };
}
