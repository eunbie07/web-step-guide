import { createPrompt, getMuniBranch, isCurrentRequest, isDisplayedHours, parseExplanation, portName, routeAllowed, taskForUrl } from './guide.mjs';
import { cloudConfigured, explainWithFirebase, firebaseConfigured, inferMuniQuestionOnDevice, prepareModel } from './firebase.mjs';
import { createGuideSurface } from './library-a2ui.mjs';
import { suggestMuniChoice } from './muni-question.mjs';

const help = document.querySelector('#help');
const stop = document.querySelector('#stop');
const close = document.querySelector('#close');
const status = document.querySelector('#status');
const highlight = document.querySelector('#highlight');
const place = document.querySelector('#place');
const taskTitle = document.querySelector('#task-title');
const guideSurface = document.querySelector('#library-surface');
const libraryLink = document.querySelector('#library-link');
const muniLink = document.querySelector('#muni-link');
const muniChoices = document.querySelector('#muni-choices');
const muniCard = document.querySelector('#muni-card');
const muniCardTip = document.querySelector('#muni-card-tip');
const muniContinue = document.querySelector('#muni-continue');
const muniFeedback = document.querySelector('#muni-feedback');
const muniChange = document.querySelector('#muni-change');
const muniExplain = document.querySelector('#muni-explain');
const muniAiProgress = document.querySelector('#muni-ai-progress');
const muniReturn = document.querySelector('#muni-return');
const muniSetup = document.querySelector('#muni-setup');
const muniQuestionTools = document.querySelector('#muni-question-tools');
const muniQuestionForm = document.querySelector('#muni-question-form');
const muniQuestion = document.querySelector('#muni-question');
const muniQuestionStatus = document.querySelector('#muni-question-status');
const muniManualChoices = document.querySelector('#muni-manual-choices');
const muniSuggest = document.querySelector('#muni-suggest');
const muniUseSuggestion = document.querySelector('#muni-use-suggestion');
const muniReviewCard = document.querySelector('#muni-review-card');
const explanation = document.querySelector('#explanation');
const consent = document.querySelector('#consent');
const mode = document.querySelector('#mode');
const prepare = document.querySelector('#prepare');
const explain = document.querySelector('#explain');
const aiStatus = document.querySelector('#ai-status');

let connection;
let connectionVersion = 0;
let requestId = 0;
let explanationRevision = 0;
let pending;
let preparation;
let readyMode;
let questionRequest;
let suggestedChoice;
const surface = createGuideSurface(guideSurface, { highlight: highlightSnapshot, check: checkMuniSnapshot });

document.querySelector('#ai-options').hidden = !firebaseConfigured;
document.querySelector('#ai-tools').hidden = !firebaseConfigured;
document.querySelector('#cloud-options').hidden = !cloudConfigured;
document.querySelector('#ai-config').textContent = cloudConfigured
  ? 'Cloud messages contain only reviewed details about the current step.'
  : 'AI suggestions and explanations run on this device. Chrome may need to download the model first.';
if (firebaseConfigured && !cloudConfigured) {
  document.querySelector('#ai-tools .pictogram-label > span').textContent = 'AI on this device';
}
updateAiControls();

function showGuide(snapshot) {
  const { task, state } = snapshot ?? {};
  const idle = !state;
  const muni = task === 'muni';
  const choosing = muni && state === 'choosing';
  const useA2ui = (task === 'sfpl' || muni) && (state === 'ready' || state === 'done');
  const focusedButton = document.activeElement;
  const wasInSurface = guideSurface.contains(focusedButton);
  const wasInChoices = muniChoices.contains(focusedButton);
  const titles = {
    practice: ['Practice page', 'Find opening hours'],
    sfpl: ['San Francisco Public Library', 'Find Saturday hours'],
    muni: ['San Francisco Municipal Transportation Agency', 'Prepare for Free Muni']
  };
  const [placeName, heading] = titles[task] ?? ['Website guide', 'Find your next step'];
  place.textContent = placeName;
  taskTitle.textContent = heading;
  status.classList.toggle('visually-hidden', useA2ui);
  help.hidden = !idle;
  libraryLink.hidden = !idle;
  muniLink.hidden = !idle;
  highlight.hidden = task !== 'practice' || state !== 'ready';
  muniChoices.hidden = !choosing;
  muniQuestionTools.hidden = !choosing || !firebaseConfigured;
  if (muniQuestionTools.hidden) closeMuniQuestion();
  muniChange.hidden = !muni || choosing;
  muniExplain.hidden = !firebaseConfigured || !muni || state !== 'ready';
  setMuniFeedback();
  stop.hidden = stop.disabled = idle;
  const moveFocus = document.hasFocus() && (wasInSurface || (wasInChoices && !choosing) ||
    ([help, highlight, stop, muniChange, muniExplain].includes(focusedButton) && focusedButton.hidden));
  const focusSurface = useA2ui && (state === 'ready' || muni);
  if (useA2ui) surface.render(snapshot, status.textContent, moveFocus && focusSurface, getMuniBranch(snapshot.branch));
  else surface.clear();
  if (moveFocus && choosing) {
    (muniChoices.querySelector('input[name="apply-route"]:checked') ??
      muniChoices.querySelector('input[name="apply-route"]')).focus();
  } else if (moveFocus && !focusSurface) {
    (idle ? help : state === 'ready' ? highlight : stop).focus();
  }
}

function updateAiControls() {
  prepare.disabled = !firebaseConfigured || mode.value === 'cloud' || Boolean(preparation);
  const canRun = mode.value === 'local' ? readyMode === 'local' : true;
  explain.disabled = !firebaseConfigured || connection?.snapshot?.state !== 'ready' ||
    !routeAllowed(mode.value, consent.checked) || !canRun;
  // A temporarily busy button must retain keyboard focus for the result.
  explain.setAttribute('aria-disabled', String(explain.disabled || Boolean(pending)));
  explain.setAttribute('aria-busy', String(Boolean(pending)));
  muniExplain.disabled = !routeAllowed(mode.value, consent.checked);
  muniExplain.setAttribute('aria-busy', String(Boolean(preparation || pending)));
}

function setMuniFeedback(message = '') {
  muniFeedback.textContent = message;
  muniFeedback.hidden = !message;
  const check = document.activeElement;
  if (!message || check?.id !== 'muni-check' || !document.hasFocus()) return;

  // Keep the focused Check button and the beginning of its reply together at large print.
  const button = check.getBoundingClientRect();
  if (button.top < 0 || button.top >= innerHeight) return;
  const focusMargin = 6;
  const overflow = muniFeedback.getBoundingClientRect().bottom + focusMargin - innerHeight;
  const distance = Math.min(overflow, button.top - focusMargin);
  if (distance > 0) window.scrollBy({ top: distance, behavior: 'instant' });
}

function showMuniAiProgress(message = '') {
  muniAiProgress.textContent = message;
  muniAiProgress.hidden = !message;
}

function modelDownloadMessage(state) {
  if (state === 'downloadable') return 'On-device AI needs a download. You can use the guide now.';
  if (state === 'downloading') return 'On-device AI is downloading. You can use the guide now.';
}

function offerReturnToGuide(trigger, message, modelState) {
  const bounds = trigger.getBoundingClientRect();
  const keepInView = document.hasFocus() && document.activeElement === trigger &&
    bounds.bottom > 0 && bounds.top < innerHeight;
  showMuniAiProgress(message);
  const notice = trigger === explain ? aiStatus : muniAiProgress;
  notice.after(muniReturn);
  muniReturn.hidden = false;
  muniSetup.hidden = modelState !== 'downloadable';
  if (!muniSetup.hidden) muniReturn.after(muniSetup);
  if (keepInView) trigger.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function discardAi(clearHighlight = false) {
  explanationRevision++;
  preparation?.abort();
  preparation = undefined;
  clearTimeout(pending?.timer);
  pending?.controller.abort();
  pending = undefined;
  explanation.hidden = true;
  explanation.textContent = '';
  aiStatus.textContent = '';
  showMuniAiProgress();
  muniReturn.hidden = true;
  muniSetup.hidden = true;
  if (clearHighlight) connection?.port?.postMessage({ kind: 'clear' });
  updateAiControls();
}

function endHelp(message) {
  connectionVersion++;
  const previous = connection;
  connection = undefined;
  clearTimeout(previous?.connectTimer);
  previous?.port?.disconnect();
  discardAi();
  consent.checked = false;
  muniChoices.reset();
  refreshMuniChoices();
  status.textContent = message;
  showGuide();
  updateAiControls();
}

function render(snapshot) {
  const muniBranch = getMuniBranch(snapshot.branch);
  const messages = snapshot.task === 'muni' ? {
    choosing: 'Choose how you want to apply. This guide ends before entering any personal details.',
    ready: muniBranch?.instruction,
    done: 'Confirmed on the official page.',
    unavailable: 'The official instructions could not be confirmed. Try again when the page is ready.'
  } : snapshot.task === 'sfpl' ? {
    ready: 'Open Quick View for Main Library.',
    done: `Saturday hours for Main Library: ${snapshot.hours}`,
    unavailable: 'Main Library hours could not be confirmed. Close other dialogs and check the page.'
  } : {
    ready: 'Select “Show opening hours” on the practice page.',
    done: 'Done. The opening hours are visible on the practice page.',
    unavailable: 'The practice step is unavailable. Check the page or end help.'
  };
  status.textContent = messages[snapshot.state];
  showGuide(snapshot);
  updateAiControls();
}

function receive(session, message) {
  if (connection !== session || !Number.isSafeInteger(message.revision)) return;
  const muni = session.task === 'muni';
  if (message.kind === 'muni-check-result' && muni && session.snapshot?.state === 'ready' &&
      session.snapshot.revision === message.revision) {
    if (message.result === 'covered') {
      setMuniFeedback('Close the popup or scroll.');
    } else if (message.result === 'not-in-view') {
      setMuniFeedback('Select “Show me where”.');
    }
    return;
  }
  if (message.kind === 'snapshot' &&
      message.task === session.task &&
      (['ready', 'done', 'unavailable'].includes(message.state) || (muni && message.state === 'choosing')) &&
      message.revision > (session.lastRevision ?? 0)) {
    session.lastRevision = message.revision;
    if (muni && (message.choiceId !== session.muniChoice?.id || message.branch !== session.muniChoice?.branch ||
        (['ready', 'done'].includes(message.state) && !getMuniBranch(message.branch)))) return;
    const libraryResult = session.task === 'sfpl' && message.state === 'done';
    const state = libraryResult && !isDisplayedHours(message.hours) ? 'unavailable' : message.state;
    session.snapshot = {
      state,
      revision: message.revision,
      documentId: session.documentId,
      task: session.task,
      branch: muni ? message.branch : undefined,
      hours: libraryResult && state === 'done' ? message.hours : undefined
    };
    discardAi();
    render(session.snapshot);
    return;
  }
  if (message.kind === 'confirmed' && pending?.id === message.requestId &&
      pending.revision === message.revision && isCurrentRequest(session.snapshot, pending, consent.checked)) {
    if (pending.result) {
      const { source, text } = pending.result;
      const { trigger } = pending;
      const checked = parseExplanation(text, pending.task, pending.branch);
      discardAi();
      if (checked) {
        explanation.textContent = checked;
        explanation.hidden = false;
      }
      aiStatus.textContent = checked ? `Response source: ${source}.` :
        `Response source: ${source}. Using the reviewed guide.`;
      if (muni && !checked) offerReturnToGuide(trigger, 'Use the guide to see the official instructions.');
      return;
    }
    if (!pending.started) runExplanation(session, pending);
  }
}

async function startHelp() {
  endHelp('Checking the current page…');
  const version = connectionVersion;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (version !== connectionVersion) return;
  if (tab?.id === undefined) {
    endHelp('Open one of the supported websites below, then select Get help.');
    return;
  }

  const session = {
    tabId: tab.id,
    windowId: tab.windowId,
    token: crypto.randomUUID(),
    port: undefined,
    snapshot: undefined
  };
  connection = session;
  session.connectTimer = setTimeout(() => {
    if (connection === session && !session.port) endHelp('Open one of the supported websites below, then select Get help.');
  }, 1500);

  try {
    await chrome.tabs.sendMessage(tab.id, { kind: 'connect-guide', token: session.token }, { frameId: 0 });
  } catch {
    if (connection === session && !session.port) endHelp('Open one of the supported websites below, then select Get help.');
  }
}

chrome.runtime.onConnect.addListener(port => {
  const session = connection;
  const sender = port.sender;
  const task = taskForUrl(sender?.url);
  if (!session || session.port || port.name !== portName + ':' + session.token ||
      sender?.id !== chrome.runtime.id || sender.tab?.id !== session.tabId ||
      sender.tab.windowId !== session.windowId || sender.frameId !== 0 ||
      !task || sender.origin !== new URL(sender.url).origin ||
      !sender.documentId || sender.documentLifecycle !== 'active') return;

  clearTimeout(session.connectTimer);
  session.documentId = sender.documentId;
  session.task = task;
  session.port = port;
  port.onMessage.addListener(message => receive(session, message));
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    if (connection === session) endHelp('Guide disconnected. Open a supported page and select Get help.');
  });
});

async function modelPreparation(allowDownload) {
  const initiatingMode = mode.value;
  const operation = new AbortController();
  preparation = operation;
  readyMode = undefined;
  aiStatus.textContent = 'Checking on-device AI…';
  updateAiControls();
  try {
    const availability = await prepareModel(initiatingMode, fraction => {
      if (preparation === operation) {
        aiStatus.textContent = `Downloading on-device AI: ${Math.round(fraction * 100)}%.`;
      }
    }, connection?.snapshot?.branch, { allowDownload, signal: operation.signal });
    if (preparation !== operation) return;
    if (availability !== 'available') {
      aiStatus.textContent = modelDownloadMessage(availability);
      return availability;
    }
    readyMode = initiatingMode;
    aiStatus.textContent = 'On-device AI is ready.';
    return availability;
  } catch (error) {
    if (preparation === operation) aiStatus.textContent = `On-device AI is unavailable (${error.code || error.name}).`;
  } finally {
    if (preparation === operation) preparation = undefined;
    updateAiControls();
  }
}

function confirm(session, request) {
  session.port.postMessage({ kind: 'confirm', revision: request.revision, requestId: request.id });
}

function requestExplanation(trigger) {
  const session = connection;
  if (explain.disabled || pending || session?.snapshot?.state !== 'ready') return;
  discardAi();
  const request = {
    id: ++requestId,
    revision: session.snapshot.revision,
    documentId: session.documentId,
    task: session.task,
    branch: session.snapshot.branch,
    mode: mode.value,
    trigger,
    controller: new AbortController()
  };
  pending = request;
  request.timer = setTimeout(() => {
    if (pending !== request) return;
    discardAi();
    aiStatus.textContent = 'AI took too long. The reviewed guide is available.';
    if (request.task === 'muni') offerReturnToGuide(trigger, 'The explanation took too long. You can continue with the official instructions.');
  }, 30_000);
  aiStatus.textContent = 'Checking the current step…';
  if (session.task === 'muni') showMuniAiProgress('Preparing an explanation…');
  updateAiControls();
  confirm(session, request);
}

async function runExplanation(session, request) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, windowId: session.windowId });
    if (connection !== session || pending !== request || tab?.id !== session.tabId ||
        !isCurrentRequest(session.snapshot, request, consent.checked) || request.started) return;

    request.started = true;
    aiStatus.textContent = 'Waiting for an AI explanation…';
    const result = await explainWithFirebase(request.mode, createPrompt(session.snapshot), {
      signal: request.controller.signal,
      branch: request.branch
    });
    if (connection !== session || pending !== request) return;
    request.result = result;
    confirm(session, request);
  } catch (error) {
    if (connection !== session || pending !== request) return;
    discardAi();
    const guidance = request.mode === 'local' ? modelDownloadMessage(error.availability) : undefined;
    aiStatus.textContent = guidance || `AI is unavailable (${error.code || error.name}). The reviewed guide is available.`;
    if (request.task === 'muni') offerReturnToGuide(request.trigger,
      guidance || 'The explanation is unavailable. You can continue with the official instructions.', error.availability);
  }
}

function refreshMuniChoices() {
  const route = muniChoices.elements['apply-route'].value;
  const card = muniChoices.elements['card-status'].value;
  muniCard.hidden = route !== 'online';
  muniCardTip.hidden = muniCard.hidden || card !== 'unknown';
  const branch = route === 'paper' ? 'paper' : {
    registered: 'online-card', unregistered: 'online-no-card'
  }[card];
  const selected = route && getMuniBranch(branch) ? branch : undefined;
  muniContinue.disabled = !selected;
  return selected;
}

const muniSuggestions = new Map([
  ['online-card', { route: 'online', card: 'registered', label: 'Online with a registered Senior Clipper card' }],
  ['online-no-card', { route: 'online', card: 'unregistered', label: 'Online without a registered Senior Clipper card' }],
  ['paper', { route: 'paper', label: 'By mail or drop-off' }]
]);

const muniClarifications = new Map([
  ['clarify-card', 'Check whether you have a Senior Clipper card. Select “Review online card choices” for help with the registration question.'],
  ['clarify-route', 'Do you want to apply online or use a paper form?'],
  ['unsupported', 'This guide covers preparing for a new Free Muni application. Check the official page for other questions.']
]);

function showMuniQuestionStatus(message = '') {
  muniQuestionStatus.textContent = message;
  muniQuestionStatus.hidden = !message;
}

function clearMuniSuggestion() {
  questionRequest?.abort();
  questionRequest = undefined;
  suggestedChoice = undefined;
  muniSuggest.setAttribute('aria-busy', 'false');
  muniManualChoices.hidden = true;
  muniUseSuggestion.hidden = true;
  muniReviewCard.hidden = true;
  showMuniQuestionStatus();
}

function offerManualChoices(message) {
  const rect = muniSuggest.getBoundingClientRect();
  const keepInView = document.hasFocus() && document.activeElement === muniSuggest &&
    rect.bottom > 0 && rect.top < innerHeight;
  showMuniQuestionStatus(message);
  muniManualChoices.hidden = false;
  if (keepInView) muniSuggest.scrollIntoView({ block: 'nearest' });
}

function closeMuniQuestion() {
  clearMuniSuggestion();
  muniQuestionForm.reset();
  muniQuestionTools.open = false;
}

async function askMuniQuestion(event) {
  event.preventDefault();
  const session = connection;
  if (questionRequest || session?.task !== 'muni' || session.muniChoice || muniQuestionTools.hidden) return;
  const question = muniQuestion.value.trim();
  if (!question) return;
  clearMuniSuggestion();
  muniQuestion.value = '';
  const request = new AbortController();
  questionRequest = request;
  muniSuggest.setAttribute('aria-busy', 'true');
  showMuniQuestionStatus('Checking on this device. You can choose above while you wait.');
  try {
    const answer = await suggestMuniChoice(question, { signal: request.signal, infer: inferMuniQuestionOnDevice });
    if (questionRequest !== request || connection !== session || muniQuestionTools.hidden) return;
    suggestedChoice = muniSuggestions.get(answer);
    if (answer === 'clarify-route') offerManualChoices(muniClarifications.get(answer));
    else showMuniQuestionStatus(suggestedChoice ? `Suggested choice: ${suggestedChoice.label}. Check that it fits your situation.`
      : muniClarifications.get(answer));
    muniUseSuggestion.hidden = !suggestedChoice;
    muniReviewCard.hidden = answer !== 'clarify-card';
  } catch {
    if (questionRequest === request) offerManualChoices('No AI suggestion.');
  } finally {
    if (questionRequest === request) {
      questionRequest = undefined;
      muniSuggest.setAttribute('aria-busy', 'false');
    }
  }
}

function reviewMuniChoices(route, card = '') {
  muniChoices.elements['apply-route'].value = route;
  muniChoices.elements['card-status'].value = card;
  closeMuniQuestion();
  refreshMuniChoices();
}

function changeMuniChoices() {
  const session = connection;
  if (session?.task !== 'muni') return;
  session.muniChoice = undefined;
  session.snapshot = undefined;
  discardAi(true);
  refreshMuniChoices();
  render({ task: 'muni', state: 'choosing' });
}

async function explainMuniStep() {
  const snapshot = connection?.snapshot;
  if (muniExplain.disabled || preparation || pending || snapshot?.task !== 'muni' || snapshot.state !== 'ready') return;
  if (mode.value === 'local') {
    discardAi();
    const revision = explanationRevision;
    showMuniAiProgress('Checking on-device AI. You can use the guide now.');
    const availability = await modelPreparation(false);
    // Changing consent, mode or the guide ends this click, even if the
    // controls have returned to their old values by the time preparation ends.
    if (explanationRevision !== revision) return;
    const guidance = modelDownloadMessage(availability);
    if (guidance) {
      offerReturnToGuide(muniExplain, guidance, availability);
      return;
    }
  }
  if (connection?.snapshot !== snapshot) return;
  if (explain.disabled) offerReturnToGuide(muniExplain, 'The explanation is unavailable. You can continue with the official instructions.');
  else requestExplanation(muniExplain);
}

async function closePanel() {
  endHelp('Help ended.');
  const { id } = await chrome.windows.getCurrent();
  if (id !== undefined) await chrome.sidePanel.close({ windowId: id });
}

function requestClose() {
  closePanel().catch(() => {
    status.textContent = 'Help ended. Use Chrome’s side panel close button to close this panel.';
  });
}

close.addEventListener('click', requestClose);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && event.target !== mode && !event.defaultPrevented) requestClose();
});
help.addEventListener('click', () => {
  startHelp().catch(() => endHelp('The current page could not be reached.'));
});
stop.addEventListener('click', () => endHelp('Help ended. Select Get help to start again.'));
function highlightSnapshot(snapshot) {
  if (snapshot?.state === 'ready' && connection?.snapshot === snapshot) {
    if (snapshot.task === 'muni') setMuniFeedback();
    connection.port.postMessage({ kind: 'highlight', revision: snapshot.revision });
  }
}

function checkMuniSnapshot(snapshot) {
  if (snapshot?.task === 'muni' && snapshot.state === 'ready' && connection?.snapshot === snapshot) {
    connection.port.postMessage({ kind: 'muni-check', revision: snapshot.revision });
  }
}

muniChoices.addEventListener('change', event => {
  clearMuniSuggestion();
  const ready = refreshMuniChoices();
  const selectedRow = event.target.closest('label');
  if (!ready || !selectedRow) return;

  // Reveal the next action only when the selected answer can stay in view.
  // Keyboard focus remains on the radio so arrow-key navigation still works.
  const padding = 6;
  const distance = muniContinue.getBoundingClientRect().bottom + padding - innerHeight;
  if (distance > 0 && selectedRow.getBoundingClientRect().top - distance >= padding) {
    window.scrollBy({ top: distance, behavior: 'instant' });
  }
});
muniChoices.addEventListener('submit', event => {
  event.preventDefault();
  const session = connection;
  const branch = refreshMuniChoices();
  if (session?.task !== 'muni' || !session.port || session.muniChoice || !branch) return;
  const id = (session.choiceSequence ?? 0) + 1;
  session.choiceSequence = id;
  session.muniChoice = { id, branch };
  closeMuniQuestion();
  session.port.postMessage({ kind: 'muni-choice', branch, choiceId: id });
});
muniQuestion.addEventListener('input', clearMuniSuggestion);
muniQuestionTools.addEventListener('toggle', () => {
  if (!muniQuestionTools.open) closeMuniQuestion();
});
muniQuestionForm.addEventListener('submit', askMuniQuestion);
muniManualChoices.addEventListener('click', () => {
  if (muniManualChoices.hidden || !muniQuestionTools.open || connection?.task !== 'muni' || muniChoices.hidden) return;
  closeMuniQuestion();
  (muniChoices.querySelector('[name="apply-route"]:checked') ??
    muniChoices.querySelector('[name="apply-route"]')).focus();
});
muniUseSuggestion.addEventListener('click', () => {
  if (!suggestedChoice || connection?.task !== 'muni' || muniChoices.hidden) return;
  const { route, card } = suggestedChoice;
  reviewMuniChoices(route, card);
  muniContinue.focus();
});
muniReviewCard.addEventListener('click', () => {
  if (muniReviewCard.hidden || !muniQuestionTools.open || connection?.task !== 'muni' || muniChoices.hidden) return;
  reviewMuniChoices('online', 'unknown');
  muniChoices.querySelector('[name="card-status"]:checked').focus();
});
muniChange.addEventListener('click', changeMuniChoices);
muniExplain.addEventListener('click', explainMuniStep);
muniReturn.addEventListener('click', () => {
  if (connection?.snapshot?.task === 'muni' && connection.snapshot.state === 'ready') {
    guideSurface.querySelector('#muni-highlight')?.focus();
  }
});
muniSetup.addEventListener('click', () => {
  document.querySelector('#ai-tools').open = true;
  prepare.focus();
});
highlight.addEventListener('click', () => highlightSnapshot(connection?.snapshot));
consent.addEventListener('change', () => discardAi(!consent.checked));
mode.addEventListener('change', () => discardAi(true));
prepare.addEventListener('click', () => modelPreparation(true));
explain.addEventListener('click', () => requestExplanation(explain));
chrome.tabs.onActivated.addListener(({ windowId, tabId }) => {
  if (connection?.windowId === windowId && connection.tabId !== tabId) endHelp('Tab changed. Select Get help to start again.');
});
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (connection?.tabId === tabId && (change.url || change.status === 'loading')) {
    endHelp('Page changed. Select Get help to check the current page.');
  }
});
window.addEventListener('pagehide', () => endHelp('Help ended.'));
