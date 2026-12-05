import path from 'node:path';
import { cdpPort, inspectPort, sleep } from './config.mjs';
import { connect, evalInExtHostDetailed, listTargets } from './cdp.mjs';
import { runExtensionOperation, withExtensionApi } from './extension-host.mjs';
import { evaluateInPanel, findPanelTargets, withPanel } from './webview-panel.mjs';

export class UsageError extends Error {}

function parse(args, spec) {
  const values = Object.create(null);
  const positional = [];

  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }

    const key = arg.slice(2);
    if (!(key in spec)) throw new UsageError(`unknown option --${key}`);
    if (key !== 'check' && Object.hasOwn(values, key)) {
      throw new UsageError(`duplicate option --${key}`);
    }
    if (spec[key] === 'flag') {
      values[key] = true;
      continue;
    }

    const value = args[++index];
    if (value === undefined || value.startsWith('--')) {
      throw new UsageError(`--${key} requires a value`);
    }
    if (key === 'check') (values.check ??= []).push(value);
    else values[key] = value;
  }
  return { values, positional };
}

function timeoutValue(value) {
  const seconds = value === undefined ? 20 : Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new UsageError('--timeout must be a positive finite number of seconds');
  }
  return seconds * 1000;
}

function timeoutFrom(values) {
  return timeoutValue(values.timeout);
}

function ensureNoPositionals(positional) {
  if (positional.length) throw new UsageError(`unexpected argument: ${positional[0]}`);
}

function oneFile(positional) {
  if (positional.length !== 1 || !positional[0]) {
    throw new UsageError('expected exactly one file path');
  }
  return path.resolve(process.cwd(), positional[0]);
}

function serializeCall(pageFunction, args) {
  return `(${pageFunction.toString()})(${JSON.stringify(args)})`;
}

async function evaluateWorkbench(pageFunction, args, timeoutMs) {
  const targets = await listTargets(cdpPort, timeoutMs);
  const workbenches = targets.filter(target =>
    target.type === 'page' &&
    target.url.includes('workbench.html') &&
    target.webSocketDebuggerUrl
  );
  if (workbenches.length !== 1) {
    throw new Error(workbenches.length ? 'ambiguous workbench targets' : 'workbench target is unavailable');
  }

  const client = await connect(workbenches[0].webSocketDebuggerUrl, timeoutMs);
  try {
    const result = await client.send('Runtime.evaluate', {
      expression: serializeCall(pageFunction, args),
      awaitPromise: true,
      returnByValue: true,
      includeCommandLineAPI: true,
    }, timeoutMs);
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    }
    return result.result.value;
  } finally {
    client.close();
  }
}

async function waitForWorkbenchCondition(pageFunction, args, timeoutMs, message) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await evaluateWorkbench(pageFunction, args, Math.max(1, deadline - Date.now()))) return;
    await sleep(Math.min(120, Math.max(1, deadline - Date.now())));
  }
  throw new Error(message);
}

function readVisibleRows() {
  const rows = [...document.querySelectorAll('[data-output-entry]')];
  return {
    count: rows.length,
    last: rows.at(-1)?.innerText ?? '',
  };
}

function hasNewOutput(baseline) {
  const rows = [...document.querySelectorAll('[data-output-entry]')];
  const lastText = rows.at(-1)?.innerText ?? '';
  return rows.length > baseline.count && lastText !== baseline.last;
}

async function panelSnapshot(tailCount) {
  const scrollContainer = document.querySelector('[data-output-list]');
  if (!scrollContainer) throw new Error('Script UI scroll container [data-output-list] is missing');

  const originalScrollTop = scrollContainer.scrollTop;
  const rowsByTop = new Map();
  const collectRenderedRows = () => {
    for (const row of document.querySelectorAll('[data-output-entry]')) {
      const cell = row.parentElement?.parentElement;
      const top = Number.parseFloat(cell?.style.top ?? '');
      if (!Number.isFinite(top)) throw new Error('output row geometry is unavailable');
      rowsByTop.set(top, (row.innerText ?? '').trimEnd());
    }
  };

  try {
    if (tailCount > 0) {
      scrollContainer.scrollTop = scrollContainer.scrollHeight;
      await new Promise(resolve => setTimeout(resolve, 40));
      collectRenderedRows();
      while (rowsByTop.size < tailCount && scrollContainer.scrollTop > 0) {
        scrollContainer.scrollTop = Math.max(
          0,
          scrollContainer.scrollTop - scrollContainer.clientHeight * 0.75,
        );
        await new Promise(resolve => setTimeout(resolve, 40));
        collectRenderedRows();
      }
    } else {
      scrollContainer.scrollTop = 0;
      await new Promise(resolve => setTimeout(resolve, 40));
      collectRenderedRows();
      let previousScrollTop = -1;
      while (
        scrollContainer.scrollTop < scrollContainer.scrollHeight - scrollContainer.clientHeight &&
        scrollContainer.scrollTop !== previousScrollTop
      ) {
        previousScrollTop = scrollContainer.scrollTop;
        scrollContainer.scrollTop = Math.min(
          scrollContainer.scrollHeight,
          scrollContainer.scrollTop + scrollContainer.clientHeight * 0.75,
        );
        await new Promise(resolve => setTimeout(resolve, 40));
        collectRenderedRows();
      }
    }

    const orderedRows = [...rowsByTop]
      .sort(([leftTop], [rightTop]) => leftTop - rightTop)
      .map(([, text]) => text);
    return tailCount > 0 ? orderedRows.slice(-tailCount) : orderedRows;
  } finally {
    scrollContainer.scrollTop = originalScrollTop;
  }
}

async function prepareDialog(config) {
  const candidates = [...document.querySelectorAll('[data-output-entry] [data-entry-state="open"], [data-output-entry][data-entry-state="open"]')];
  const activeDialog = candidates.at(-1)?.closest('[data-output-entry]');
  if (!activeDialog) throw new Error('no current unanswered dialog');

  const visibleText = element => (element.innerText || element.textContent || '').trim();
  const findUniqueLabel = (elements, label, kind) => {
    const matches = elements.filter(element => visibleText(element) === label);
    if (matches.length !== 1) {
      throw new Error(`${kind} label ${matches.length ? 'is ambiguous' : 'was not found'}`);
    }
    return matches[0];
  };

  if (config.text !== undefined) {
    const field = activeDialog.querySelector('[data-input-role="text"], [data-input-role="browse"]');
    if (!field) throw new Error('text input dialog not found');
    field.focus();
    window.__interactiveScriptAnswerTarget = { id: activeDialog.dataset.commandId, entry: activeDialog };
    return { needsText: true };
  }

  if (config.date !== undefined) {
    const field = activeDialog.querySelector('[data-input-role="date"]');
    if (!field || field.disabled) throw new Error('date input dialog not found');
    field.value = config.date;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
    if (field.value !== config.date) throw new Error('date input value did not match');
  }

  if (config.select !== undefined) {
    // inline.select: type the option's label into the combo (it filters the list), take the first match with
    // ArrowDown + Enter, and check that the field shows that label.
    const field = activeDialog.querySelector('[data-input-role="select"]');
    if (!field || field.disabled) throw new Error('select input not found');
    field.focus();
    field.value = config.select;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 60));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 60));
    // Off focus the combo shows the selected option's label, not the typed text: blur before checking.
    field.blur();
    await new Promise(resolve => setTimeout(resolve, 60));
    if (field.value !== config.select) throw new Error(`select option was not chosen: ${config.select}`);
  }

  for (const [label, wanted] of config.checks) {
    let checkbox = findUniqueLabel(
      [...activeDialog.querySelectorAll('[data-input-role="checkbox"]')].map(input => input.closest('label')),
      label,
      'checkbox',
    );
    const input = checkbox?.querySelector('input[data-input-role="checkbox"]');
    if (!input) throw new Error('checkbox input is unavailable');
    const checked = input.checked;
    if (checked !== wanted) {
      checkbox.click();
      await new Promise(resolve => setTimeout(resolve, 30));
      checkbox = findUniqueLabel(
      [...activeDialog.querySelectorAll('[data-input-role="checkbox"]')].map(input => input.closest('label')),
        label,
        'checkbox',
      );
    }
    if (checkbox?.querySelector('input[data-input-role="checkbox"]')?.checked !== wanted) {
      throw new Error(`checkbox state did not update: ${label}`);
    }
  }

  if (config.radio !== undefined) {
    const radio = findUniqueLabel(
      [...activeDialog.querySelectorAll('[data-input-role="radio"]')].map(input => input.closest('label')),
      config.radio,
      'radio',
    );
    radio.click();
    await new Promise(resolve => setTimeout(resolve, 30));
    const updatedRadio = findUniqueLabel(
      [...activeDialog.querySelectorAll('[data-input-role="radio"]')].map(input => input.closest('label')),
      config.radio,
      'radio',
    );
    if (!updatedRadio.querySelector('input[data-input-role="radio"]')?.checked) {
      throw new Error('radio selection could not be verified');
    }
  }

  if (config.record !== undefined) await selectRecord(activeDialog, config.record);

  const submitButton = findUniqueLabel(
    [...activeDialog.querySelectorAll('[data-entry-buttons] button:enabled')],
    config.button,
    'button',
  );
  window.__interactiveScriptAnswerTarget = { id: activeDialog.dataset.commandId, entry: activeDialog };
  submitButton.click();
  return { submitted: true };

  async function selectRecord(item, recordText) {
    const grid = item.querySelector('[data-entry-grid][data-grid-kind="select-record"]');
    const scrollContainer = grid?.querySelector('[data-grid-scroll]');
    if (!grid || !scrollContainer) throw new Error('select-record grid is unavailable');

    const originalScrollTop = scrollContainer.scrollTop;
    const matches = new Map();
    try {
      let previousTop = -1;
      while (scrollContainer.scrollTop !== previousTop) {
        previousTop = scrollContainer.scrollTop;
        for (const cell of grid.querySelectorAll('[data-type="data-cell"][data-script-row-key]')) {
          if ((cell.innerText || '').trim() !== recordText) continue;
          const rowKey = cell.dataset.scriptRowKey;
          // Position inside the scrolled content, so it stays valid while the search scrolls on past the match.
          const contentTop = cell.getBoundingClientRect().top - scrollContainer.getBoundingClientRect().top + scrollContainer.scrollTop;
          if (rowKey) matches.set(`${rowKey}:${cell.dataset.columnKey}`, { rowKey, contentTop });
        }
        if (matches.size > 1 || scrollContainer.scrollTop >= scrollContainer.scrollHeight - scrollContainer.clientHeight) break;
        scrollContainer.scrollTop = Math.min(
          scrollContainer.scrollHeight,
          scrollContainer.scrollTop + scrollContainer.clientHeight * 0.8,
        );
        await new Promise(resolve => setTimeout(resolve, 35));
      }

      if (matches.size !== 1) {
        throw new Error(`record cell ${matches.size ? 'is ambiguous' : 'was not found'}`);
      }
      const target = [...matches.values()][0];
      scrollContainer.scrollTop = Math.max(0, target.contentTop - scrollContainer.clientHeight * 0.4);
      await new Promise(resolve => setTimeout(resolve, 45));
      const cell = [...grid.querySelectorAll('[data-type="data-cell"][data-script-row-key]')]
        .find(candidate => candidate.dataset.scriptRowKey === target.rowKey && (candidate.innerText || '').trim() === recordText);
      if (!cell) throw new Error('record row could not be brought into view');
      const multiple = grid.dataset.gridMultiple === 'true';
      const selectCell = multiple && grid.querySelector(`[data-script-select-key="${CSS.escape(target.rowKey)}"]`);
      if (multiple && !selectCell) throw new Error('record selection checkbox is unavailable');
      const isSelected = multiple
        ? Boolean(selectCell.querySelector('.avg-select-box.avg-checked'))
        : Boolean(cell.closest('.avg-row-selected'));
      if (!isSelected) (multiple ? selectCell : cell).click();
      await new Promise(resolve => setTimeout(resolve, 50));
      const selectedNow = multiple
        ? Boolean(grid.querySelector(`[data-script-select-key="${CSS.escape(target.rowKey)}"] .avg-select-box.avg-checked`))
        : Boolean([...grid.querySelectorAll('[data-type="data-cell"][data-script-row-key]')]
          .find(candidate => candidate.dataset.scriptRowKey === target.rowKey)?.closest('.avg-row-selected'));
      if (!selectedNow) throw new Error('record selection did not update');
    } finally {
      scrollContainer.scrollTop = originalScrollTop;
    }
  }
}

function finishTextInput({ text, button }) {
  const target = window.__interactiveScriptAnswerTarget;
  const item = target?.entry;
  const field = item?.querySelector('[data-input-role="text"], [data-input-role="browse"]');
  const value = field?.isContentEditable ? field.innerText : field?.value;
  if (value !== text) throw new Error('text input value did not match');

  const buttons = [...item.querySelectorAll('[data-entry-buttons] button:enabled')]
    .filter(candidate => (candidate.innerText || '').trim() === button);
  if (buttons.length !== 1) throw new Error('button label is missing or ambiguous');
  buttons[0].click();
  return true;
}

function dialogSettled() {
  const target = window.__interactiveScriptAnswerTarget;
  const current = target && [...document.querySelectorAll('[data-output-entry]')]
    .find(entry => entry.dataset.commandId === target.id);
  const state = entry => entry?.dataset.entryState ?? entry?.querySelector('[data-entry-state]')?.dataset.entryState;
  // The list follows new output, so an answered entry can be virtualized away before this check: once the clicked
  // entry is no longer rendered at all, the click was taken.
  const settled = !target || state(current) === 'answered' || state(target.entry) === 'answered' ||
    (!current && !target.entry.isConnected);
  if (settled) delete window.__interactiveScriptAnswerTarget;
  return settled;
}

function separateControlState() {
  const button = document.querySelector('[data-output-action="run-stop"]');
  if (!button || !button.getClientRects().length) return null;
  return {
    stop: button.dataset.running === 'true',
    run: button.dataset.running === 'false',
  };
}

function clickSeparateStop() {
  const button = document.querySelector('[data-output-action="run-stop"]');
  if (!button || !button.getClientRects().length) {
    throw new Error('separate output Stop button is missing or hidden');
  }
  button.click();
  return true;
}

function visibleWorkbenchActionCount(actionLabel) {
  return [...document.querySelectorAll('a.action-label')].filter(element => {
    const label = element.getAttribute('aria-label') || element.title;
    return label === actionLabel && element.getClientRects().length > 0;
  }).length;
}

// True once the bottom panel shows Run Script and no Stop Script. The toolbar is rebuilt when the
// `interactiveScript.scriptRunning` context key changes, so "no Stop visible" alone can be a transient state.
function bottomPanelIdle() {
  const visibleCount = actionLabel => [...document.querySelectorAll('a.action-label')].filter(element => {
    const label = element.getAttribute('aria-label') || element.title;
    return label === actionLabel && element.getClientRects().length > 0;
  }).length;
  return visibleCount('Run Script') > 0 && visibleCount('Stop Script') === 0;
}

export async function openFile(args) {
  const { values, positional } = parse(args, { timeout: 'value' });
  const file = oneFile(positional);
  await runExtensionOperation('open', file, false, timeoutFrom(values));
  console.log(`Opened ${file}`);
}

export async function runFile(args) {
  const { values, positional } = parse(args, { separate: 'flag', timeout: 'value' });
  const file = oneFile(positional);
  const timeoutMs = timeoutFrom(values);
  const deadline = Date.now() + timeoutMs;
  const remaining = () => Math.max(1, deadline - Date.now());
  await runExtensionOperation('open', file, false, remaining());

  if (values.separate) {
    const previousPanels = await findPanelTargets({ file, separate: true }, remaining());
    if (previousPanels.length) {
      throw new Error('a separate panel for this file is already open; close it before running again');
    }
  } else {
    await runExtensionOperation('focus', file, false, remaining());
  }

  const actionBaseline = await evaluateWorkbench(visibleWorkbenchActionCount, 'Stop Script', remaining());
  if (!values.separate && actionBaseline > 0) {
    throw new Error('a bottom-panel script is already running; cannot establish a new run baseline');
  }
  const rowBaseline = values.separate
    ? { count: 0, last: '' }
    : await withPanel({ separate: false }, async (panel, _info, deadline) =>
      evaluateInPanel(panel, readVisibleRows, {}, Math.max(1, deadline - Date.now())), remaining());

  await runExtensionOperation('run', file, Boolean(values.separate), remaining());
  if (values.separate) {
    await waitForSeparatePanel(file, remaining());
  } else {
    await waitForWorkbenchRun(rowBaseline, remaining());
  }
  console.log(`Started ${file}${values.separate ? ' in separate output' : ''}`);
}

async function waitForSeparatePanel(file, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const matches = await findPanelTargets({ file, separate: true }, Math.max(1, deadline - Date.now()));
    if (matches.length > 1) throw new Error('multiple separate output panels match this file');
    if (matches.length === 1 && matches[0].info.hasStopControl) return;
    await sleep(Math.min(120, Math.max(1, deadline - Date.now())));
  }
  throw new Error('new separate output panel with a Stop control did not appear before timeout');
}

async function waitForWorkbenchRun(rowBaseline, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const stopCount = await evaluateWorkbench(
      visibleWorkbenchActionCount,
      'Stop Script',
      Math.max(1, deadline - Date.now()),
    );
    if (stopCount > 0) return;
    const hasNewRows = await withPanel({ separate: false }, (panel, _info, panelDeadline) =>
      evaluateInPanel(
        panel,
        hasNewOutput,
        rowBaseline,
        Math.max(1, panelDeadline - Date.now()),
      ), Math.max(1, deadline - Date.now()));
    if (hasNewRows) return;
    await sleep(100);
  }
  throw new Error('script start was not observable in the bottom panel');
}

export async function readPanel(args) {
  const { values, positional } = parse(args, {
    separate: 'value', tail: 'value', json: 'flag', timeout: 'value',
  });
  ensureNoPositionals(positional);
  if (values.separate === true) throw new UsageError('--separate requires a file path');

  const tailCount = values.tail === undefined ? 0 : Number(values.tail);
  if (values.tail !== undefined && (!Number.isInteger(tailCount) || tailCount <= 0)) {
    throw new UsageError('--tail must be a positive integer');
  }
  const timeoutMs = timeoutFrom(values);
  const selector = values.separate
    ? { separate: true, file: path.resolve(process.cwd(), values.separate) }
    : { separate: false };

  await withPanel(selector, async (panel, _info, deadline) => {
    const rows = await evaluateInPanel(
      panel,
      panelSnapshot,
      tailCount,
      Math.max(1, deadline - Date.now()),
    );
    const result = {
      rows,
      target: selector.separate
        ? { type: 'separate', file: selector.file }
        : { type: 'bottom' },
    };
    if (values.json) console.log(JSON.stringify(result));
    else result.rows.forEach(row => console.log(row));
  }, timeoutMs);
}

export async function evaluateHost(args) {
  const { values, positional } = parse(args, { json: 'flag', timeout: 'value' });
  if (positional.length !== 1) {
    throw new UsageError('expected exactly one extension-host JavaScript expression');
  }
  const result = await evalInExtHostDetailed(inspectPort, withExtensionApi(positional[0]), timeoutFrom(values));
  if (values.json) {
    console.log(JSON.stringify(result.value === undefined ? { type: 'undefined' } : result.value));
  } else if (result.value === undefined) {
    console.log('undefined');
  } else {
    console.log(typeof result.value === 'string'
      ? result.value
      : JSON.stringify(result.value, null, 2));
  }
}

export async function answerDialog(args) {
  const { values, positional } = parse(args, {
    button: 'value', text: 'value', check: 'value', radio: 'value',
    record: 'value', date: 'value', select: 'value', separate: 'value', timeout: 'value',
  });
  ensureNoPositionals(positional);
  if (!values.button) throw new UsageError('answer requires --button <label>');
  const operationCount = Number(values.text !== undefined) +
    Number(values.radio !== undefined) +
    Number(values.record !== undefined) +
    Number(Boolean(values.check?.length)) + Number(values.date !== undefined) +
    Number(values.select !== undefined);
  if (operationCount > 1) {
    throw new UsageError('--text, --radio, --record, --check, --date and --select are conflicting operations');
  }
  if (values.date !== undefined) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(values.date);
    const date = match && new Date(0);
    if (match && date) date.setUTCFullYear(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (!match || !date || Number(match[1]) < 1 || date.getUTCFullYear() !== Number(match[1]) || date.getUTCMonth() !== Number(match[2]) - 1 || date.getUTCDate() !== Number(match[3])) {
      throw new UsageError('--date must be a valid YYYY-MM-DD date');
    }
  }
  const checks = (values.check ?? []).map(value => {
    const separator = value.lastIndexOf('=');
    const state = value.slice(separator + 1);
    if (separator < 1 || !['on', 'off'].includes(state)) {
      throw new UsageError('--check must be <label>=<on|off>');
    }
    return [value.slice(0, separator), state === 'on'];
  });
  if (values.separate === true) throw new UsageError('--separate requires a file path');

  const selector = values.separate
    ? { separate: true, file: path.resolve(process.cwd(), values.separate) }
    : { separate: false };
  const timeoutMs = timeoutFrom(values);
  const config = {
    button: values.button,
    text: values.text,
    radio: values.radio,
    record: values.record,
    date: values.date,
    select: values.select,
    checks,
  };

  await withPanel(selector, async (panel, _info, deadline) => {
    // The dialog may not be rendered yet (the script is still working); wait for it until the deadline.
    let prepared;
    for (;;) {
      if (deadline - Date.now() < 200) throw new Error('no unanswered dialog appeared before timeout');
      try {
        prepared = await evaluateInPanel(panel, prepareDialog, config, Math.max(1, deadline - Date.now()));
        break;
      } catch (error) {
        if (!String(error.message).includes('no current unanswered dialog')) throw error;
        await sleep(150);
      }
    }
    if (prepared.needsText) {
      await panel.client.send('Input.dispatchKeyEvent', {
        type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2,
      }, Math.max(1, deadline - Date.now()));
      await panel.client.send('Input.dispatchKeyEvent', {
        type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2,
      }, Math.max(1, deadline - Date.now()));
      await panel.client.send('Input.insertText', { text: values.text }, Math.max(1, deadline - Date.now()));
      await evaluateInPanel(panel, finishTextInput, {
        text: values.text,
        button: values.button,
      }, Math.max(1, deadline - Date.now()));
    }

    while (Date.now() < deadline) {
      if (await evaluateInPanel(panel, dialogSettled, {}, Math.max(1, deadline - Date.now()))) {
        console.log(`Answered dialog with ${values.button}`);
        return;
      }
      await sleep(100);
    }
    throw new Error('dialog submit did not become disabled or disappear before timeout');
  }, timeoutMs);
}

export async function stopScript(args) {
  const { values, positional } = parse(args, { separate: 'value', timeout: 'value' });
  ensureNoPositionals(positional);
  if (values.separate === true) throw new UsageError('--separate requires a file path');
  const timeoutMs = timeoutFrom(values);
  const deadline = Date.now() + timeoutMs;
  const remaining = () => Math.max(1, deadline - Date.now());

  if (values.separate) {
    const file = path.resolve(process.cwd(), values.separate);
    await withPanel({ separate: true, file }, async (panel, _info, deadline) => {
      const before = await evaluateInPanel(
        panel, separateControlState, {}, Math.max(1, deadline - Date.now()),
      );
      if (!before?.stop) throw new Error('separate panel has no running Stop control');
      await evaluateInPanel(panel, clickSeparateStop, {}, Math.max(1, deadline - Date.now()));
      while (Date.now() < deadline) {
        const state = await evaluateInPanel(
          panel, separateControlState, {}, Math.max(1, deadline - Date.now()),
        );
        if (state?.run) {
          console.log('Stopped separate script');
          return;
        }
        await sleep(100);
      }
      throw new Error('separate panel Stop control did not change to Run');
    }, remaining());
    return;
  }

  const visibleCount = await evaluateWorkbench(
    visibleWorkbenchActionCount, 'Stop Script', remaining(),
  );
  if (visibleCount !== 1) {
    throw new Error(visibleCount ? 'ambiguous bottom-panel Stop action' : 'no running bottom-panel script');
  }
  await runExtensionOperation('stop', '', false, remaining());
  await waitForWorkbenchCondition(
    bottomPanelIdle,
    {},
    remaining(),
    'bottom-panel Stop action remained visible',
  );
  console.log('Stopped bottom-panel script');
}

function notifications() {
  return [...document.querySelectorAll(
    '.notification-list-item-message,.notifications-toasts .monaco-list-row',
  )].map(element => element.textContent);
}

async function pressWorkbenchKey(client, key, modifiers = []) {
  const modifierMask = (modifiers.includes('alt') ? 1 : 0) |
    (modifiers.includes('ctrl') ? 2 : 0) |
    (modifiers.includes('shift') ? 8 : 0);
  const keyCode = key.length === 1
    ? key.toUpperCase().charCodeAt(0)
    : ({ Enter: 13, Escape: 27, Tab: 9, Space: 32 }[key] ?? 0);
  const keyName = key.length === 1 ? key.toLowerCase() : key === 'Space' ? ' ' : key;
  const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
  // Enter needs a keyDown with text: Chromium activates a focused button (and submits) from the char event that
  // follows it, which a rawKeyDown does not produce.
  const text = key === 'Enter' && !modifierMask ? String.fromCharCode(13) : undefined;

  for (const type of [text ? 'keyDown' : 'rawKeyDown', 'keyUp']) {
    await client.send('Input.dispatchKeyEvent', {
      type,
      key: keyName,
      code,
      windowsVirtualKeyCode: keyCode,
      modifiers: modifierMask,
      ...(type === 'keyDown' ? { text, unmodifiedText: text } : {}),
    });
  }
}

export async function lowLevel(args) {
  const [command, ...rest] = args;
  const allowed = ['palette', 'key', 'click', 'rclick', 'type', 'notifications'];
  if (!allowed.includes(command)) throw new UsageError(`unknown low-level command: ${command}`);
  if (command === 'palette' && !rest.length) throw new UsageError('palette requires a command label');
  if (command === 'key' && (rest.length < 1 || rest.length > 2)) {
    throw new UsageError('key requires <Key> [ctrl,shift]');
  }
  if (['click', 'rclick'].includes(command) && rest.length !== 2) {
    throw new UsageError(`${command} requires <x> <y>`);
  }
  if (command === 'type' && !rest.length) throw new UsageError('type requires text');
  if (command === 'notifications' && rest.length) throw new UsageError('notifications takes no arguments');

  const pages = (await listTargets(cdpPort)).filter(target =>
    target.type === 'page' && target.url.includes('workbench.html') && target.webSocketDebuggerUrl
  );
  if (pages.length !== 1) {
    throw new Error(pages.length ? 'ambiguous workbench targets' : 'workbench unavailable');
  }

  const client = await connect(pages[0].webSocketDebuggerUrl);
  try {
    if (command === 'palette') {
      await pressWorkbenchKey(client, 'p', ['ctrl', 'shift']);
      await sleep(350);
      await client.send('Input.insertText', { text: rest.join(' ') });
      await sleep(300);
      await pressWorkbenchKey(client, 'Enter');
    } else if (command === 'key') {
      await pressWorkbenchKey(client, rest[0], (rest[1] ?? '').split(','));
    } else if (command === 'type') {
      await client.send('Input.insertText', { text: rest.join(' ') });
    } else if (command === 'click' || command === 'rclick') {
      const x = Number(rest[0]);
      const y = Number(rest[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new UsageError(`${command} requires numeric x and y`);
      }
      for (const type of ['mousePressed', 'mouseReleased']) {
        await client.send('Input.dispatchMouseEvent', {
          type,
          x,
          y,
          button: command === 'click' ? 'left' : 'right',
          clickCount: 1,
        });
      }
    } else {
      const result = await client.send('Runtime.evaluate', {
        expression: serializeCall(notifications, {}),
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      }
      console.log(JSON.stringify(result.result.value));
    }
    console.log(`${command} dispatched`);
  } finally {
    client.close();
  }
}
