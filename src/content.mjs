import { isDisplayedHours, portName, taskForUrl } from './guide.mjs';

const mainLibraryCard = '#taxonomy-term-31.location--teaser[about="/locations/main-library"]';
const mainLibraryTitle = 'h2.location__title a[href="/locations/main-library"]';
const mainLibraryQuickView = 'a.use-ajax[data-dialog-type="modal"][href="/quickview/location/31"]';
const muniBranches = new Map([
  ['online-card', "If you have a registered Senior Clipper card, enter your card's serial number during the application."],
  ['online-no-card', 'If you do not have a registered Senior Clipper card, upload a copy or photo of a proof of age document.'],
  ['paper', "If you're unable to complete the form online, you may print and submit a paper application instead."]
]);
const muniOnlineUrl = 'https://sfmta.tfaforms.net/94';
const muniPaperUrl = 'https://www.sfmta.com/media/41512/download?inline';

function visible(element) {
  return element?.isConnected && !element.closest('[inert], [aria-hidden="true"]') &&
    element.getClientRects().length > 0 &&
    element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
}

function inspectPractice() {
  const scopes = document.querySelectorAll('[data-guide-practice]');
  if (scopes.length !== 1) return { state: 'unavailable' };
  const scope = scopes[0];
  const results = scope.querySelectorAll('[data-guide-result]');
  if (results.length !== 1) return { state: 'unavailable' };
  const result = results[0];
  if (visible(result) && result.dataset.guideResult === 'shown' &&
      result.textContent.trim() === 'Opening hours: Monday to Friday, 9 am to 5 pm.') {
    return { state: 'done', node: result };
  }

  const targets = scope.querySelectorAll('[data-guide-target]');
  const target = targets[0];
  if (targets.length === 1 && target instanceof HTMLButtonElement && visible(target) &&
      target.textContent.trim() === 'Show opening hours' &&
      !target.matches(':disabled, [aria-disabled="true"]') &&
      !visible(result) && result.dataset.guideResult === 'pending') {
    return { state: 'ready', node: target };
  }
  return { state: 'unavailable' };
}

function visibleText(element) {
  return visible(element) ? element.innerText.trim().replace(/\s+/g, ' ') : '';
}

function inspectLibrary() {
  const modal = document.querySelectorAll('[role="dialog"] #drupal-modal');
  const openDialogs = [...modal].filter(visible);
  if (openDialogs.length > 0) {
    if (openDialogs.length !== 1) return { state: 'unavailable' };
    const dialog = openDialogs[0];
    const titles = [...dialog.querySelectorAll('h2 a[href="/locations/main-library"][rel="bookmark"]')].filter(visible);
    if (titles.length !== 1 || visibleText(titles[0]) !== 'Main Library') return { state: 'unavailable' };

    const saturdayRows = [...dialog.querySelectorAll('.office-hours__item')].filter(row =>
      visible(row) && visibleText(row.querySelector('.office-hours__item-label')) === 'Sat');
    if (saturdayRows.length !== 1) return { state: 'unavailable' };
    const slots = [...saturdayRows[0].querySelectorAll('.office-hours__item-slots')].filter(visible);
    if (slots.length !== 1) return { state: 'unavailable' };
    const hours = visibleText(slots[0]);
    return isDisplayedHours(hours)
      ? { state: 'done', node: slots[0], hours }
      : { state: 'unavailable' };
  }

  const cards = document.querySelectorAll(mainLibraryCard);
  if (cards.length !== 1) return { state: 'unavailable' };
  const title = cards[0].querySelectorAll(mainLibraryTitle);
  const targets = cards[0].querySelectorAll(mainLibraryQuickView);
  const target = targets[0];
  if (title.length === 1 && visibleText(title[0]) === 'Main' && targets.length === 1 &&
      visibleText(target) === 'Quick View' && !target.matches('[aria-disabled="true"]')) {
    return { state: 'ready', node: target };
  }
  return { state: 'unavailable' };
}

function unique(nodes, matches) {
  const candidates = [...nodes].filter(matches);
  if (candidates.length === 1) return candidates[0];
}

// innerText still includes an inline run at opacity zero. It cannot establish
// the official wording while a part of the sentence is visually absent.
function hasTransparentText(node) {
  return [...node.querySelectorAll('*')].some(part =>
    part.checkVisibility({ visibilityProperty: true }) &&
    !part.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    part.textContent.trim().length > 0);
}

function inspectMuni(branch) {
  const unavailable = { state: 'unavailable' };
  const main = unique(document.querySelectorAll('main#main'), visible);
  if (!main || !unique(main.querySelectorAll('h1.title'), title =>
    visibleText(title) === 'Free Muni for Seniors (ages 65+)')) return unavailable;

  const body = unique(main.querySelectorAll('.field--name-body .text_with_summary[lang="en"]'), visible);
  if (!body) return unavailable;
  const blocks = [...body.children];
  const application = unique(blocks, block => block.tagName === 'H2' &&
    visibleText(block) === 'Apply Online (Preferred) or by Mail/Drop-off');
  const online = unique(blocks, block => block.tagName === 'H3' &&
    visibleText(block) === 'Option 1: Apply Online (Recommended)');
  const paper = unique(blocks, block => block.tagName === 'H3' &&
    visibleText(block) === 'Option 2: Apply by Mail or Drop-off');
  if (!application || !online || !paper) return unavailable;
  const start = blocks.indexOf(application);
  const end = blocks.findIndex((block, index) => index > start && block.tagName === 'H2');
  const onlineIndex = blocks.indexOf(online);
  const paperIndex = blocks.indexOf(paper);
  if (end < 0 || !(start < onlineIndex && onlineIndex < paperIndex && paperIndex < end)) return unavailable;
  if (!branch) return { state: 'choosing' };

  const isPaper = branch === 'paper';
  const section = isPaper ? blocks.slice(paperIndex + 1, end) : blocks.slice(onlineIndex + 1, paperIndex);
  const evidence = isPaper ? section.filter(block => block.tagName === 'P')
    : section.filter(block => block.tagName === 'UL').flatMap(list => [...list.querySelectorAll(':scope > li')]);
  const node = unique(evidence, item => visibleText(item) === muniBranches.get(branch));
  const anchors = section.flatMap(block => [...block.querySelectorAll('a[href]')]);
  const destination = isPaper ? muniPaperUrl : muniOnlineUrl;
  const route = unique(anchors, link => visible(link) && link.href === destination);
  if (!node || hasTransparentText(node) || !route || !visibleText(route) ||
      route.closest('[aria-disabled="true"]')) return unavailable;
  const label = visibleText(route);
  if (isPaper ? !/^Free Muni for Seniors & People with Disabili(?:ties|lties) Application - English$/.test(label)
    : label !== 'Apply online now') return unavailable;
  return { state: 'ready', node, route };
}

function instructionVisibility(node) {
  const textNodes = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let hasWordInView = false;
  // Only the short, already matched official sentence is inspected. Its block
  // can extend well past the last word or wrap beyond a magnified viewport.
  for (let text = textNodes.nextNode(); text; text = textNodes.nextNode()) {
    const owner = text.parentElement;
    if (getComputedStyle(owner).visibility !== 'visible') continue;
    for (const word of text.data.matchAll(/\S+/gu)) {
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height || rect.top < 0 || rect.bottom > innerHeight ||
            rect.left < 0 || rect.right > innerWidth) continue;
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        // A display:contents wrapper paints its words without a box of its own.
        if (!hit?.contains(owner) || owner.closest('[inert], [aria-hidden="true"]')) return 'covered';
        hasWordInView = true;
      }
    }
  }
  return hasWordInView ? 'visible' : 'not-in-view';
}

const inspectors = new Map([
  ['practice', inspectPractice],
  ['sfpl', inspectLibrary],
  ['muni', inspectMuni]
]);

let active;
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const task = taskForUrl(location.href);
  const inspect = inspectors.get(task);
  if (message?.kind !== 'connect-guide' || typeof message.token !== 'string' ||
      sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('panel.html') ||
      !inspect) return;
  const port = chrome.runtime.connect({ name: portName + ':' + message.token });
  active?.();
  let current;
  let marked = [];
  let muniChoice;
  let muniChecked;
  let revision = 0;
  let scheduled;

  function clear() {
    for (const node of marked) node.removeAttribute('data-web-step-highlight');
    for (const copy of document.querySelectorAll('[data-web-step-highlight]')) {
      copy.removeAttribute('data-web-step-highlight');
    }
    marked = [];
  }

  function publish() {
    const next = taskForUrl(location.href) === task ? inspect(muniChoice?.branch) : { state: 'unavailable' };
    if (task === 'muni') {
      next.branch = muniChoice?.branch;
      next.choiceId = muniChoice?.choiceId;
      if (muniChecked) {
        if (next.state === 'ready' && next.node === muniChecked.node && next.route === muniChecked.route) {
          next.state = 'done';
        } else {
          muniChecked = undefined;
        }
      }
    }
    if (next.state === current?.state && next.node === current?.node && next.hours === current?.hours &&
        next.route === current?.route && next.choiceId === current?.choiceId) return;
    clear();
    current = next;
    const snapshot = { kind: 'snapshot', state: current.state, revision: ++revision, task };
    if (current.hours !== undefined) snapshot.hours = current.hours;
    if (current.branch) {
      snapshot.branch = current.branch;
      snapshot.choiceId = current.choiceId;
    }
    port.postMessage(snapshot);
  }

  // The locations listing re-renders asynchronously. Coalesce mutation bursts,
  // but inspect synchronously whenever the panel asks to act or confirm.
  function schedulePublish() {
    if (scheduled !== undefined) return;
    scheduled = setTimeout(() => {
      scheduled = undefined;
      publish();
    }, 0);
  }

  const observer = new MutationObserver(schedulePublish);
  function stop(disconnect = false) {
    observer.disconnect();
    clearTimeout(scheduled);
    clear();
    window.removeEventListener('pagehide', hide);
    window.removeEventListener('popstate', publish);
    window.removeEventListener('hashchange', publish);
    window.removeEventListener('resize', publish);
    document.removeEventListener('transitionend', schedulePublish);
    document.removeEventListener('animationend', schedulePublish);
    window.navigation?.removeEventListener('currententrychange', publish);
    if (active === replace) active = undefined;
    if (disconnect) port.disconnect();
  }

  const replace = () => stop(true);
  const hide = () => stop(true);
  active = replace;
  port.onDisconnect.addListener(() => stop());
  port.onMessage.addListener(message => {
    if (!message || typeof message !== 'object') return;
    if (task === 'muni' && message.kind === 'muni-choice' && muniBranches.has(message.branch) &&
        Number.isSafeInteger(message.choiceId) && message.choiceId > (muniChoice?.choiceId ?? 0)) {
      muniChoice = { branch: message.branch, choiceId: message.choiceId };
      muniChecked = undefined;
      publish();
      return;
    }
    publish();
    if (message.kind === 'clear') clear();
    if (current.state !== 'ready' || message.revision !== revision) return;
    if (message.kind === 'highlight') {
      marked = current.route ? [current.node, current.route] : [current.node];
      for (const node of marked) node.setAttribute('data-web-step-highlight', '');
      current.node.scrollIntoView({ block: task === 'muni' ? 'center' : 'nearest' });
    }
    if (task === 'muni' && message.kind === 'muni-check') {
      const result = instructionVisibility(current.node);
      if (result !== 'visible') {
        port.postMessage({ kind: 'muni-check-result', revision, result });
        return;
      }
      muniChecked = current;
      publish();
    }
    if (message.kind === 'confirm') {
      port.postMessage({ kind: 'confirmed', revision, requestId: message.requestId });
    }
  });
  observer.observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ['class', 'style', 'id', 'about', 'role', 'href', 'rel', 'lang', 'data-dialog-type',
      'disabled', 'hidden', 'inert', 'aria-disabled', 'aria-hidden',
      'data-guide-practice', 'data-guide-target', 'data-guide-result']
  });
  window.addEventListener('pagehide', hide);
  window.addEventListener('popstate', publish);
  window.addEventListener('hashchange', publish);
  window.addEventListener('resize', publish);
  document.addEventListener('transitionend', schedulePublish);
  document.addEventListener('animationend', schedulePublish);
  window.navigation?.addEventListener('currententrychange', publish);
  publish();
  reply(true);
});
