import { A2uiLitElement, A2uiSurface } from '@a2ui/lit';
import { Catalog, CommonSchemas, MessageProcessor } from '@a2ui/web_core/v1_0';
import { registerUniversalElement } from '@a2ui/web_core/universal';
import { html, nothing } from 'lit';
import { z } from 'zod';

const version = '1.0';
const highlightAction = 'highlight-guide-target';
const checkAction = 'check-guide-evidence';
const stepApi = {
  name: 'GuideStep',
  schema: z.object({
    instruction: z.string().max(120),
    highlight: CommonSchemas.Action,
    check: CommonSchemas.Action.optional()
  }).strict()
};
const hoursApi = {
  name: 'LibraryHours',
  schema: z.object({ hours: z.string().max(40) }).strict()
};
const muniResultApi = {
  name: 'MuniPreparation',
  schema: z.object({
    preparation: z.string().max(140),
    route: z.string().max(140),
    icon: z.enum(['credit-card', 'file-text', 'printer'])
  }).strict()
};

function pictogramLabel(icon, label) {
  return html`<span class="pictogram-label">
    <svg class="pictogram" aria-hidden="true" focusable="false"><use href=${'guide-icons.svg#' + icon}></use></svg>
    <span>${label}</span>
  </span>`;
}

class GuideStep extends A2uiLitElement {
  api = stepApi;

  render() {
    const props = this.controller?.props;
    if (!props) return nothing;
    return html`
      <p class="surface-instruction" aria-hidden="true">${props.instruction}</p>
      <button id=${props.check ? 'muni-highlight' : 'library-highlight'} class="primary" type="button"
        aria-describedby="status"
        @click=${props.highlight}>${pictogramLabel('search', 'Show me where')}</button>
      ${props.check ? html`<button id="muni-check" type="button" aria-describedby="muni-feedback" @click=${props.check}>${pictogramLabel('list-checks', 'Check this step')}</button>` : nothing}
    `;
  }
}

class LibraryHours extends A2uiLitElement {
  api = hoursApi;

  render() {
    const props = this.controller?.props;
    if (!props) return nothing;
    return html`
      <div class="result" id="hours-result" aria-hidden="true">
        <span>${pictogramLabel('clock', 'Saturday')}</span>
        <strong id="hours">${props.hours}</strong>
        <span>Hours shown on the library website</span>
      </div>
    `;
  }
}

class MuniPreparation extends A2uiLitElement {
  api = muniResultApi;

  render() {
    const props = this.controller?.props;
    if (!props) return nothing;
    return html`
      <div class="result" id="muni-result">
        <h3 id="muni-result-title" tabindex="-1">${pictogramLabel(props.icon, 'What to prepare')}</h3>
        <strong id="muni-preparation">${props.preparation}</strong>
        <span id="muni-route">${props.route}</span>
      </div>
    `;
  }
}

const components = [
  { ...stepApi, tagName: 'guide-library-step', element: GuideStep },
  { ...hoursApi, tagName: 'guide-library-hours', element: LibraryHours },
  { ...muniResultApi, tagName: 'guide-muni-result', element: MuniPreparation }
];
components.forEach(registerUniversalElement);
const catalog = new Catalog('urn:web-step-guide:panel:v1', version, components);

export function createGuideSurface(element, { highlight, check }) {
  let active;
  let sequence = 0;
  const processor = new MessageProcessor([catalog], action => {
    if (action.surfaceId !== active?.id || action.sourceComponentId !== 'root') return;
    if (action.name === highlightAction) highlight(active.snapshot);
    if (action.name === checkAction) check(active.snapshot);
  });

  function clear() {
    if (!active) return;
    const { id } = active;
    active = undefined;
    element.surface = undefined;
    element.hidden = true;
    processor.processMessages([{ version, deleteSurface: { surfaceId: id } }]);
  }

  function render(snapshot, instruction, moveFocus, branch) {
    clear();
    const id = 'guide-' + ++sequence;
    let component;
    if (snapshot.state === 'ready') {
      component = { component: stepApi.name, instruction, highlight: { event: { name: highlightAction, context: {} } } };
      if (branch) component.check = { event: { name: checkAction, context: {} } };
    } else {
      const preparationIcons = { 'online-card': 'credit-card', 'online-no-card': 'file-text', paper: 'printer' };
      component = branch ? {
        component: muniResultApi.name, preparation: branch.preparation, route: branch.route,
        icon: preparationIcons[snapshot.branch]
      }
        : { component: hoursApi.name, hours: snapshot.hours };
    }
    processor.processMessages([
      { version, createSurface: { surfaceId: id, catalogId: catalog.id } },
      { version, updateComponents: { surfaceId: id, components: [{ id: 'root', ...component }] } }
    ]);
    active = { id, snapshot };
    element.surface = processor.getSurface(id);
    element.hidden = false;
    if (moveFocus) {
      element.updateComplete.then(async () => {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const isStep = snapshot.state === 'ready';
        const widget = element.querySelector(isStep ? 'guide-library-step' : 'guide-muni-result');
        await widget?.updateComplete;
        const focused = document.activeElement;
        if (active?.id === id && document.hasFocus() && (focused === document.body || focused?.closest('[hidden]'))) {
          const target = widget?.querySelector(isStep ? 'button' : '#muni-result-title');
          if (isStep) target?.focus();
          else if (target) {
            target.focus({ preventScroll: true });
            target.scrollIntoView({ block: 'start' });
          }
        }
      });
    }
  }

  if (!(element instanceof A2uiSurface)) throw new TypeError('Expected an A2UI surface');
  return { clear, render };
}
