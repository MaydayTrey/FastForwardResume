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

async function fill() {
  const tab = await activeTab();
  await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['page.js'] });
  const frames = await inPage(tab.id, () => globalThis.__ffr.collect());
  const fields = frames.flatMap((f) => (f.result || []).map((field) => ({ ...field, id: `${f.frameId}_${field.id}` }))).slice(0, 300);
  if (fields.length === 0) throw new Error('No form fields were found on this page. If the form opens after a button such as “Apply”, press that first.');
  const plan = await call('/api/extension/fill', { url: tab.url || '', fields });

  const totals = { placed: 0, kept: 0, missed: 0 };
  for (const frame of frames) {
    const mine = (list) => list.filter((x) => x.id.startsWith(`${frame.frameId}_`)).map((x) => ({ ...x, id: x.id.slice(`${frame.frameId}_`.length) }));
    const fills = mine(plan.fills);
    const left = mine(plan.left).map((x) => x.id);
    if (fills.length === 0 && left.length === 0) continue;
    const [done] = await inPage(tab.id, (f, l) => globalThis.__ffr.apply(f, l), [fills, left], [frame.frameId]);
    for (const key of Object.keys(totals)) totals[key] += done && done.result ? done.result[key].length : 0;
  }

  const nodes = [el('p', `${totals.placed} field${totals.placed === 1 ? '' : 's'} filled, outlined in green.${totals.kept ? ` ${totals.kept} already had something in and were left alone.` : ''}${totals.missed ? ` ${totals.missed} could not be set.` : ''}`, 'ok')];
  nodes.push(el('p', plan.listing ? `Matched to your listing: ${plan.listing.title}, ${plan.listing.company}.` : 'This page was not matched to a listing you hold, so no drafted answers were used.', 'fine'));
  if (plan.left.length > 0) {
    nodes.push(el('h2', `Left to you (${plan.left.length}), outlined in amber`));
    const list = el('ul');
    for (const item of plan.left.slice(0, 40)) list.append(el('li', `${item.label}: ${item.why}`));
    nodes.push(list);
  }
  if (plan.resumeVersion) nodes.push(el('p', `Attach your resume yourself: the version chosen for this listing is “${plan.resumeVersion}”.`));
  nodes.push(el('p', 'Nothing was submitted. Read every field, correct what is wrong, then submit it yourself.', 'warn'));
  show(...nodes);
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
