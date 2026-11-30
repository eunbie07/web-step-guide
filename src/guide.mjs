export const practiceUrl = 'http://127.0.0.1:4173/practice.html';
export const portName = 'web-step-guide';
export const targetId = 'show-hours';
export const libraryUrl = 'https://sfpl.org/locations';
export const muniUrl = 'https://www.sfmta.com/fares/free-muni-seniors-ages-65';
const libraryHash = '#!/filters?sort_by=weight&sort_order=ASC';

export function taskForUrl(value) {
  if (value === practiceUrl) return 'practice';
  if (value === muniUrl || value === muniUrl + '/') return 'muni';
  if (typeof value !== 'string') return undefined;
  let url;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.origin === 'https://sfpl.org' && /^\/locations\/?$/.test(url.pathname) &&
      !url.username && !url.password && !url.search && (!url.hash || url.hash === libraryHash)) {
    return 'sfpl';
  }
}

export function isDisplayedHours(hours) {
  return typeof hours === 'string' && hours.length <= 40 &&
    /^(?:closed|\d{1,2}(?::[0-5]\d)?(?:\s*[ap]\.?m\.?)?\s*[-–—]\s*\d{1,2}(?::[0-5]\d)?(?:\s*[ap]\.?m\.?)?)$/i.test(hours);
}

const tasks = {
  practice: {
    step: { id: 'view-hours', purpose: 'Understand where to find the opening hours' },
    target: { id: targetId, label: 'Show opening hours', role: 'button', enabled: true },
    fact: { id: 'opens-hours', text: 'The Show opening hours button reveals the opening hours on this page.' },
    example: 'This button shows the opening hours.',
    reviewed: /^(?:This|The) (?:Show opening hours )?button (?:shows|reveals|displays) (?:you )?the opening hours(?: on this page)?\.$/i
  },
  sfpl: {
    step: { id: 'view-main-library-hours', purpose: 'Find Saturday hours for Main Library' },
    target: { id: 'main-library-quick-view', label: 'Quick View', role: 'link', enabled: true },
    fact: { id: 'quick-view-opens-hours', text: 'The Quick View link opens a window with the opening hours for Main Library.' },
    example: 'Quick View shows the opening hours for Main Library.',
    reviewed: /^(?:Quick View|(?:This|The) (?:Quick View )?link) (?:opens a (?:window|dialog) (?:with|showing)|shows|displays|reveals) (?:the )?(?:opening |Saturday )?hours for (?:the )?Main Library\.$/i
  }
};

const noApprovedExplanation = 'No approved explanation.';
const muniBranches = {
  'online-card': {
    panel: {
      instruction: 'Find the instruction for people with a registered Senior Clipper card.',
      preparation: 'The serial number of your registered Senior Clipper card.',
      route: 'Apply online now'
    },
    step: { id: 'muni-online-card', purpose: 'Understand the requirement for a registered Senior Clipper card' },
    target: { id: 'muni-online-card-link', label: 'Apply online now', role: 'link', enabled: true },
    fact: { id: 'muni-card-serial-number', text: 'The online form asks for the serial number of the registered Senior Clipper card.' },
    options: ['The online form asks for your Senior Clipper card number.',
      'The online application needs the serial number of your registered Senior Clipper card.'],
    reviewed: /^The online (?:form|application) (?:asks for|requires|needs) (?:(?:the|your) (?:registered )?Senior Clipper card (?:serial )?number|the serial number (?:of|on) (?:your|the) registered Senior Clipper card)\.$/i
  },
  'online-no-card': {
    panel: {
      instruction: 'Find the instruction for people without a registered Senior Clipper card.',
      preparation: 'A copy or photo of a document that shows your age.',
      route: 'Apply online now'
    },
    step: { id: 'muni-online-no-card', purpose: 'Understand proof of age for the online application' },
    target: { id: 'muni-online-no-card-link', label: 'Apply online now', role: 'link', enabled: true },
    fact: { id: 'muni-proof-of-age', text: 'Proof of age means a document that shows your age.' },
    options: ['Proof of age means a document that shows your age.',
      'Proof of age is a document that shows how old you are.'],
    reviewed: /^Proof of age (?:means|is) a document that (?:shows|proves|demonstrates|confirms) (?:your age|how old you are)\.$/i
  },
  paper: {
    panel: {
      instruction: 'Find the paper application under Apply by Mail or Drop-off.',
      preparation: 'A printed copy of the official application form.',
      route: 'Apply by Mail or Drop-off'
    },
    step: { id: 'muni-paper', purpose: 'Understand the paper application route' },
    target: { id: 'muni-paper-link', label: 'Paper application form', role: 'link', enabled: true },
    fact: { id: 'muni-paper-application', text: 'The paper application can be mailed or dropped off.' },
    options: ['The paper form can be mailed or dropped off.',
      'The paper application can be sent by mail or dropped off in person.'],
    reviewed: /^The paper (?:form|application) (?:can|may) be (?:mailed|sent by mail) or dropped off(?: in person)?\.$/i
  }
};

export function getMuniBranch(branch) {
  return guideTask('muni', branch)?.panel;
}

function guideTask(task, branch) {
  if (task === 'muni') {
    return typeof branch === 'string' && Object.hasOwn(muniBranches, branch) ? muniBranches[branch] : undefined;
  }
  return Object.hasOwn(tasks, task) ? tasks[task] : undefined;
}

export function createPrompt(snapshot) {
  const task = guideTask(snapshot.task ?? 'practice', snapshot.branch);
  if (snapshot.state !== 'ready' || !task) throw new Error('Current step is unavailable.');
  return JSON.stringify({
    instruction: [
      snapshot.task === 'muni'
        ? 'Choose the clearest approved wording for the reviewed fact. Copy it exactly.'
        : `Give one plain English sentence describing what the ${task.target.role} does.`,
      task.options ? `Approved wording: ${task.options.join(' / ')}` : `For example: ${task.example}`,
      'Use complete sentences with a period. State only the reviewed fact, without an instruction.',
      task.options ? `If the fact cannot be explained, use the unavailable status and “${noApprovedExplanation}”.`
        : 'If you cannot explain it, use the unavailable status and an empty explanation.'
    ].join(' '),
    language: 'en',
    step: task.step,
    target: task.target,
    fact: task.fact
  });
}

const reviewedSteps = [...Object.values(tasks), ...Object.values(muniBranches)];
export const explanationSchema = {
  type: 'object',
  properties: {
    targetId: { type: 'string', enum: reviewedSteps.map(task => task.target.id) },
    factId: { type: 'string', enum: reviewedSteps.map(task => task.fact.id) },
    status: { type: 'string', enum: ['explained', 'unavailable'] },
    explanation: { type: 'string' }
  },
  required: ['targetId', 'factId', 'status', 'explanation']
};

export function muniExplanationSchema(branch) {
  const task = guideTask('muni', branch);
  if (!task) throw new Error('Current Free Muni step is unavailable.');
  return {
    ...explanationSchema,
    properties: {
      ...explanationSchema.properties,
      targetId: { type: 'string', enum: [task.target.id] },
      factId: { type: 'string', enum: [task.fact.id] },
      explanation: { type: 'string', enum: [...task.options, noApprovedExplanation] }
    }
  };
}

export function parseExplanation(text, taskName = 'practice', branch) {
  const task = guideTask(taskName, branch);
  if (!task || typeof text !== 'string' || text.length > 1000) return null;
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || Object.keys(value).length !== 4 ||
    value.targetId !== task.target.id || value.factId !== task.fact.id ||
    value.status !== 'explained' || typeof value.explanation !== 'string') return null;

  // Only display explanations that express the verified fact of the current task.
  const explanation = value.explanation.trim();
  return explanation.length <= 160 && task.reviewed.test(explanation) ? explanation : null;
}

export function routeAllowed(mode, consent) {
  return mode === 'local' || (consent === true && (mode === 'cloud' || mode === 'hybrid'));
}

export function isCurrentRequest(snapshot, request, consent) {
  return snapshot?.state === 'ready' && Boolean(snapshot.documentId) && request != null &&
    Number.isSafeInteger(snapshot.revision) &&
    snapshot.documentId === request.documentId && snapshot.revision === request.revision &&
    snapshot.task === request.task && snapshot.branch === request.branch &&
    (snapshot.task !== 'muni' || Boolean(getMuniBranch(snapshot.branch))) &&
    routeAllowed(request.mode, consent);
}
