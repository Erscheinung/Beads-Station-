// Request templates for quick capture (0.2.7): Bug, Feature, Spike. Each one
// prefills the context field with prompts to answer; every word stays editable.
// The last template used is remembered on this machine.
//
// TODO(you): want your own? Add an entry to REQUEST_TEMPLATES; the modal shows
// every entry as a chip, in this order.

export type RequestTemplateId = 'blank' | 'bug' | 'feature' | 'spike'

export interface RequestTemplate { id: RequestTemplateId; label: string; body: string }

export const REQUEST_TEMPLATES: readonly RequestTemplate[] = [
  { id: 'blank', label: 'Blank', body: '' },
  {
    id: 'bug',
    label: 'Bug',
    body: 'What happens:\n\nWhat should happen:\n\nSteps to reproduce:\n1. \n\nAcceptance:\n- [ ] The steps above no longer reproduce it\n- [ ] A test covers it',
  },
  {
    id: 'feature',
    label: 'Feature',
    body: 'Who is it for, and what do they want to do:\n\nWhy it matters:\n\nAcceptance:\n- [ ] \n- [ ] \n\nOut of scope:\n',
  },
  {
    id: 'spike',
    label: 'Spike',
    body: 'Question to answer:\n\nTime box:\n\nWhat a good answer looks like:\n- A short written finding with a recommendation\n- Links to anything tried\n',
  },
]

const STORAGE_KEY = 'bs.requestTemplate'

export function templateById(id: string | null): RequestTemplate {
  return REQUEST_TEMPLATES.find(template => template.id === id) ?? REQUEST_TEMPLATES[0]
}

export function lastTemplate(storage: Pick<Storage, 'getItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): RequestTemplate {
  try { return templateById(storage?.getItem(STORAGE_KEY) ?? null) } catch { return REQUEST_TEMPLATES[0] }
}

export function rememberTemplate(id: RequestTemplateId, storage: Pick<Storage, 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): void {
  try { storage?.setItem(STORAGE_KEY, id) } catch { /* not remembered */ }
}

/**
 * The context after picking a template: an empty or untouched field (still
 * exactly some template's text) is replaced; anything the user typed is kept
 * and the template goes below it.
 */
export function applyTemplate(current: string, template: RequestTemplate): string {
  const untouched = current.trim() === '' || REQUEST_TEMPLATES.some(other => other.body.trim() === current.trim())
  if (untouched) return template.body
  return template.body ? `${current.replace(/\s+$/, '')}\n\n${template.body}` : current
}
