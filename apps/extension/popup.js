// The helper's panel. Everything happens on the person's click, on the tab in
// front. Values come from the local app; nothing is sent anywhere else.
const $ = (id) => document.getElementById(id);
const out = $('out');
const el = (tag, text, cls) => { const node = document.createElement(tag); if (text) node.textContent = text; if (cls) node.className = cls; return node; };
const show = (...nodes) => out.replaceChildren(...nodes);
const fail = (text) => show(el('p', text, 'error'));

async function settings() {
  const held = await chrome.storage.local.get({ code: '', base: 'http://127.0.0.1:4310' });
  return { code: held.code, base: held.base.replace(/\/+$/, '') };
}

async function call(path, body) {
  const { code, base } = await settings();
  if (!code) throw new Error('Not paired yet. Open “Pairing” below and paste the code from the app’s Setup page.');
  // Only the local app is ever called.
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) throw new Error('The app’s address must be on this computer, such as http://127.0.0.1:4310.');
  let res;
  try {
    res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ffr-pairing': code }, body: JSON.stringify(body) });
  } catch {
    throw new Error('The app is not running. Start FastForwardResume, then try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error && data.error.message ? data.error.message : `The app answered ${res.status}.`);
  return data;
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) throw new Error('No page is in front.');
  return tab;
}

const inPage = (tabId, func, args, frameIds) =>
  chrome.scripting.executeScript({ target: frameIds ? { tabId, frameIds } : { tabId, allFrames: true }, func, args: args || [] });

// What the last "Fill this form" found, kept while the panel is open so answers typed here can be placed.
let last = null;

const ofFrame = (frameId, list) => list.filter((x) => x.id.startsWith(`${frameId}_`)).map((x) => ({ ...x, id: x.id.slice(`${frameId}_`.length) }));

async function place(tabId, frames, fills, left) {
  const totals = { placed: 0, kept: 0, missed: 0 };
  for (const frame of frames) {
    const mine = ofFrame(frame.frameId, fills);
    const theirs = ofFrame(frame.frameId, left).map((x) => x.id);
    if (mine.length === 0 && theirs.length === 0) continue;
    const [done] = await inPage(tabId, (f, l) => globalThis.__ffr.apply(f, l), [mine, theirs], [frame.frameId]);
    for (const key of Object.keys(totals)) totals[key] += done && done.result ? done.result[key].length : 0;
  }
  return totals;
}

/** Attaches the resume chosen for this listing to the fields that ask for one. Returns a sentence for the person. */
async function attachResume(tab, frames, ids) {
  if (ids.length === 0) return '';
  const resume = await call('/api/extension/resume', { url: tab.url || '' });
  if (!resume.base64) return `Resume not attached: ${resume.why}`;
  const file = { name: resume.fileName, type: resume.mime, base64: resume.base64 };
  const results = [];
  for (const id of ids) {
    const frameId = Number(id.split('_')[0]);
    const [done] = await inPage(tab.id, (fieldId, f) => globalThis.__ffr.attach(fieldId, f), [id.slice(id.indexOf('_') + 1), file], [frameId]);
    results.push(done ? done.result : 'missed');
  }
  if (results.includes('placed')) return `Attached ${resume.what} (${resume.fileName}). Check it is the right file.`;
  if (results.includes('kept')) return 'A resume file was already attached, so it was left alone.';
  if (results.includes('refused')) return `Resume not attached: this form does not take that kind of file (${resume.fileName}). Attach one yourself.`;
  return 'The resume could not be attached here. Attach it yourself.';
}

function render(summary) {
  const { plan, fields } = last;
  const nodes = [el('p', summary, 'ok')];
  nodes.push(el('p', plan.listing ? `Matched to your listing: ${plan.listing.title}, ${plan.listing.company}.` : 'This page was not matched to a listing you hold, so no drafted answers were used.', 'fine'));
  if (last.resumeNote) nodes.push(el('p', last.resumeNote));
  const ask = plan.left.filter((x) => x.ask);
  const yours = plan.left.filter((x) => !x.ask);
  if (ask.length > 0) {
    nodes.push(el('h2', `Answer once, and it is remembered (${ask.length})`));
    nodes.push(el('p', 'Fill in any of these and they are placed in the form and kept in the app for this person, for the next form that asks the same question. Leave blank what you would rather not answer.', 'fine'));
    const form = el('form');
    for (const item of ask.slice(0, 40)) {
      const field = fields.find((f) => f.id === item.id);
      const label = el('label', item.label);
      label.append(el('span', ` ${item.why}`, 'fine'));
      let input;
      if (field && field.options.length > 0) {
        input = el('select');
        input.append(new Option('', ''));
        for (const option of field.options) input.append(new Option(option, option));
      } else {
        input = el('input');
        input.type = 'text';
      }
      input.dataset.id = item.id;
      input.dataset.label = field ? field.label : item.label;
      label.append(input);
      form.append(label);
    }
    const button = el('button', 'Save and fill these in');
    button.type = 'submit';
    form.append(button);
    form.addEventListener('submit', (event) => { event.preventDefault(); void run(button, () => saveAnswers(form))(); });
    nodes.push(form);
  }
  if (yours.length > 0) {
    nodes.push(el('h2', `Left to you (${yours.length}), outlined in amber`));
    const list = el('ul');
    for (const item of yours.slice(0, 40)) list.append(el('li', `${item.label}: ${item.why}`));
    nodes.push(list);
  }
  nodes.push(el('p', 'Nothing was submitted. Read every field, correct what is wrong, then submit it yourself.', 'warn'));
  show(...nodes);
}

async function saveAnswers(form) {
  const given = [...form.querySelectorAll('[data-id]')].filter((i) => i.value.trim() !== '').map((i) => ({ id: i.dataset.id, label: i.dataset.label, value: i.value.trim() }));
  if (given.length === 0) throw new Error('Nothing was typed in.');
  await call('/api/extension/answers', { answers: given.map((g) => ({ label: g.label, answer: g.value })) });
  const totals = await place(last.tabId, last.frames, given.map((g) => ({ id: g.id, value: g.value })), []);
  const done = new Set(given.map((g) => g.id));
  last.plan.left = last.plan.left.filter((x) => !done.has(x.id));
  render(`${given.length} answer${given.length === 1 ? '' : 's'} saved for next time; ${totals.placed} placed in the form${totals.missed ? `, ${totals.missed} could not be set` : ''}.`);
}

async function fill() {
  const tab = await activeTab();
  await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['page.js'] });
  const frames = await inPage(tab.id, () => globalThis.__ffr.collect());
  const fields = frames.flatMap((f) => (f.result || []).map((field) => ({ ...field, id: `${f.frameId}_${field.id}` }))).slice(0, 300);
  if (fields.length === 0) throw new Error('No form fields were found on this page. If the form opens after a button such as “Apply”, press that first.');
  const plan = await call('/api/extension/fill', { url: tab.url || '', fields });
  const totals = await place(tab.id, frames, plan.fills, plan.left);
  let resumeNote = '';
  try {
    resumeNote = await attachResume(tab, frames, plan.attach || []);
  } catch (err) {
    resumeNote = `Resume not attached: ${err && err.message ? err.message : 'something went wrong'}`;
  }
  last = { tabId: tab.id, frames, fields, plan, resumeNote };
  render(`${totals.placed} field${totals.placed === 1 ? '' : 's'} filled, outlined in green.${totals.kept ? ` ${totals.kept} already had something in and were left alone.` : ''}${totals.missed ? ` ${totals.missed} could not be set.` : ''}`);
}

async function save() {
  const tab = await activeTab();
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['page.js'] });
  const [top] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => globalThis.__ffr.page() });
  const saved = await call('/api/extension/listing', top.result);
  show(el('p', saved.duplicate ? 'You already hold this listing.' : `Saved: ${saved.title}, ${saved.company}. Check its details on the Listings page.`, 'ok'));
}

const run = (button, work) => async () => {
  button.disabled = true;
  show(el('p', 'Working…', 'fine'));
  try {
    await work();
  } catch (err) {
    fail(err && err.message ? err.message : 'Something went wrong.');
  } finally {
    button.disabled = false;
  }
};

$('fill').addEventListener('click', run($('fill'), fill));
$('save').addEventListener('click', run($('save'), save));
$('pair').addEventListener('click', async () => {
  const code = $('code').value.trim();
  const base = $('base').value.trim();
  await chrome.storage.local.set(code ? { code, base } : { base });
  $('code').value = '';
  show(el('p', code ? 'Paired. The code is kept in this browser only.' : 'Address saved.', 'ok'));
});
settings().then(({ code, base }) => { $('base').value = base; if (!code) $('setup').open = true; });
