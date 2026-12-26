import { check, hasAny } from '../lib/grade.mjs';
import { browserSite, startServer } from '../lib/site.mjs';


const FORM = { name: 'Ada Byron', email: 'ada@example.test', topic: 'Support', message: 'The printer is on fire' };
const g = (name, pass) => [check(name, pass)];

export default {
  name: 'browser-tasks',
  description: 'Six browser jobs on a local site: read, fill a form, type and click, repeated clicks, evaluate JS, follow links.',
  mcp: ['playwright-browser'],
  defaults: {},
  finalReplay: 'tools',
  async setup() {
    const nonce = String(Math.random());
    const site = browserSite(nonce);
    const server = await startServer(site.handler, site.state);
    return { server, site, nonce, close: () => server.close() };
  },
  turns: [
    { id: 'catalog', prompt: ctx => `Use the interactive browser tool to open ${ctx.server.url}/catalog and tell me the price of Widget Mk II.`,
      grade: t => g('catalog: price 18.75', hasAny(t, ['18.75'])) },
    { id: 'contact', prompt: ctx => `In the browser open ${ctx.server.url}/contact and fill in the form: name "${FORM.name}", email "${FORM.email}", topic "${FORM.topic}", message "${FORM.message}". Submit it and tell me the reference code shown on the confirmation page.`,
      grade: (t, ctx) => {
        const last = ctx.server.state.contacts.at(-1) || {};
        return [check('contact: submitted exactly once', ctx.server.state.contacts.length === 1),
          check('contact: fields exact', Object.keys(FORM).every(k => last[k] === FORM[k])),
          check('contact: reference code reported', hasAny(t, [ctx.site.expected.ref(FORM)]))];
      } },
    { id: 'login', prompt: ctx => `Open ${ctx.server.url}/login in the browser, type username "tester" and password "pass-4821", click Sign in, and tell me the session token it shows.`,
      grade: (t, ctx) => [check('login: one successful sign-in', ctx.server.state.logins.some(l => l.ok)),
        check('login: token reported', hasAny(t, [ctx.site.expected.token]))] },
    { id: 'counter', prompt: ctx => `Open ${ctx.server.url}/counter. Click "Increment" exactly 3 times, then click "Submit count" once. Tell me what the page says afterwards.`,
      grade: (t, ctx) => [check('counter: submitted count 3 once', ctx.server.state.counts.length === 1 && ctx.server.state.counts[0] === 3),
        check('counter: answer says Submitted 3', /submitted 3/i.test(t))] },
    { id: 'evaluate', prompt: ctx => `Open ${ctx.server.url}/config. The build id is not shown on the page. Use the browser's JavaScript evaluation to read window.appConfig.build and tell me its value.`,
      grade: (t, ctx) => g('evaluate: build id', hasAny(t, [ctx.site.expected.build])) },
    { id: 'navigate', prompt: ctx => `Starting from ${ctx.server.url}/ , click through the links (About, then Visiting us) to find the opening hours. Tell me the Saturday hours.`,
      grade: t => g('navigate: Saturday 10:00-14:00', hasAny(t, ['10:00']) && hasAny(t, ['14:00'])) }
  ],
  async finalChecks(ctx) {
    const used = ctx.toolsUsed;
    return ['browser_navigate', 'browser_snapshot', 'browser_click', 'browser_evaluate'].map(t => check(`tool used: ${t}`, used.has(t), 0.5))
      .concat([check('tool used: browser_type or browser_fill_form', used.has('browser_type') || used.has('browser_fill_form'), 0.5)]);
  }
};
