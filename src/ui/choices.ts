/**
 * A question with a few answers, all of them in view: one button for each, over the select that holds the value.
 * The select stays in the page (out of sight and out of the tab order), so whatever reads or sets it works as before.
 */
export type Choice = readonly [value: string, text: string];
export function choiceField(id: string, label: string, choices: readonly Choice[], selected = choices[0]![0]): string {
  return `<div class="choice" role="group" aria-labelledby="${id}-label"><span class="choice-label" id="${id}-label">${label}</span><div class="segments">${choices.map(([value, text]) => `<button type="button" data-choose="${value}" data-for="${id}" aria-pressed="${value === selected}">${text}</button>`).join('')}</div><select id="${id}" class="choice-value" tabindex="-1" aria-hidden="true">${choices.map(([value, text]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${text}</option>`).join('')}</select></div>`;
}
/** The same with a line about each answer: for a choice that decides what the others are. */
export function cardField(id: string, label: string, choices: readonly (readonly [...Choice, about: string])[], selected = choices[0]![0]): string {
  return `<div class="choice card-choice" role="group" aria-labelledby="${id}-label"><span class="sr-only" id="${id}-label">${label}</span>${choices.map(([value, text, about]) => `<button type="button" data-choose="${value}" data-for="${id}" aria-pressed="${value === selected}"><strong>${text}</strong><small>${about}</small></button>`).join('')}<select id="${id}" class="choice-value" tabindex="-1" aria-hidden="true">${choices.map(([value, text]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${text}</option>`).join('')}</select></div>`;
}
/** Shows each select's value and what cannot be chosen now on its buttons. */
export function syncChoices(root: ParentNode): void {
  for (const field of root.querySelectorAll<HTMLElement>('.choice')) {
    const select = field.querySelector('select')!; field.classList.toggle('held', select.disabled);
    for (const button of field.querySelectorAll<HTMLButtonElement>('[data-choose]')) {
      button.setAttribute('aria-pressed', String(button.dataset.choose === select.value));
      const option = select.querySelector<HTMLOptionElement>(`option[value="${button.dataset.choose}"]`);
      button.disabled = select.disabled || !!option?.disabled; button.hidden = !!option?.hidden;
    }
  }
}
/** A press on an answer: the select takes the value and tells the page, as if it had been used itself. */
export function choose(root: ParentNode, button: HTMLElement): void {
  const select = root.querySelector<HTMLSelectElement>(`#${button.dataset.for}`); if (!select || select.disabled) return;
  select.value = button.dataset.choose!; select.dispatchEvent(new Event('change', { bubbles: true }));
}
