// Runs in the page only when the helper's button is pressed. It reads the
// form's fields (label, kind, choices), and later places values in them.
// It can put the resume file in a field that asks for it. It never presses a
// button on the page and never submits anything.
(() => {
  if (globalThis.__ffr) return;
  const clean = (s) => (s || '').replace(/\s+/g, ' ').replace(/\s*\*+\s*$/, '').trim();
  const textOf = (el) => clean(el ? el.innerText || el.textContent : '');
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  };
  const byIds = (ids) => clean((ids || '').split(/\s+/).map((id) => textOf(document.getElementById(id))).join(' '));

  function labelOf(el) {
    const direct = clean(el.getAttribute('aria-label')) || byIds(el.getAttribute('aria-labelledby'));
    if (direct) return direct;
    if (el.id) {
      const forIt = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (forIt && textOf(forIt)) return textOf(forIt);
    }
    const wrapping = el.closest('label');
    if (wrapping && textOf(wrapping)) return textOf(wrapping);
    // The nearest thing above the field that reads as its question.
    let node = el.parentElement;
    for (let up = 0; node && up < 4; up += 1, node = node.parentElement) {
      const found = node.querySelector('label, legend, [class*="label" i], [class*="question" i]');
      if (found && !found.contains(el) && textOf(found)) return textOf(found);
    }
    return clean(el.getAttribute('placeholder')) || clean(el.getAttribute('title'));
  }

  function groupLabel(el) {
    const group = el.closest('fieldset, [role="radiogroup"], [role="group"]');
    if (!group) return '';
    return clean(group.getAttribute('aria-label')) || byIds(group.getAttribute('aria-labelledby')) || textOf(group.querySelector('legend'));
  }

  const TYPES = new Set(['text', 'email', 'tel', 'url', 'number', 'search']);
  let next = 0;

  function collect() {
    const fields = [];
    const radios = new Map();
    for (const el of document.querySelectorAll('input, textarea, select')) {
      const kind = el.tagName === 'TEXTAREA' ? 'textarea' : el.tagName === 'SELECT' ? 'select' : (el.getAttribute('type') || 'text').toLowerCase();
      if (['hidden', 'submit', 'button', 'reset', 'image'].includes(kind) || el.disabled || el.readOnly) continue;
      // A file input is usually hidden behind a button, so it is listed whether or not it shows.
      if (kind !== 'file' && !shown(el)) continue;
      if (kind === 'radio') {
        const key = `${el.form ? [...document.forms].indexOf(el.form) : 'x'}|${el.name || groupLabel(el)}`;
        let field = radios.get(key);
        if (!field) {
          field = { id: `f${(next += 1)}`, label: groupLabel(el) || labelOf(el), name: el.name || '', type: 'radio', options: [], required: el.required };
          radios.set(key, field);
          fields.push(field);
        }
        const option = labelOf(el) || clean(el.value);
        el.dataset.ffrId = field.id;
        el.dataset.ffrOption = option;
        field.options.push(option.slice(0, 200));
        continue;
      }
      const id = el.dataset.ffrId || `f${(next += 1)}`;
      el.dataset.ffrId = id;
      const custom = el.getAttribute('role') === 'combobox' || el.hasAttribute('aria-autocomplete') || el.getAttribute('aria-haspopup') === 'listbox';
      const type = custom ? 'custom' : kind === 'select' ? 'select' : kind === 'textarea' ? 'textarea' : kind === 'checkbox' ? 'checkbox' : kind === 'file' ? 'file' : TYPES.has(kind) ? kind : 'other';
      const options = kind === 'select' ? [...el.options].filter((o) => o.value !== '').map((o) => clean(o.textContent).slice(0, 200)).slice(0, 80) : [];
      const label = kind === 'checkbox' ? clean(`${groupLabel(el)} ${labelOf(el)}`) : labelOf(el);
      fields.push({ id, label: label.slice(0, 400), name: (el.name || el.id || '').slice(0, 200), type, options, required: el.required || el.getAttribute('aria-required') === 'true' });
    }
    return fields.slice(0, 300).map((f) => ({ ...f, label: f.label.slice(0, 400), options: f.options.slice(0, 80) }));
  }

  // Frameworks that keep their own copy of a field's value only notice a change made through the element's own setter, followed by an input event.
  function setValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new InputEvent('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const mark = (el, colour) => {
    const target = el.type === 'radio' || el.type === 'checkbox' || el.type === 'file' ? el.closest('fieldset, label, div') || el : el;
    target.style.outline = `2px solid ${colour}`;
    target.style.outlineOffset = '2px';
  };

  /** Places the values. A field the person has already filled in is left as it is. */
  function apply(fills, left) {
    const result = { placed: [], kept: [], missed: [] };
    for (const { id, value } of fills) {
      const els = [...document.querySelectorAll(`[data-ffr-id="${id}"]`)];
      const el = els[0];
      if (!el) { result.missed.push(id); continue; }
      if (el.type === 'radio') {
        if (els.some((r) => r.checked)) { result.kept.push(id); continue; }
        const choice = els.find((r) => r.dataset.ffrOption === value);
        if (!choice) { result.missed.push(id); continue; }
        // Choosing a radio button is done by clicking it; this is the field itself, never a button of the form.
        choice.click();
        mark(choice, '#2e7d32');
        result.placed.push(id);
      } else if (el.tagName === 'SELECT') {
        if (el.value !== '' && el.selectedIndex > 0) { result.kept.push(id); continue; }
        const option = [...el.options].find((o) => clean(o.textContent) === value);
        if (!option) { result.missed.push(id); continue; }
        setValue(el, option.value);
        mark(el, '#2e7d32');
        result.placed.push(id);
      } else {
        if (el.value.trim() !== '') { result.kept.push(id); continue; }
        setValue(el, value);
        mark(el, '#2e7d32');
        result.placed.push(id);
      }
    }
    for (const id of left) {
      const el = document.querySelector(`[data-ffr-id="${id}"]`);
      if (el) mark(el, '#b26a00');
    }
    return result;
  }

  /** Puts the resume file in a file field that asks for it, as if the person had chosen it. A field that already has a file is left alone. */
  function attach(id, file) {
    const el = document.querySelector(`input[type="file"][data-ffr-id="${id}"]`);
    if (!el) return 'missed';
    if (el.files && el.files.length > 0) return 'kept';
    const extension = (/\.[a-z0-9]+$/i.exec(file.name) || [''])[0].toLowerCase();
    const accepts = (el.getAttribute('accept') || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
    if (accepts.length > 0 && !accepts.some((x) => x === extension || x === file.type || (x.endsWith('/*') && file.type.startsWith(x.slice(0, -1))))) return 'refused';
    const raw = atob(file.base64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], file.name, { type: file.type }));
    el.files = transfer.files;
    if (el.files.length !== 1) return 'missed';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    mark(el, '#2e7d32');
    return 'placed';
  }

  const page = () => ({ url: location.href, title: document.title, text: (document.body ? document.body.innerText : '').slice(0, 150000) });
  globalThis.__ffr = { collect, apply, attach, page };
})();
