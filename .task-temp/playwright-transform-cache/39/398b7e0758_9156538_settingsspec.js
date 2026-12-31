// f9b547a8bd761d3c38a91a71cf1b11a7c483acd8
"use strict";

var _promises = require("node:fs/promises");
var _nodePath = require("node:path");
var _test = require("@playwright/test");
var _preferenceFields = require("../src/renderer/src/components/settings/preferenceFields");
var _providers = require("../src/shared/providers");
var _restoreProjectConversation = require("./support/restoreProjectConversation");
var _openPlace = require("./support/openPlace");
var _app = require("./support/app");
var _steps = require("./support/steps");
(0, _app.test)('app windows are granted only the web permissions the interface uses', async () => {
  const outcome = await _app.page.evaluate(async () => ({
    copied: await navigator.clipboard.writeText('copied').then(() => true, () => false),
    geolocation: (await navigator.permissions.query({
      name: 'geolocation'
    })).state,
    notifications: await Notification.requestPermission()
  }));
  (0, _test.expect)(outcome).toEqual({
    copied: true,
    geolocation: 'denied',
    notifications: 'denied'
  });
});
(0, _app.test)('grouped settings give each preference one home and link to Git models', async () => {
  await _app.page.getByRole('button', {
    name: 'Settings',
    exact: true
  }).click();
  const modal = _app.page.getByRole('dialog', {
    name: 'Settings',
    exact: true
  });
  await (0, _test.expect)(modal.locator('[role="tablist"] h2')).toHaveText(['Preferences', 'Agents', 'Connections', 'Cubit']);
  const reset = modal.getByRole('button', {
    name: 'Reset all saved data'
  });
  const labels = [];
  for (const name of ['General', 'Appearance', 'Terminal', 'Agents', 'Git & GitHub']) {
    await modal.getByRole('tab', {
      name,
      exact: true
    }).click();
    await (0, _test.expect)(reset).toHaveCount(0);
    labels.push(...(await modal.locator('fieldset > div:first-child label[for]').allTextContents()));
  }
  (0, _test.expect)(labels.sort()).toEqual(_preferenceFields.preferenceFields.map(field => field.label).sort());
  for (const label of ['Remove agent credits', 'Default pull request target']) {
    await (0, _test.expect)(modal.getByText(label, {
      exact: true
    })).toBeVisible();
  }
  await modal.getByRole('button', {
    name: /models in Agents/
  }).click();
  await (0, _test.expect)(modal.getByRole('tab', {
    name: 'Agents',
    exact: true
  })).toHaveAttribute('aria-selected', 'true');
  for (const label of ['Commit message model', 'Pull request summary model']) {
    await (0, _test.expect)(modal.getByText(label, {
      exact: true
    })).toBeVisible();
  }
  await modal.getByRole('tab', {
    name: 'Advanced'
  }).click();
  await (0, _test.expect)(reset).toBeVisible();
});
(0, _app.test)('settings mounts selected controls and caps font results after filtering', async () => {
  await _app.page.evaluate(() => Object.defineProperty(window, 'queryLocalFonts', {
    configurable: true,
    value: async () => Array.from({
      length: 100
    }, (_, i) => ({
      family: 'Test Font ' + i
    }))
  }));
  await _app.page.getByRole('button', {
    name: 'Settings',
    exact: true
  }).click();
  const modal = _app.page.getByRole('dialog', {
    name: 'Settings',
    exact: true
  });
  const font = modal.getByRole('combobox', {
    name: 'Interface font',
    exact: true,
    includeHidden: true
  });
  await (0, _test.expect)(font).toHaveCount(0);
  await modal.getByRole('tab', {
    name: 'Appearance',
    exact: true
  }).click();
  await font.click();
  await (0, _test.expect)(_app.page.getByRole('option')).toHaveCount(50);
  await (0, _test.expect)(_app.page.locator('[role="option"] [style*="font-family"]')).toHaveCount(0);
  await font.fill('Test Font 99');
  await (0, _test.expect)(_app.page.getByRole('option')).toHaveText(['Test Font 99']);
  await modal.getByRole('textbox', {
    name: 'Search settings'
  }).fill('UI font size');
  await (0, _test.expect)(modal.locator('[aria-label="UI font size"]')).toHaveCount(1);
  await (0, _test.expect)(modal.getByRole('button', {
    name: 'Save',
    exact: true,
    includeHidden: true
  })).toHaveCount(1);
  await (0, _test.expect)(font).toHaveCount(0);
});
(0, _app.test)('font selectors group built-ins before system fonts and apply independent preferences', async () => {
  const nativeFonts = await _app.page.evaluate(async () => {
    const source = window;
    try {
      var _await$source$queryLo, _await$source$queryLo2, _source$queryLocalFon;
      return (_await$source$queryLo = (_await$source$queryLo2 = await ((_source$queryLocalFon = source.queryLocalFonts) === null || _source$queryLocalFon === void 0 ? void 0 : _source$queryLocalFon.call(source))) === null || _await$source$queryLo2 === void 0 ? void 0 : _await$source$queryLo2.length) !== null && _await$source$queryLo !== void 0 ? _await$source$queryLo : 0;
    } catch {
      return 0;
    }
  });
  (0, _test.expect)(nativeFonts).toBeGreaterThan(0);
  await _app.page.evaluate(() => {
    Object.defineProperty(window, 'queryLocalFonts', {
      configurable: true,
      value: async () => [{
        family: 'Zed Test Font'
      }, {
        family: 'Arial'
      }, {
        family: 'Arial'
      }, {
        family: 'Inter'
      }]
    });
  });
  await _app.page.getByRole('button', {
    name: 'Settings',
    exact: true
  }).click();
  const modal = _app.page.getByRole('dialog', {
    name: 'Settings',
    exact: true
  });
  await modal.getByRole('tab', {
    name: 'Appearance',
    exact: true
  }).click();
  const section = modal.getByRole('region', {
    name: 'Fonts',
    exact: true
  });
  const interfaceFont = section.getByRole('combobox', {
    name: 'Interface font',
    exact: true
  });
  await interfaceFont.click();
  await (0, _test.expect)(_app.page.getByRole('option')).toHaveText(['JetBrains Mono', 'Inter', 'Joan', 'Atkinson Hyperlegible', 'Arial', 'Zed Test Font']);
  await _app.page.getByRole('option', {
    name: 'Joan',
    exact: true
  }).click();
  const chatFont = section.getByRole('combobox', {
    name: 'Chat font',
    exact: true
  });
  await chatFont.fill('Atkinson');
  await _app.page.getByRole('option', {
    name: 'Atkinson Hyperlegible',
    exact: true
  }).click();
  await section.getByRole('combobox', {
    name: 'Code font',
    exact: true
  }).fill("'Custom Code', monospace");
  await section.getByRole('combobox', {
    name: 'Terminal font family',
    exact: true
  }).fill('Consolas');
  await modal.getByRole('button', {
    name: 'Save',
    exact: true
  }).click();
  await _test.expect.poll(() => _app.page.evaluate(() => {
    const style = document.documentElement.style;
    return ['--font-sans', '--font-chat', '--font-mono'].map(key => style.getPropertyValue(key));
  })).toEqual(['Joan', 'Atkinson Hyperlegible', "'Custom Code', monospace"]);
  const settings = await _app.page.evaluate(async () => (await window.api.settings.request({
    action: 'state'
  })).settings);
  (0, _test.expect)(settings['terminal.fontFamily']).toBe('Consolas');
  await _app.page.keyboard.press('Escape');
  await (0, _steps.createAndOpenProject)();
  await (0, _restoreProjectConversation.restoreProjectConversation)(_app.page);
  const editor = _app.page.locator('.conversation-composer .tiptap').first();
  await (0, _test.expect)(editor).toHaveCSS('font-family', '"Atkinson Hyperlegible"');
  await editor.fill('Text');
  await editor.press('End');
  await editor.press('Control+e');
  await editor.pressSequentially('code');
  await (0, _test.expect)(editor.locator('code')).toHaveCSS('font-family', '"Custom Code", monospace');
  await _app.page.getByRole('button', {
    name: 'Send',
    exact: true
  }).click();
  const messages = _app.page.getByRole('region', {
    name: 'Conversation messages'
  });
  await (0, _test.expect)(messages.locator('.chat-content').first()).toHaveCSS('font-family', '"Atkinson Hyperlegible"');
  await (0, _test.expect)(messages.locator('code').first()).toHaveCSS('font-family', '"Custom Code", monospace');
});
(0, _app.test)('font selectors retain built-in choices and manual entry when discovery fails', async () => {
  await _app.page.evaluate(() => Object.defineProperty(window, 'queryLocalFonts', {
    value: async () => {
      throw new Error('Unavailable');
    }
  }));
  await _app.page.getByRole('button', {
    name: 'Settings',
    exact: true
  }).click();
  const modal = _app.page.getByRole('dialog', {
    name: 'Settings',
    exact: true
  });
  await modal.getByRole('tab', {
    name: 'Appearance',
    exact: true
  }).click();
  const input = modal.getByRole('combobox', {
    name: 'Interface font',
    exact: true
  });
  await input.click();
  await (0, _test.expect)(_app.page.getByRole('option')).toHaveText(['JetBrains Mono', 'Inter', 'Joan', 'Atkinson Hyperlegible']);
  await input.fill('My Font, sans-serif');
  await modal.getByRole('button', {
    name: 'Save',
    exact: true
  }).click();
  await _test.expect.poll(() => _app.page.evaluate(() => document.documentElement.style.getPropertyValue('--font-sans'))).toBe('My Font, sans-serif');
});
(0, _app.test)('settings UI and JSON share a local file, recover from invalid external edits, and persist after restart', async () => {
  await (0, _steps.openInboxMenu)();
  await _app.page.getByRole('tab', {
    name: 'Inbox',
    exact: true
  }).click({
    button: 'right'
  });
  const opened = _app.app.waitForEvent('window');
  await _app.page.getByRole('menuitem', {
    name: 'Copy into New Window',
    exact: true
  }).click();
  const floating = await opened;
  await (0, _test.expect)(floating.getByRole('tab', {
    name: 'Inbox',
    exact: true
  })).toBeVisible();
  await _app.page.getByRole('button', {
    name: 'Settings',
    exact: true
  }).click();
  const modal = _app.page.getByRole('dialog', {
    name: 'Settings',
    exact: true
  });
  await modal.getByRole('textbox', {
    name: 'Search settings'
  }).fill('UI font size');
  await modal.getByRole('textbox', {
    name: 'UI font size',
    exact: true
  }).fill('18');
  await modal.getByRole('button', {
    name: 'Save',
    exact: true
  }).click();
  await _test.expect.poll(() => _app.page.evaluate(() => document.documentElement.style.fontSize)).toBe('18px');
  const settingsPath = await _app.page.evaluate(async () => (await window.api.settings.request({
    action: 'state'
  })).path);
  const document = JSON.parse(await (0, _promises.readFile)(settingsPath, 'utf8'));
  (0, _test.expect)(document['appearance.fontSize']).toBe(18);
  (0, _test.expect)(document.providers.codex.model).toBe('fake-model');
  (0, _test.expect)(document.credential).toBeUndefined();
  await floating.reload();
  await _test.expect.poll(() => floating.evaluate(() => document.documentElement.style.fontSize)).toBe('18px');
  await modal.getByRole('tab', {
    name: 'Advanced',
    exact: true
  }).click();
  const json = modal.getByRole('textbox', {
    name: 'Settings JSON'
  });
  document['appearance.fontSize'] = 20;
  document['sidebar.groupByProject'] = false;
  await json.fill(JSON.stringify(document, null, 2));
  await modal.getByRole('button', {
    name: 'Save JSON',
    exact: true
  }).click();
  await _test.expect.poll(() => _app.page.evaluate(() => document.documentElement.style.fontSize)).toBe('20px');
  await _test.expect.poll(() => floating.evaluate(() => document.documentElement.style.fontSize)).toBe('20px');
  const unsavedJson = JSON.stringify({
    ...document,
    'terminal.fontSize': 22
  });
  await json.fill(unsavedJson);
  await modal.getByRole('tab', {
    name: 'General',
    exact: true
  }).click();
  await modal.getByRole('tab', {
    name: 'Advanced',
    exact: true
  }).click();
  await (0, _test.expect)(json).toHaveValue(unsavedJson);
  await (0, _promises.writeFile)(settingsPath, '{broken');
  await (0, _test.expect)(modal.getByRole('alert').first()).toContainText('Invalid settings JSON');
  await _test.expect.poll(() => _app.page.evaluate(() => document.documentElement.style.fontSize)).toBe('20px');
  document['appearance.fontSize'] = 19;
  document['removed.setting'] = 'kept';
  await (0, _promises.writeFile)(settingsPath, JSON.stringify(document));
  await _test.expect.poll(() => _app.page.evaluate(() => document.documentElement.style.fontSize)).toBe('19px');
  await _test.expect.poll(() => floating.evaluate(() => document.documentElement.style.fontSize)).toBe('19px');
  await (0, _test.expect)(modal.getByRole('button', {
    name: 'Save JSON',
    exact: true
  })).toBeDisabled();
  await modal.getByRole('button', {
    name: 'Reload JSON',
    exact: true
  }).click();
  await (0, _test.expect)(json).toHaveValue(JSON.stringify(document));
  await (0, _test.expect)(modal.getByText('Not used by this version: removed.setting')).toBeVisible();
  await modal.getByRole('textbox', {
    name: 'Search settings'
  }).fill('UI font size');
  await modal.getByRole('button', {
    name: 'Reset to default',
    exact: true
  }).click();
  await modal.getByRole('button', {
    name: 'Save',
    exact: true
  }).click();
  await _test.expect.poll(() => _app.page.evaluate(() => document.documentElement.style.fontSize)).toBe('16px');
  (0, _test.expect)(JSON.parse(await (0, _promises.readFile)(settingsPath, 'utf8'))['removed.setting']).toBe('kept');
  await (0, _app.closeApp)();
  await (0, _app.launchApp)();
  await _test.expect.poll(() => _app.page.evaluate(() => document.documentElement.style.fontSize)).toBe('16px');
  const restored = await _app.page.evaluate(async () => (await window.api.settings.request({
    action: 'state'
  })).settings);
  (0, _test.expect)(restored['sidebar.groupByProject']).toBe(false);
});
(0, _app.test)('preferences share a save button and confirm unsaved changes on close', async () => {
  await _app.page.getByRole('button', {
    name: 'Settings',
    exact: true
  }).click();
  const modal = _app.page.getByRole('dialog', {
    name: 'Settings',
    exact: true
  });
  const search = modal.getByRole('textbox', {
    name: 'Search settings'
  });
  await search.fill('UI font size');
  await modal.getByRole('textbox', {
    name: 'UI font size',
    exact: true
  }).fill('18');
  await search.fill('Terminal font size');
  await modal.getByRole('textbox', {
    name: 'Terminal font size',
    exact: true
  }).fill('20');
  await search.fill('UI font size');
  await (0, _test.expect)(modal.getByRole('textbox', {
    name: 'UI font size',
    exact: true
  })).toHaveValue('18');
  await _test.expect.poll(() => _app.page.evaluate(() => document.documentElement.style.fontSize)).toBe('16px');
  await (0, _test.expect)(modal.getByRole('button', {
    name: 'Save',
    exact: true
  })).toHaveCount(1);
  await _app.page.keyboard.press('Escape');
  const confirmation = _app.page.getByRole('dialog', {
    name: 'Unsaved settings',
    exact: true
  });
  await confirmation.getByRole('button', {
    name: 'Cancel',
    exact: true
  }).click();
  await (0, _test.expect)(modal).toBeVisible();
  await (0, _test.expect)(modal.getByRole('textbox', {
    name: 'UI font size',
    exact: true
  })).toHaveValue('18');
  await _app.page.keyboard.press('Escape');
  await confirmation.getByRole('button', {
    name: 'Save',
    exact: true
  }).click();
  await (0, _test.expect)(modal).not.toBeVisible();
  const saved = await _app.page.evaluate(async () => (await window.api.settings.request({
    action: 'state'
  })).settings);
  (0, _test.expect)(saved['appearance.fontSize']).toBe(18);
  (0, _test.expect)(saved['terminal.fontSize']).toBe(20);
  await _app.page.getByRole('button', {
    name: 'Settings',
    exact: true
  }).click();
  await search.fill('UI font size');
  await modal.getByRole('textbox', {
    name: 'UI font size',
    exact: true
  }).fill('19');
  await _app.page.keyboard.press('Escape');
  await confirmation.getByRole('button', {
    name: 'Discard',
    exact: true
  }).click();
  await (0, _test.expect)(modal).not.toBeVisible();
  await _test.expect.poll(() => _app.page.evaluate(() => document.documentElement.style.fontSize)).toBe('18px');
  await _app.page.getByRole('button', {
    name: 'Settings',
    exact: true
  }).click();
  await search.fill('UI font size');
  await modal.getByRole('textbox', {
    name: 'UI font size',
    exact: true
  }).fill('21');
  const path = await _app.page.evaluate(async () => (await window.api.settings.request({
    action: 'state'
  })).path);
  await (0, _promises.writeFile)(path, '{broken');
  await (0, _test.expect)(modal.getByRole('alert').first()).toContainText('Invalid settings JSON');
  await _app.page.keyboard.press('Escape');
  await confirmation.getByRole('button', {
    name: 'Save',
    exact: true
  }).click();
  await (0, _test.expect)(confirmation.getByRole('alert')).toBeVisible();
  await (0, _test.expect)(confirmation.getByRole('button', {
    name: 'Save',
    exact: true
  })).toBeEnabled();
  await (0, _test.expect)(modal).toBeVisible();
  await _test.expect.poll(() => _app.page.evaluate(() => document.documentElement.style.fontSize)).toBe('18px');
});
(0, _app.test)('provider settings show remaining quota, keep drafts between providers, and expose readable controls', async () => {
  await _app.app.evaluate(({
    BrowserWindow
  }) => BrowserWindow.getAllWindows()[0].setSize(1100, 1050));
  await _app.page.getByRole('button', {
    name: 'Settings',
    exact: true
  }).click();
  const modal = _app.page.getByRole('dialog', {
    name: 'Settings',
    exact: true
  });
  await modal.getByRole('tab', {
    name: 'Providers',
    exact: true
  }).click();
  await (0, _test.expect)(modal.getByRole('progressbar', {
    name: '5h limit remaining allowance'
  })).toHaveAttribute('aria-valuenow', '86');
  await (0, _test.expect)(modal.getByRole('progressbar', {
    name: 'Weekly limit remaining allowance'
  })).toHaveAttribute('aria-valuenow', '98');
  await (0, _test.expect)(modal.getByText(/^Updated /).first()).toBeVisible();
  await (0, _test.expect)(modal.getByRole('button', {
    name: 'Save settings',
    exact: true
  })).toBeDisabled();
  await modal.getByRole('tabpanel', {
    name: 'Codex',
    exact: true
  }).getByText('Connection settings', {
    exact: true
  }).click();
  const home = modal.getByRole('textbox', {
    name: 'Codex home',
    exact: true
  });
  await home.fill('unsaved-home');
  await modal.getByRole('tab', {
    name: 'OpenCode',
    exact: true
  }).click();
  await (0, _test.expect)(modal.getByRole('progressbar')).toHaveCount(0);
  await (0, _test.expect)(modal.getByRole('button', {
    name: 'Start / connect',
    exact: true
  })).toBeDisabled();
  await modal.getByRole('tab', {
    name: 'Codex',
    exact: true
  }).click();
  await (0, _test.expect)(home).toHaveValue('unsaved-home');
  await home.fill('');
  const colors = await home.evaluate(node => ({
    input: getComputedStyle(node).backgroundColor,
    card: getComputedStyle(node.closest('.provider-settings')).backgroundColor,
    border: getComputedStyle(node).borderTopWidth
  }));
  (0, _test.expect)(colors.input).not.toBe(colors.card);
  (0, _test.expect)(parseFloat(colors.border)).toBeGreaterThan(0);
  await modal.getByRole('tabpanel', {
    name: 'Codex',
    exact: true
  }).getByText('Connection settings', {
    exact: true
  }).click();
  await (0, _promises.mkdir)((0, _nodePath.join)(process.cwd(), 'output', 'playwright'), {
    recursive: true
  });
  await _app.page.screenshot({
    path: (0, _nodePath.join)(process.cwd(), 'output', 'playwright', 'provider-settings.png')
  });
});
(0, _app.test)('unsaved provider edits survive a search that leaves every category reachable', async () => {
  await _app.page.getByRole('button', {
    name: 'Settings',
    exact: true
  }).click();
  const modal = _app.page.getByRole('dialog', {
    name: 'Settings',
    exact: true
  });
  const search = modal.getByRole('textbox', {
    name: 'Search settings'
  });
  const codex = modal.getByRole('tabpanel', {
    name: 'Codex',
    exact: true
  });
  const executable = codex.getByLabel('Executable path');
  await modal.getByRole('tab', {
    name: 'Providers',
    exact: true
  }).click();
  await codex.getByText('Connection settings', {
    exact: true
  }).click();
  await executable.fill('unsaved-codex');
  for (const name of ['General', 'Appearance', 'Terminal', 'Providers']) {
    await modal.getByRole('tab', {
      name,
      exact: true
    }).click();
  }
  await (0, _test.expect)(executable).toHaveValue('unsaved-codex');
  await search.fill('UI font size');
  await (0, _test.expect)(executable).toHaveCount(0);
  await search.press('Tab');
  await (0, _test.expect)(modal.getByRole('tab', {
    name: 'General',
    exact: true
  })).toBeFocused();
  await modal.getByRole('tab', {
    name: 'Agents',
    exact: true
  }).click();
  await (0, _test.expect)(search).toHaveValue('');
  await modal.getByRole('tab', {
    name: 'Providers',
    exact: true
  }).click();
  await (0, _test.expect)(executable).toHaveValue('unsaved-codex');
});
(0, _app.test)('recommended models are offered once for connected providers and fill only empty steps', async () => {
  var _settings$gitCommitM;
  const manual = {
    providerId: 'codex',
    modelId: 'text-model',
    effort: null
  };
  await _app.page.evaluate(review => window.api.settings.request({
    action: 'patch',
    patch: {
      'models.recommendationKey': null,
      'review.target': review
    }
  }), manual);
  const dialog = _app.page.getByRole('dialog', {
    name: 'Recommended models',
    exact: true
  });
  await (0, _test.expect)(dialog).toBeVisible({
    timeout: 20000
  });
  const rows = dialog.getByRole('list', {
    name: 'Recommended models'
  }).getByRole('listitem');
  await (0, _test.expect)(rows).toHaveCount(9);
  await (0, _test.expect)(rows.filter({
    hasText: 'Implementation model'
  })).toContainText('Fake Model · Codex · high effort');
  await (0, _test.expect)(rows.filter({
    hasText: 'Review model'
  })).toHaveCount(0);
  await dialog.getByRole('button', {
    name: 'Apply',
    exact: true
  }).click();
  await (0, _test.expect)(dialog).not.toBeVisible();
  const {
    settings
  } = await _app.page.evaluate(() => window.api.settings.request({
    action: 'state'
  }));
  (0, _test.expect)(settings['implementation.target']).toEqual({
    providerId: 'codex',
    modelId: 'fake-model',
    effort: 'high'
  });
  (0, _test.expect)((_settings$gitCommitM = settings['git.commitMessageTarget']) === null || _settings$gitCommitM === void 0 ? void 0 : _settings$gitCommitM.effort).toBe('low');
  (0, _test.expect)(settings['review.target']).toEqual(manual);
  (0, _test.expect)(settings['models.recommendationKey']).toBe('codex:unknown');
  await _app.page.getByRole('button', {
    name: 'Settings',
    exact: true
  }).click();
  const modal = _app.page.getByRole('dialog', {
    name: 'Settings',
    exact: true
  });
  await modal.getByRole('tab', {
    name: 'Agents',
    exact: true
  }).click();
  await modal.getByRole('button', {
    name: 'Use recommended models',
    exact: true
  }).click();
  await (0, _test.expect)(dialog.getByText(/Every step already has a model/)).toBeVisible();
  await (0, _test.expect)(dialog.getByRole('button', {
    name: 'Apply',
    exact: true
  })).toBeDisabled();
});
(0, _app.test)('every provider card opens its connection settings without logging an app error', async () => {
  const appErrors = async () => (await _app.page.evaluate(() => window.api.diagnostics.request({
    action: 'state'
  }))).reports.filter(({
    trigger
  }) => trigger === 'app-error').reduce((total, {
    occurrences
  }) => total + occurrences, 0);
  const before = await appErrors();
  await _app.page.getByRole('button', {
    name: 'Settings',
    exact: true
  }).click();
  const modal = _app.page.getByRole('dialog', {
    name: 'Settings',
    exact: true
  });
  await modal.getByRole('tab', {
    name: 'Providers',
    exact: true
  }).click();
  for (const name of Object.values(_providers.providerNames)) {
    await modal.getByRole('tab', {
      name,
      exact: true
    }).click();
    const panel = modal.getByRole('tabpanel', {
      name,
      exact: true
    });
    await panel.getByText('Connection settings', {
      exact: true
    }).click();
    await (0, _test.expect)(panel.getByRole('textbox', {
      name: 'Executable path',
      exact: true
    })).toBeVisible();
  }
  // A render crash blanks the window and is recorded by Diagnostics as an app error.
  (0, _test.expect)(await appErrors()).toBe(before);
  await _app.page.keyboard.press('Escape');
});
(0, _app.test)('a setting place opens Settings at its control, also while Settings show something else', async () => {
  const place = {
    kind: 'setting',
    key: 'agents.maxConcurrentRuns'
  };
  (0, _test.expect)(await (0, _openPlace.openPlace)(_app.page, place)).toBe('opened');
  const dialog = _app.page.getByRole('dialog', {
    name: 'Settings',
    exact: true
  });
  const control = dialog.getByRole('textbox', {
    name: 'Maximum concurrent Runs',
    exact: true
  });
  await (0, _test.expect)(control).toBeFocused();
  await (0, _test.expect)(control).toBeInViewport();
  await (0, _test.expect)(dialog.locator('fieldset[data-place-highlight]')).toHaveCount(1);
  await dialog.getByRole('tab', {
    name: 'Appearance',
    exact: true
  }).click();
  await (0, _test.expect)(control).toHaveCount(0);
  (0, _test.expect)(await (0, _openPlace.openPlace)(_app.page, place)).toBe('opened');
  await (0, _test.expect)(control).toBeFocused();
});
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJuYW1lcyI6WyJfcHJvbWlzZXMiLCJyZXF1aXJlIiwiX25vZGVQYXRoIiwiX3Rlc3QiLCJfcHJlZmVyZW5jZUZpZWxkcyIsIl9wcm92aWRlcnMiLCJfcmVzdG9yZVByb2plY3RDb252ZXJzYXRpb24iLCJfb3BlblBsYWNlIiwiX2FwcCIsIl9zdGVwcyIsInRlc3QiLCJvdXRjb21lIiwicGFnZSIsImV2YWx1YXRlIiwiY29waWVkIiwibmF2aWdhdG9yIiwiY2xpcGJvYXJkIiwid3JpdGVUZXh0IiwidGhlbiIsImdlb2xvY2F0aW9uIiwicGVybWlzc2lvbnMiLCJxdWVyeSIsIm5hbWUiLCJzdGF0ZSIsIm5vdGlmaWNhdGlvbnMiLCJOb3RpZmljYXRpb24iLCJyZXF1ZXN0UGVybWlzc2lvbiIsImV4cGVjdCIsInRvRXF1YWwiLCJnZXRCeVJvbGUiLCJleGFjdCIsImNsaWNrIiwibW9kYWwiLCJsb2NhdG9yIiwidG9IYXZlVGV4dCIsInJlc2V0IiwibGFiZWxzIiwidG9IYXZlQ291bnQiLCJwdXNoIiwiYWxsVGV4dENvbnRlbnRzIiwic29ydCIsInByZWZlcmVuY2VGaWVsZHMiLCJtYXAiLCJmaWVsZCIsImxhYmVsIiwiZ2V0QnlUZXh0IiwidG9CZVZpc2libGUiLCJ0b0hhdmVBdHRyaWJ1dGUiLCJPYmplY3QiLCJkZWZpbmVQcm9wZXJ0eSIsIndpbmRvdyIsImNvbmZpZ3VyYWJsZSIsInZhbHVlIiwiQXJyYXkiLCJmcm9tIiwibGVuZ3RoIiwiXyIsImkiLCJmYW1pbHkiLCJmb250IiwiaW5jbHVkZUhpZGRlbiIsImZpbGwiLCJuYXRpdmVGb250cyIsInNvdXJjZSIsIl9hd2FpdCRzb3VyY2UkcXVlcnlMbyIsIl9hd2FpdCRzb3VyY2UkcXVlcnlMbzIiLCJfc291cmNlJHF1ZXJ5TG9jYWxGb24iLCJxdWVyeUxvY2FsRm9udHMiLCJjYWxsIiwidG9CZUdyZWF0ZXJUaGFuIiwic2VjdGlvbiIsImludGVyZmFjZUZvbnQiLCJjaGF0Rm9udCIsInBvbGwiLCJzdHlsZSIsImRvY3VtZW50IiwiZG9jdW1lbnRFbGVtZW50Iiwia2V5IiwiZ2V0UHJvcGVydHlWYWx1ZSIsInNldHRpbmdzIiwiYXBpIiwicmVxdWVzdCIsImFjdGlvbiIsInRvQmUiLCJrZXlib2FyZCIsInByZXNzIiwiY3JlYXRlQW5kT3BlblByb2plY3QiLCJyZXN0b3JlUHJvamVjdENvbnZlcnNhdGlvbiIsImVkaXRvciIsImZpcnN0IiwidG9IYXZlQ1NTIiwicHJlc3NTZXF1ZW50aWFsbHkiLCJtZXNzYWdlcyIsIkVycm9yIiwiaW5wdXQiLCJvcGVuSW5ib3hNZW51IiwiYnV0dG9uIiwib3BlbmVkIiwiYXBwIiwid2FpdEZvckV2ZW50IiwiZmxvYXRpbmciLCJmb250U2l6ZSIsInNldHRpbmdzUGF0aCIsInBhdGgiLCJKU09OIiwicGFyc2UiLCJyZWFkRmlsZSIsInByb3ZpZGVycyIsImNvZGV4IiwibW9kZWwiLCJjcmVkZW50aWFsIiwidG9CZVVuZGVmaW5lZCIsInJlbG9hZCIsImpzb24iLCJzdHJpbmdpZnkiLCJ1bnNhdmVkSnNvbiIsInRvSGF2ZVZhbHVlIiwid3JpdGVGaWxlIiwidG9Db250YWluVGV4dCIsInRvQmVEaXNhYmxlZCIsImNsb3NlQXBwIiwibGF1bmNoQXBwIiwicmVzdG9yZWQiLCJzZWFyY2giLCJjb25maXJtYXRpb24iLCJub3QiLCJzYXZlZCIsInRvQmVFbmFibGVkIiwiQnJvd3NlcldpbmRvdyIsImdldEFsbFdpbmRvd3MiLCJzZXRTaXplIiwiaG9tZSIsImNvbG9ycyIsIm5vZGUiLCJnZXRDb21wdXRlZFN0eWxlIiwiYmFja2dyb3VuZENvbG9yIiwiY2FyZCIsImNsb3Nlc3QiLCJib3JkZXIiLCJib3JkZXJUb3BXaWR0aCIsInBhcnNlRmxvYXQiLCJta2RpciIsImpvaW4iLCJwcm9jZXNzIiwiY3dkIiwicmVjdXJzaXZlIiwic2NyZWVuc2hvdCIsImV4ZWN1dGFibGUiLCJnZXRCeUxhYmVsIiwidG9CZUZvY3VzZWQiLCJfc2V0dGluZ3MkZ2l0Q29tbWl0TSIsIm1hbnVhbCIsInByb3ZpZGVySWQiLCJtb2RlbElkIiwiZWZmb3J0IiwicmV2aWV3IiwicGF0Y2giLCJkaWFsb2ciLCJ0aW1lb3V0Iiwicm93cyIsImZpbHRlciIsImhhc1RleHQiLCJhcHBFcnJvcnMiLCJkaWFnbm9zdGljcyIsInJlcG9ydHMiLCJ0cmlnZ2VyIiwicmVkdWNlIiwidG90YWwiLCJvY2N1cnJlbmNlcyIsImJlZm9yZSIsInZhbHVlcyIsInByb3ZpZGVyTmFtZXMiLCJwYW5lbCIsInBsYWNlIiwia2luZCIsIm9wZW5QbGFjZSIsImNvbnRyb2wiLCJ0b0JlSW5WaWV3cG9ydCJdLCJzb3VyY2VzIjpbInNldHRpbmdzLnNwZWMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHsgbWtkaXIsIHJlYWRGaWxlLCB3cml0ZUZpbGUgfSBmcm9tICdub2RlOmZzL3Byb21pc2VzJ1xyXG5pbXBvcnQgeyBqb2luIH0gZnJvbSAnbm9kZTpwYXRoJ1xyXG5pbXBvcnQgeyBleHBlY3QgfSBmcm9tICdAcGxheXdyaWdodC90ZXN0J1xyXG5pbXBvcnQgeyBwcmVmZXJlbmNlRmllbGRzIH0gZnJvbSAnLi4vc3JjL3JlbmRlcmVyL3NyYy9jb21wb25lbnRzL3NldHRpbmdzL3ByZWZlcmVuY2VGaWVsZHMnXHJcbmltcG9ydCB7IHByb3ZpZGVyTmFtZXMgfSBmcm9tICcuLi9zcmMvc2hhcmVkL3Byb3ZpZGVycydcclxuaW1wb3J0IHsgcmVzdG9yZVByb2plY3RDb252ZXJzYXRpb24gfSBmcm9tICcuL3N1cHBvcnQvcmVzdG9yZVByb2plY3RDb252ZXJzYXRpb24nXHJcbmltcG9ydCB7IG9wZW5QbGFjZSB9IGZyb20gJy4vc3VwcG9ydC9vcGVuUGxhY2UnXHJcbmltcG9ydCB7IGFwcCwgY2xvc2VBcHAsIGxhdW5jaEFwcCwgcGFnZSwgdGVzdCB9IGZyb20gJy4vc3VwcG9ydC9hcHAnXHJcbmltcG9ydCB7IGNyZWF0ZUFuZE9wZW5Qcm9qZWN0LCBvcGVuSW5ib3hNZW51IH0gZnJvbSAnLi9zdXBwb3J0L3N0ZXBzJ1xyXG5cclxudGVzdCgnYXBwIHdpbmRvd3MgYXJlIGdyYW50ZWQgb25seSB0aGUgd2ViIHBlcm1pc3Npb25zIHRoZSBpbnRlcmZhY2UgdXNlcycsIGFzeW5jICgpID0+IHtcclxuICBjb25zdCBvdXRjb21lID0gYXdhaXQgcGFnZS5ldmFsdWF0ZShhc3luYyAoKSA9PiAoe1xyXG4gICAgY29waWVkOiBhd2FpdCBuYXZpZ2F0b3IuY2xpcGJvYXJkLndyaXRlVGV4dCgnY29waWVkJykudGhlbihcclxuICAgICAgKCkgPT4gdHJ1ZSxcclxuICAgICAgKCkgPT4gZmFsc2VcclxuICAgICksXHJcbiAgICBnZW9sb2NhdGlvbjogKGF3YWl0IG5hdmlnYXRvci5wZXJtaXNzaW9ucy5xdWVyeSh7IG5hbWU6ICdnZW9sb2NhdGlvbicgfSkpLnN0YXRlLFxyXG4gICAgbm90aWZpY2F0aW9uczogYXdhaXQgTm90aWZpY2F0aW9uLnJlcXVlc3RQZXJtaXNzaW9uKClcclxuICB9KSlcclxuICBleHBlY3Qob3V0Y29tZSkudG9FcXVhbCh7IGNvcGllZDogdHJ1ZSwgZ2VvbG9jYXRpb246ICdkZW5pZWQnLCBub3RpZmljYXRpb25zOiAnZGVuaWVkJyB9KVxyXG59KVxyXG5cclxudGVzdCgnZ3JvdXBlZCBzZXR0aW5ncyBnaXZlIGVhY2ggcHJlZmVyZW5jZSBvbmUgaG9tZSBhbmQgbGluayB0byBHaXQgbW9kZWxzJywgYXN5bmMgKCkgPT4ge1xyXG4gIGF3YWl0IHBhZ2UuZ2V0QnlSb2xlKCdidXR0b24nLCB7IG5hbWU6ICdTZXR0aW5ncycsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBjb25zdCBtb2RhbCA9IHBhZ2UuZ2V0QnlSb2xlKCdkaWFsb2cnLCB7IG5hbWU6ICdTZXR0aW5ncycsIGV4YWN0OiB0cnVlIH0pXHJcbiAgYXdhaXQgZXhwZWN0KG1vZGFsLmxvY2F0b3IoJ1tyb2xlPVwidGFibGlzdFwiXSBoMicpKS50b0hhdmVUZXh0KFtcclxuICAgICdQcmVmZXJlbmNlcycsXHJcbiAgICAnQWdlbnRzJyxcclxuICAgICdDb25uZWN0aW9ucycsXHJcbiAgICAnQ3ViaXQnXHJcbiAgXSlcclxuICBjb25zdCByZXNldCA9IG1vZGFsLmdldEJ5Um9sZSgnYnV0dG9uJywgeyBuYW1lOiAnUmVzZXQgYWxsIHNhdmVkIGRhdGEnIH0pXHJcbiAgY29uc3QgbGFiZWxzOiBzdHJpbmdbXSA9IFtdXHJcbiAgZm9yIChjb25zdCBuYW1lIG9mIFsnR2VuZXJhbCcsICdBcHBlYXJhbmNlJywgJ1Rlcm1pbmFsJywgJ0FnZW50cycsICdHaXQgJiBHaXRIdWInXSkge1xyXG4gICAgYXdhaXQgbW9kYWwuZ2V0QnlSb2xlKCd0YWInLCB7IG5hbWUsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICAgIGF3YWl0IGV4cGVjdChyZXNldCkudG9IYXZlQ291bnQoMClcclxuICAgIGxhYmVscy5wdXNoKC4uLihhd2FpdCBtb2RhbC5sb2NhdG9yKCdmaWVsZHNldCA+IGRpdjpmaXJzdC1jaGlsZCBsYWJlbFtmb3JdJykuYWxsVGV4dENvbnRlbnRzKCkpKVxyXG4gIH1cclxuICBleHBlY3QobGFiZWxzLnNvcnQoKSkudG9FcXVhbChwcmVmZXJlbmNlRmllbGRzLm1hcCgoZmllbGQpID0+IGZpZWxkLmxhYmVsKS5zb3J0KCkpXHJcbiAgZm9yIChjb25zdCBsYWJlbCBvZiBbJ1JlbW92ZSBhZ2VudCBjcmVkaXRzJywgJ0RlZmF1bHQgcHVsbCByZXF1ZXN0IHRhcmdldCddKSB7XHJcbiAgICBhd2FpdCBleHBlY3QobW9kYWwuZ2V0QnlUZXh0KGxhYmVsLCB7IGV4YWN0OiB0cnVlIH0pKS50b0JlVmlzaWJsZSgpXHJcbiAgfVxyXG4gIGF3YWl0IG1vZGFsLmdldEJ5Um9sZSgnYnV0dG9uJywgeyBuYW1lOiAvbW9kZWxzIGluIEFnZW50cy8gfSkuY2xpY2soKVxyXG4gIGF3YWl0IGV4cGVjdChtb2RhbC5nZXRCeVJvbGUoJ3RhYicsIHsgbmFtZTogJ0FnZW50cycsIGV4YWN0OiB0cnVlIH0pKS50b0hhdmVBdHRyaWJ1dGUoXHJcbiAgICAnYXJpYS1zZWxlY3RlZCcsXHJcbiAgICAndHJ1ZSdcclxuICApXHJcbiAgZm9yIChjb25zdCBsYWJlbCBvZiBbJ0NvbW1pdCBtZXNzYWdlIG1vZGVsJywgJ1B1bGwgcmVxdWVzdCBzdW1tYXJ5IG1vZGVsJ10pIHtcclxuICAgIGF3YWl0IGV4cGVjdChtb2RhbC5nZXRCeVRleHQobGFiZWwsIHsgZXhhY3Q6IHRydWUgfSkpLnRvQmVWaXNpYmxlKClcclxuICB9XHJcbiAgYXdhaXQgbW9kYWwuZ2V0QnlSb2xlKCd0YWInLCB7IG5hbWU6ICdBZHZhbmNlZCcgfSkuY2xpY2soKVxyXG4gIGF3YWl0IGV4cGVjdChyZXNldCkudG9CZVZpc2libGUoKVxyXG59KVxyXG5cclxudGVzdCgnc2V0dGluZ3MgbW91bnRzIHNlbGVjdGVkIGNvbnRyb2xzIGFuZCBjYXBzIGZvbnQgcmVzdWx0cyBhZnRlciBmaWx0ZXJpbmcnLCBhc3luYyAoKSA9PiB7XHJcbiAgYXdhaXQgcGFnZS5ldmFsdWF0ZSgoKSA9PlxyXG4gICAgT2JqZWN0LmRlZmluZVByb3BlcnR5KHdpbmRvdywgJ3F1ZXJ5TG9jYWxGb250cycsIHtcclxuICAgICAgY29uZmlndXJhYmxlOiB0cnVlLFxyXG4gICAgICB2YWx1ZTogYXN5bmMgKCkgPT4gQXJyYXkuZnJvbSh7IGxlbmd0aDogMTAwIH0sIChfLCBpKSA9PiAoeyBmYW1pbHk6ICdUZXN0IEZvbnQgJyArIGkgfSkpXHJcbiAgICB9KVxyXG4gIClcclxuICBhd2FpdCBwYWdlLmdldEJ5Um9sZSgnYnV0dG9uJywgeyBuYW1lOiAnU2V0dGluZ3MnLCBleGFjdDogdHJ1ZSB9KS5jbGljaygpXHJcbiAgY29uc3QgbW9kYWwgPSBwYWdlLmdldEJ5Um9sZSgnZGlhbG9nJywgeyBuYW1lOiAnU2V0dGluZ3MnLCBleGFjdDogdHJ1ZSB9KVxyXG4gIGNvbnN0IGZvbnQgPSBtb2RhbC5nZXRCeVJvbGUoJ2NvbWJvYm94Jywge1xyXG4gICAgbmFtZTogJ0ludGVyZmFjZSBmb250JyxcclxuICAgIGV4YWN0OiB0cnVlLFxyXG4gICAgaW5jbHVkZUhpZGRlbjogdHJ1ZVxyXG4gIH0pXHJcbiAgYXdhaXQgZXhwZWN0KGZvbnQpLnRvSGF2ZUNvdW50KDApXHJcbiAgYXdhaXQgbW9kYWwuZ2V0QnlSb2xlKCd0YWInLCB7IG5hbWU6ICdBcHBlYXJhbmNlJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGF3YWl0IGZvbnQuY2xpY2soKVxyXG4gIGF3YWl0IGV4cGVjdChwYWdlLmdldEJ5Um9sZSgnb3B0aW9uJykpLnRvSGF2ZUNvdW50KDUwKVxyXG4gIGF3YWl0IGV4cGVjdChwYWdlLmxvY2F0b3IoJ1tyb2xlPVwib3B0aW9uXCJdIFtzdHlsZSo9XCJmb250LWZhbWlseVwiXScpKS50b0hhdmVDb3VudCgwKVxyXG4gIGF3YWl0IGZvbnQuZmlsbCgnVGVzdCBGb250IDk5JylcclxuICBhd2FpdCBleHBlY3QocGFnZS5nZXRCeVJvbGUoJ29wdGlvbicpKS50b0hhdmVUZXh0KFsnVGVzdCBGb250IDk5J10pXHJcbiAgYXdhaXQgbW9kYWwuZ2V0QnlSb2xlKCd0ZXh0Ym94JywgeyBuYW1lOiAnU2VhcmNoIHNldHRpbmdzJyB9KS5maWxsKCdVSSBmb250IHNpemUnKVxyXG4gIGF3YWl0IGV4cGVjdChtb2RhbC5sb2NhdG9yKCdbYXJpYS1sYWJlbD1cIlVJIGZvbnQgc2l6ZVwiXScpKS50b0hhdmVDb3VudCgxKVxyXG4gIGF3YWl0IGV4cGVjdChcclxuICAgIG1vZGFsLmdldEJ5Um9sZSgnYnV0dG9uJywgeyBuYW1lOiAnU2F2ZScsIGV4YWN0OiB0cnVlLCBpbmNsdWRlSGlkZGVuOiB0cnVlIH0pXHJcbiAgKS50b0hhdmVDb3VudCgxKVxyXG4gIGF3YWl0IGV4cGVjdChmb250KS50b0hhdmVDb3VudCgwKVxyXG59KVxyXG5cclxudGVzdCgnZm9udCBzZWxlY3RvcnMgZ3JvdXAgYnVpbHQtaW5zIGJlZm9yZSBzeXN0ZW0gZm9udHMgYW5kIGFwcGx5IGluZGVwZW5kZW50IHByZWZlcmVuY2VzJywgYXN5bmMgKCkgPT4ge1xyXG4gIGNvbnN0IG5hdGl2ZUZvbnRzID0gYXdhaXQgcGFnZS5ldmFsdWF0ZShhc3luYyAoKSA9PiB7XHJcbiAgICBjb25zdCBzb3VyY2UgPSB3aW5kb3cgYXMgV2luZG93ICYgeyBxdWVyeUxvY2FsRm9udHM/OiAoKSA9PiBQcm9taXNlPHsgZmFtaWx5OiBzdHJpbmcgfVtdPiB9XHJcbiAgICB0cnkge1xyXG4gICAgICByZXR1cm4gKGF3YWl0IHNvdXJjZS5xdWVyeUxvY2FsRm9udHM/LigpKT8ubGVuZ3RoID8/IDBcclxuICAgIH0gY2F0Y2gge1xyXG4gICAgICByZXR1cm4gMFxyXG4gICAgfVxyXG4gIH0pXHJcbiAgZXhwZWN0KG5hdGl2ZUZvbnRzKS50b0JlR3JlYXRlclRoYW4oMClcclxuICBhd2FpdCBwYWdlLmV2YWx1YXRlKCgpID0+IHtcclxuICAgIE9iamVjdC5kZWZpbmVQcm9wZXJ0eSh3aW5kb3csICdxdWVyeUxvY2FsRm9udHMnLCB7XHJcbiAgICAgIGNvbmZpZ3VyYWJsZTogdHJ1ZSxcclxuICAgICAgdmFsdWU6IGFzeW5jICgpID0+IFtcclxuICAgICAgICB7IGZhbWlseTogJ1plZCBUZXN0IEZvbnQnIH0sXHJcbiAgICAgICAgeyBmYW1pbHk6ICdBcmlhbCcgfSxcclxuICAgICAgICB7IGZhbWlseTogJ0FyaWFsJyB9LFxyXG4gICAgICAgIHsgZmFtaWx5OiAnSW50ZXInIH1cclxuICAgICAgXVxyXG4gICAgfSlcclxuICB9KVxyXG4gIGF3YWl0IHBhZ2UuZ2V0QnlSb2xlKCdidXR0b24nLCB7IG5hbWU6ICdTZXR0aW5ncycsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBjb25zdCBtb2RhbCA9IHBhZ2UuZ2V0QnlSb2xlKCdkaWFsb2cnLCB7IG5hbWU6ICdTZXR0aW5ncycsIGV4YWN0OiB0cnVlIH0pXHJcbiAgYXdhaXQgbW9kYWwuZ2V0QnlSb2xlKCd0YWInLCB7IG5hbWU6ICdBcHBlYXJhbmNlJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGNvbnN0IHNlY3Rpb24gPSBtb2RhbC5nZXRCeVJvbGUoJ3JlZ2lvbicsIHsgbmFtZTogJ0ZvbnRzJywgZXhhY3Q6IHRydWUgfSlcclxuICBjb25zdCBpbnRlcmZhY2VGb250ID0gc2VjdGlvbi5nZXRCeVJvbGUoJ2NvbWJvYm94JywgeyBuYW1lOiAnSW50ZXJmYWNlIGZvbnQnLCBleGFjdDogdHJ1ZSB9KVxyXG4gIGF3YWl0IGludGVyZmFjZUZvbnQuY2xpY2soKVxyXG4gIGF3YWl0IGV4cGVjdChwYWdlLmdldEJ5Um9sZSgnb3B0aW9uJykpLnRvSGF2ZVRleHQoW1xyXG4gICAgJ0pldEJyYWlucyBNb25vJyxcclxuICAgICdJbnRlcicsXHJcbiAgICAnSm9hbicsXHJcbiAgICAnQXRraW5zb24gSHlwZXJsZWdpYmxlJyxcclxuICAgICdBcmlhbCcsXHJcbiAgICAnWmVkIFRlc3QgRm9udCdcclxuICBdKVxyXG4gIGF3YWl0IHBhZ2UuZ2V0QnlSb2xlKCdvcHRpb24nLCB7IG5hbWU6ICdKb2FuJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGNvbnN0IGNoYXRGb250ID0gc2VjdGlvbi5nZXRCeVJvbGUoJ2NvbWJvYm94JywgeyBuYW1lOiAnQ2hhdCBmb250JywgZXhhY3Q6IHRydWUgfSlcclxuICBhd2FpdCBjaGF0Rm9udC5maWxsKCdBdGtpbnNvbicpXHJcbiAgYXdhaXQgcGFnZS5nZXRCeVJvbGUoJ29wdGlvbicsIHsgbmFtZTogJ0F0a2luc29uIEh5cGVybGVnaWJsZScsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBhd2FpdCBzZWN0aW9uXHJcbiAgICAuZ2V0QnlSb2xlKCdjb21ib2JveCcsIHsgbmFtZTogJ0NvZGUgZm9udCcsIGV4YWN0OiB0cnVlIH0pXHJcbiAgICAuZmlsbChcIidDdXN0b20gQ29kZScsIG1vbm9zcGFjZVwiKVxyXG4gIGF3YWl0IHNlY3Rpb25cclxuICAgIC5nZXRCeVJvbGUoJ2NvbWJvYm94JywgeyBuYW1lOiAnVGVybWluYWwgZm9udCBmYW1pbHknLCBleGFjdDogdHJ1ZSB9KVxyXG4gICAgLmZpbGwoJ0NvbnNvbGFzJylcclxuICBhd2FpdCBtb2RhbC5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ1NhdmUnLCBleGFjdDogdHJ1ZSB9KS5jbGljaygpXHJcbiAgYXdhaXQgZXhwZWN0XHJcbiAgICAucG9sbCgoKSA9PlxyXG4gICAgICBwYWdlLmV2YWx1YXRlKCgpID0+IHtcclxuICAgICAgICBjb25zdCBzdHlsZSA9IGRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5zdHlsZVxyXG4gICAgICAgIHJldHVybiBbJy0tZm9udC1zYW5zJywgJy0tZm9udC1jaGF0JywgJy0tZm9udC1tb25vJ10ubWFwKChrZXkpID0+XHJcbiAgICAgICAgICBzdHlsZS5nZXRQcm9wZXJ0eVZhbHVlKGtleSlcclxuICAgICAgICApXHJcbiAgICAgIH0pXHJcbiAgICApXHJcbiAgICAudG9FcXVhbChbJ0pvYW4nLCAnQXRraW5zb24gSHlwZXJsZWdpYmxlJywgXCInQ3VzdG9tIENvZGUnLCBtb25vc3BhY2VcIl0pXHJcbiAgY29uc3Qgc2V0dGluZ3MgPSBhd2FpdCBwYWdlLmV2YWx1YXRlKFxyXG4gICAgYXN5bmMgKCkgPT4gKGF3YWl0IHdpbmRvdy5hcGkuc2V0dGluZ3MucmVxdWVzdCh7IGFjdGlvbjogJ3N0YXRlJyB9KSkuc2V0dGluZ3NcclxuICApXHJcbiAgZXhwZWN0KHNldHRpbmdzWyd0ZXJtaW5hbC5mb250RmFtaWx5J10pLnRvQmUoJ0NvbnNvbGFzJylcclxuICBhd2FpdCBwYWdlLmtleWJvYXJkLnByZXNzKCdFc2NhcGUnKVxyXG4gIGF3YWl0IGNyZWF0ZUFuZE9wZW5Qcm9qZWN0KClcclxuICBhd2FpdCByZXN0b3JlUHJvamVjdENvbnZlcnNhdGlvbihwYWdlKVxyXG4gIGNvbnN0IGVkaXRvciA9IHBhZ2UubG9jYXRvcignLmNvbnZlcnNhdGlvbi1jb21wb3NlciAudGlwdGFwJykuZmlyc3QoKVxyXG4gIGF3YWl0IGV4cGVjdChlZGl0b3IpLnRvSGF2ZUNTUygnZm9udC1mYW1pbHknLCAnXCJBdGtpbnNvbiBIeXBlcmxlZ2libGVcIicpXHJcbiAgYXdhaXQgZWRpdG9yLmZpbGwoJ1RleHQnKVxyXG4gIGF3YWl0IGVkaXRvci5wcmVzcygnRW5kJylcclxuICBhd2FpdCBlZGl0b3IucHJlc3MoJ0NvbnRyb2wrZScpXHJcbiAgYXdhaXQgZWRpdG9yLnByZXNzU2VxdWVudGlhbGx5KCdjb2RlJylcclxuICBhd2FpdCBleHBlY3QoZWRpdG9yLmxvY2F0b3IoJ2NvZGUnKSkudG9IYXZlQ1NTKCdmb250LWZhbWlseScsICdcIkN1c3RvbSBDb2RlXCIsIG1vbm9zcGFjZScpXHJcbiAgYXdhaXQgcGFnZS5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ1NlbmQnLCBleGFjdDogdHJ1ZSB9KS5jbGljaygpXHJcbiAgY29uc3QgbWVzc2FnZXMgPSBwYWdlLmdldEJ5Um9sZSgncmVnaW9uJywgeyBuYW1lOiAnQ29udmVyc2F0aW9uIG1lc3NhZ2VzJyB9KVxyXG4gIGF3YWl0IGV4cGVjdChtZXNzYWdlcy5sb2NhdG9yKCcuY2hhdC1jb250ZW50JykuZmlyc3QoKSkudG9IYXZlQ1NTKFxyXG4gICAgJ2ZvbnQtZmFtaWx5JyxcclxuICAgICdcIkF0a2luc29uIEh5cGVybGVnaWJsZVwiJ1xyXG4gIClcclxuICBhd2FpdCBleHBlY3QobWVzc2FnZXMubG9jYXRvcignY29kZScpLmZpcnN0KCkpLnRvSGF2ZUNTUyhcclxuICAgICdmb250LWZhbWlseScsXHJcbiAgICAnXCJDdXN0b20gQ29kZVwiLCBtb25vc3BhY2UnXHJcbiAgKVxyXG59KVxyXG5cclxudGVzdCgnZm9udCBzZWxlY3RvcnMgcmV0YWluIGJ1aWx0LWluIGNob2ljZXMgYW5kIG1hbnVhbCBlbnRyeSB3aGVuIGRpc2NvdmVyeSBmYWlscycsIGFzeW5jICgpID0+IHtcclxuICBhd2FpdCBwYWdlLmV2YWx1YXRlKCgpID0+XHJcbiAgICBPYmplY3QuZGVmaW5lUHJvcGVydHkod2luZG93LCAncXVlcnlMb2NhbEZvbnRzJywge1xyXG4gICAgICB2YWx1ZTogYXN5bmMgKCkgPT4ge1xyXG4gICAgICAgIHRocm93IG5ldyBFcnJvcignVW5hdmFpbGFibGUnKVxyXG4gICAgICB9XHJcbiAgICB9KVxyXG4gIClcclxuICBhd2FpdCBwYWdlLmdldEJ5Um9sZSgnYnV0dG9uJywgeyBuYW1lOiAnU2V0dGluZ3MnLCBleGFjdDogdHJ1ZSB9KS5jbGljaygpXHJcbiAgY29uc3QgbW9kYWwgPSBwYWdlLmdldEJ5Um9sZSgnZGlhbG9nJywgeyBuYW1lOiAnU2V0dGluZ3MnLCBleGFjdDogdHJ1ZSB9KVxyXG4gIGF3YWl0IG1vZGFsLmdldEJ5Um9sZSgndGFiJywgeyBuYW1lOiAnQXBwZWFyYW5jZScsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBjb25zdCBpbnB1dCA9IG1vZGFsLmdldEJ5Um9sZSgnY29tYm9ib3gnLCB7IG5hbWU6ICdJbnRlcmZhY2UgZm9udCcsIGV4YWN0OiB0cnVlIH0pXHJcbiAgYXdhaXQgaW5wdXQuY2xpY2soKVxyXG4gIGF3YWl0IGV4cGVjdChwYWdlLmdldEJ5Um9sZSgnb3B0aW9uJykpLnRvSGF2ZVRleHQoW1xyXG4gICAgJ0pldEJyYWlucyBNb25vJyxcclxuICAgICdJbnRlcicsXHJcbiAgICAnSm9hbicsXHJcbiAgICAnQXRraW5zb24gSHlwZXJsZWdpYmxlJ1xyXG4gIF0pXHJcbiAgYXdhaXQgaW5wdXQuZmlsbCgnTXkgRm9udCwgc2Fucy1zZXJpZicpXHJcbiAgYXdhaXQgbW9kYWwuZ2V0QnlSb2xlKCdidXR0b24nLCB7IG5hbWU6ICdTYXZlJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGF3YWl0IGV4cGVjdFxyXG4gICAgLnBvbGwoKCkgPT4gcGFnZS5ldmFsdWF0ZSgoKSA9PiBkb2N1bWVudC5kb2N1bWVudEVsZW1lbnQuc3R5bGUuZ2V0UHJvcGVydHlWYWx1ZSgnLS1mb250LXNhbnMnKSkpXHJcbiAgICAudG9CZSgnTXkgRm9udCwgc2Fucy1zZXJpZicpXHJcbn0pXHJcblxyXG50ZXN0KCdzZXR0aW5ncyBVSSBhbmQgSlNPTiBzaGFyZSBhIGxvY2FsIGZpbGUsIHJlY292ZXIgZnJvbSBpbnZhbGlkIGV4dGVybmFsIGVkaXRzLCBhbmQgcGVyc2lzdCBhZnRlciByZXN0YXJ0JywgYXN5bmMgKCkgPT4ge1xyXG4gIGF3YWl0IG9wZW5JbmJveE1lbnUoKVxyXG4gIGF3YWl0IHBhZ2UuZ2V0QnlSb2xlKCd0YWInLCB7IG5hbWU6ICdJbmJveCcsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKHsgYnV0dG9uOiAncmlnaHQnIH0pXHJcbiAgY29uc3Qgb3BlbmVkID0gYXBwIS53YWl0Rm9yRXZlbnQoJ3dpbmRvdycpXHJcbiAgYXdhaXQgcGFnZS5nZXRCeVJvbGUoJ21lbnVpdGVtJywgeyBuYW1lOiAnQ29weSBpbnRvIE5ldyBXaW5kb3cnLCBleGFjdDogdHJ1ZSB9KS5jbGljaygpXHJcbiAgY29uc3QgZmxvYXRpbmcgPSBhd2FpdCBvcGVuZWRcclxuICBhd2FpdCBleHBlY3QoZmxvYXRpbmcuZ2V0QnlSb2xlKCd0YWInLCB7IG5hbWU6ICdJbmJveCcsIGV4YWN0OiB0cnVlIH0pKS50b0JlVmlzaWJsZSgpXHJcbiAgYXdhaXQgcGFnZS5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ1NldHRpbmdzJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGNvbnN0IG1vZGFsID0gcGFnZS5nZXRCeVJvbGUoJ2RpYWxvZycsIHsgbmFtZTogJ1NldHRpbmdzJywgZXhhY3Q6IHRydWUgfSlcclxuICBhd2FpdCBtb2RhbC5nZXRCeVJvbGUoJ3RleHRib3gnLCB7IG5hbWU6ICdTZWFyY2ggc2V0dGluZ3MnIH0pLmZpbGwoJ1VJIGZvbnQgc2l6ZScpXHJcbiAgYXdhaXQgbW9kYWwuZ2V0QnlSb2xlKCd0ZXh0Ym94JywgeyBuYW1lOiAnVUkgZm9udCBzaXplJywgZXhhY3Q6IHRydWUgfSkuZmlsbCgnMTgnKVxyXG4gIGF3YWl0IG1vZGFsLmdldEJ5Um9sZSgnYnV0dG9uJywgeyBuYW1lOiAnU2F2ZScsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBhd2FpdCBleHBlY3QucG9sbCgoKSA9PiBwYWdlLmV2YWx1YXRlKCgpID0+IGRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5zdHlsZS5mb250U2l6ZSkpLnRvQmUoJzE4cHgnKVxyXG4gIGNvbnN0IHNldHRpbmdzUGF0aCA9IGF3YWl0IHBhZ2UuZXZhbHVhdGUoXHJcbiAgICBhc3luYyAoKSA9PiAoYXdhaXQgd2luZG93LmFwaS5zZXR0aW5ncy5yZXF1ZXN0KHsgYWN0aW9uOiAnc3RhdGUnIH0pKS5wYXRoXHJcbiAgKVxyXG4gIGNvbnN0IGRvY3VtZW50ID0gSlNPTi5wYXJzZShhd2FpdCByZWFkRmlsZShzZXR0aW5nc1BhdGgsICd1dGY4JykpXHJcbiAgZXhwZWN0KGRvY3VtZW50WydhcHBlYXJhbmNlLmZvbnRTaXplJ10pLnRvQmUoMTgpXHJcbiAgZXhwZWN0KGRvY3VtZW50LnByb3ZpZGVycy5jb2RleC5tb2RlbCkudG9CZSgnZmFrZS1tb2RlbCcpXHJcbiAgZXhwZWN0KGRvY3VtZW50LmNyZWRlbnRpYWwpLnRvQmVVbmRlZmluZWQoKVxyXG4gIGF3YWl0IGZsb2F0aW5nLnJlbG9hZCgpXHJcbiAgYXdhaXQgZXhwZWN0XHJcbiAgICAucG9sbCgoKSA9PiBmbG9hdGluZy5ldmFsdWF0ZSgoKSA9PiBkb2N1bWVudC5kb2N1bWVudEVsZW1lbnQuc3R5bGUuZm9udFNpemUpKVxyXG4gICAgLnRvQmUoJzE4cHgnKVxyXG4gIGF3YWl0IG1vZGFsLmdldEJ5Um9sZSgndGFiJywgeyBuYW1lOiAnQWR2YW5jZWQnLCBleGFjdDogdHJ1ZSB9KS5jbGljaygpXHJcbiAgY29uc3QganNvbiA9IG1vZGFsLmdldEJ5Um9sZSgndGV4dGJveCcsIHsgbmFtZTogJ1NldHRpbmdzIEpTT04nIH0pXHJcbiAgZG9jdW1lbnRbJ2FwcGVhcmFuY2UuZm9udFNpemUnXSA9IDIwXHJcbiAgZG9jdW1lbnRbJ3NpZGViYXIuZ3JvdXBCeVByb2plY3QnXSA9IGZhbHNlXHJcbiAgYXdhaXQganNvbi5maWxsKEpTT04uc3RyaW5naWZ5KGRvY3VtZW50LCBudWxsLCAyKSlcclxuICBhd2FpdCBtb2RhbC5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ1NhdmUgSlNPTicsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBhd2FpdCBleHBlY3QucG9sbCgoKSA9PiBwYWdlLmV2YWx1YXRlKCgpID0+IGRvY3VtZW50LmRvY3VtZW50RWxlbWVudC5zdHlsZS5mb250U2l6ZSkpLnRvQmUoJzIwcHgnKVxyXG4gIGF3YWl0IGV4cGVjdFxyXG4gICAgLnBvbGwoKCkgPT4gZmxvYXRpbmcuZXZhbHVhdGUoKCkgPT4gZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LnN0eWxlLmZvbnRTaXplKSlcclxuICAgIC50b0JlKCcyMHB4JylcclxuICBjb25zdCB1bnNhdmVkSnNvbiA9IEpTT04uc3RyaW5naWZ5KHsgLi4uZG9jdW1lbnQsICd0ZXJtaW5hbC5mb250U2l6ZSc6IDIyIH0pXHJcbiAgYXdhaXQganNvbi5maWxsKHVuc2F2ZWRKc29uKVxyXG4gIGF3YWl0IG1vZGFsLmdldEJ5Um9sZSgndGFiJywgeyBuYW1lOiAnR2VuZXJhbCcsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBhd2FpdCBtb2RhbC5nZXRCeVJvbGUoJ3RhYicsIHsgbmFtZTogJ0FkdmFuY2VkJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGF3YWl0IGV4cGVjdChqc29uKS50b0hhdmVWYWx1ZSh1bnNhdmVkSnNvbilcclxuICBhd2FpdCB3cml0ZUZpbGUoc2V0dGluZ3NQYXRoLCAne2Jyb2tlbicpXHJcbiAgYXdhaXQgZXhwZWN0KG1vZGFsLmdldEJ5Um9sZSgnYWxlcnQnKS5maXJzdCgpKS50b0NvbnRhaW5UZXh0KCdJbnZhbGlkIHNldHRpbmdzIEpTT04nKVxyXG4gIGF3YWl0IGV4cGVjdC5wb2xsKCgpID0+IHBhZ2UuZXZhbHVhdGUoKCkgPT4gZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LnN0eWxlLmZvbnRTaXplKSkudG9CZSgnMjBweCcpXHJcbiAgZG9jdW1lbnRbJ2FwcGVhcmFuY2UuZm9udFNpemUnXSA9IDE5XHJcbiAgZG9jdW1lbnRbJ3JlbW92ZWQuc2V0dGluZyddID0gJ2tlcHQnXHJcbiAgYXdhaXQgd3JpdGVGaWxlKHNldHRpbmdzUGF0aCwgSlNPTi5zdHJpbmdpZnkoZG9jdW1lbnQpKVxyXG4gIGF3YWl0IGV4cGVjdC5wb2xsKCgpID0+IHBhZ2UuZXZhbHVhdGUoKCkgPT4gZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LnN0eWxlLmZvbnRTaXplKSkudG9CZSgnMTlweCcpXHJcbiAgYXdhaXQgZXhwZWN0XHJcbiAgICAucG9sbCgoKSA9PiBmbG9hdGluZy5ldmFsdWF0ZSgoKSA9PiBkb2N1bWVudC5kb2N1bWVudEVsZW1lbnQuc3R5bGUuZm9udFNpemUpKVxyXG4gICAgLnRvQmUoJzE5cHgnKVxyXG4gIGF3YWl0IGV4cGVjdChtb2RhbC5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ1NhdmUgSlNPTicsIGV4YWN0OiB0cnVlIH0pKS50b0JlRGlzYWJsZWQoKVxyXG4gIGF3YWl0IG1vZGFsLmdldEJ5Um9sZSgnYnV0dG9uJywgeyBuYW1lOiAnUmVsb2FkIEpTT04nLCBleGFjdDogdHJ1ZSB9KS5jbGljaygpXHJcbiAgYXdhaXQgZXhwZWN0KGpzb24pLnRvSGF2ZVZhbHVlKEpTT04uc3RyaW5naWZ5KGRvY3VtZW50KSlcclxuICBhd2FpdCBleHBlY3QobW9kYWwuZ2V0QnlUZXh0KCdOb3QgdXNlZCBieSB0aGlzIHZlcnNpb246IHJlbW92ZWQuc2V0dGluZycpKS50b0JlVmlzaWJsZSgpXHJcbiAgYXdhaXQgbW9kYWwuZ2V0QnlSb2xlKCd0ZXh0Ym94JywgeyBuYW1lOiAnU2VhcmNoIHNldHRpbmdzJyB9KS5maWxsKCdVSSBmb250IHNpemUnKVxyXG4gIGF3YWl0IG1vZGFsLmdldEJ5Um9sZSgnYnV0dG9uJywgeyBuYW1lOiAnUmVzZXQgdG8gZGVmYXVsdCcsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBhd2FpdCBtb2RhbC5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ1NhdmUnLCBleGFjdDogdHJ1ZSB9KS5jbGljaygpXHJcbiAgYXdhaXQgZXhwZWN0LnBvbGwoKCkgPT4gcGFnZS5ldmFsdWF0ZSgoKSA9PiBkb2N1bWVudC5kb2N1bWVudEVsZW1lbnQuc3R5bGUuZm9udFNpemUpKS50b0JlKCcxNnB4JylcclxuICBleHBlY3QoSlNPTi5wYXJzZShhd2FpdCByZWFkRmlsZShzZXR0aW5nc1BhdGgsICd1dGY4JykpWydyZW1vdmVkLnNldHRpbmcnXSkudG9CZSgna2VwdCcpXHJcbiAgYXdhaXQgY2xvc2VBcHAoKVxyXG4gIGF3YWl0IGxhdW5jaEFwcCgpXHJcbiAgYXdhaXQgZXhwZWN0LnBvbGwoKCkgPT4gcGFnZS5ldmFsdWF0ZSgoKSA9PiBkb2N1bWVudC5kb2N1bWVudEVsZW1lbnQuc3R5bGUuZm9udFNpemUpKS50b0JlKCcxNnB4JylcclxuICBjb25zdCByZXN0b3JlZCA9IGF3YWl0IHBhZ2UuZXZhbHVhdGUoXHJcbiAgICBhc3luYyAoKSA9PiAoYXdhaXQgd2luZG93LmFwaS5zZXR0aW5ncy5yZXF1ZXN0KHsgYWN0aW9uOiAnc3RhdGUnIH0pKS5zZXR0aW5nc1xyXG4gIClcclxuICBleHBlY3QocmVzdG9yZWRbJ3NpZGViYXIuZ3JvdXBCeVByb2plY3QnXSkudG9CZShmYWxzZSlcclxufSlcclxuXHJcbnRlc3QoJ3ByZWZlcmVuY2VzIHNoYXJlIGEgc2F2ZSBidXR0b24gYW5kIGNvbmZpcm0gdW5zYXZlZCBjaGFuZ2VzIG9uIGNsb3NlJywgYXN5bmMgKCkgPT4ge1xyXG4gIGF3YWl0IHBhZ2UuZ2V0QnlSb2xlKCdidXR0b24nLCB7IG5hbWU6ICdTZXR0aW5ncycsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBjb25zdCBtb2RhbCA9IHBhZ2UuZ2V0QnlSb2xlKCdkaWFsb2cnLCB7IG5hbWU6ICdTZXR0aW5ncycsIGV4YWN0OiB0cnVlIH0pXHJcbiAgY29uc3Qgc2VhcmNoID0gbW9kYWwuZ2V0QnlSb2xlKCd0ZXh0Ym94JywgeyBuYW1lOiAnU2VhcmNoIHNldHRpbmdzJyB9KVxyXG4gIGF3YWl0IHNlYXJjaC5maWxsKCdVSSBmb250IHNpemUnKVxyXG4gIGF3YWl0IG1vZGFsLmdldEJ5Um9sZSgndGV4dGJveCcsIHsgbmFtZTogJ1VJIGZvbnQgc2l6ZScsIGV4YWN0OiB0cnVlIH0pLmZpbGwoJzE4JylcclxuICBhd2FpdCBzZWFyY2guZmlsbCgnVGVybWluYWwgZm9udCBzaXplJylcclxuICBhd2FpdCBtb2RhbC5nZXRCeVJvbGUoJ3RleHRib3gnLCB7IG5hbWU6ICdUZXJtaW5hbCBmb250IHNpemUnLCBleGFjdDogdHJ1ZSB9KS5maWxsKCcyMCcpXHJcbiAgYXdhaXQgc2VhcmNoLmZpbGwoJ1VJIGZvbnQgc2l6ZScpXHJcbiAgYXdhaXQgZXhwZWN0KG1vZGFsLmdldEJ5Um9sZSgndGV4dGJveCcsIHsgbmFtZTogJ1VJIGZvbnQgc2l6ZScsIGV4YWN0OiB0cnVlIH0pKS50b0hhdmVWYWx1ZSgnMTgnKVxyXG4gIGF3YWl0IGV4cGVjdC5wb2xsKCgpID0+IHBhZ2UuZXZhbHVhdGUoKCkgPT4gZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LnN0eWxlLmZvbnRTaXplKSkudG9CZSgnMTZweCcpXHJcbiAgYXdhaXQgZXhwZWN0KG1vZGFsLmdldEJ5Um9sZSgnYnV0dG9uJywgeyBuYW1lOiAnU2F2ZScsIGV4YWN0OiB0cnVlIH0pKS50b0hhdmVDb3VudCgxKVxyXG4gIGF3YWl0IHBhZ2Uua2V5Ym9hcmQucHJlc3MoJ0VzY2FwZScpXHJcbiAgY29uc3QgY29uZmlybWF0aW9uID0gcGFnZS5nZXRCeVJvbGUoJ2RpYWxvZycsIHsgbmFtZTogJ1Vuc2F2ZWQgc2V0dGluZ3MnLCBleGFjdDogdHJ1ZSB9KVxyXG4gIGF3YWl0IGNvbmZpcm1hdGlvbi5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ0NhbmNlbCcsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBhd2FpdCBleHBlY3QobW9kYWwpLnRvQmVWaXNpYmxlKClcclxuICBhd2FpdCBleHBlY3QobW9kYWwuZ2V0QnlSb2xlKCd0ZXh0Ym94JywgeyBuYW1lOiAnVUkgZm9udCBzaXplJywgZXhhY3Q6IHRydWUgfSkpLnRvSGF2ZVZhbHVlKCcxOCcpXHJcbiAgYXdhaXQgcGFnZS5rZXlib2FyZC5wcmVzcygnRXNjYXBlJylcclxuICBhd2FpdCBjb25maXJtYXRpb24uZ2V0QnlSb2xlKCdidXR0b24nLCB7IG5hbWU6ICdTYXZlJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGF3YWl0IGV4cGVjdChtb2RhbCkubm90LnRvQmVWaXNpYmxlKClcclxuICBjb25zdCBzYXZlZCA9IGF3YWl0IHBhZ2UuZXZhbHVhdGUoXHJcbiAgICBhc3luYyAoKSA9PiAoYXdhaXQgd2luZG93LmFwaS5zZXR0aW5ncy5yZXF1ZXN0KHsgYWN0aW9uOiAnc3RhdGUnIH0pKS5zZXR0aW5nc1xyXG4gIClcclxuICBleHBlY3Qoc2F2ZWRbJ2FwcGVhcmFuY2UuZm9udFNpemUnXSkudG9CZSgxOClcclxuICBleHBlY3Qoc2F2ZWRbJ3Rlcm1pbmFsLmZvbnRTaXplJ10pLnRvQmUoMjApXHJcbiAgYXdhaXQgcGFnZS5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ1NldHRpbmdzJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGF3YWl0IHNlYXJjaC5maWxsKCdVSSBmb250IHNpemUnKVxyXG4gIGF3YWl0IG1vZGFsLmdldEJ5Um9sZSgndGV4dGJveCcsIHsgbmFtZTogJ1VJIGZvbnQgc2l6ZScsIGV4YWN0OiB0cnVlIH0pLmZpbGwoJzE5JylcclxuICBhd2FpdCBwYWdlLmtleWJvYXJkLnByZXNzKCdFc2NhcGUnKVxyXG4gIGF3YWl0IGNvbmZpcm1hdGlvbi5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ0Rpc2NhcmQnLCBleGFjdDogdHJ1ZSB9KS5jbGljaygpXHJcbiAgYXdhaXQgZXhwZWN0KG1vZGFsKS5ub3QudG9CZVZpc2libGUoKVxyXG4gIGF3YWl0IGV4cGVjdC5wb2xsKCgpID0+IHBhZ2UuZXZhbHVhdGUoKCkgPT4gZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LnN0eWxlLmZvbnRTaXplKSkudG9CZSgnMThweCcpXHJcbiAgYXdhaXQgcGFnZS5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ1NldHRpbmdzJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGF3YWl0IHNlYXJjaC5maWxsKCdVSSBmb250IHNpemUnKVxyXG4gIGF3YWl0IG1vZGFsLmdldEJ5Um9sZSgndGV4dGJveCcsIHsgbmFtZTogJ1VJIGZvbnQgc2l6ZScsIGV4YWN0OiB0cnVlIH0pLmZpbGwoJzIxJylcclxuICBjb25zdCBwYXRoID0gYXdhaXQgcGFnZS5ldmFsdWF0ZShcclxuICAgIGFzeW5jICgpID0+IChhd2FpdCB3aW5kb3cuYXBpLnNldHRpbmdzLnJlcXVlc3QoeyBhY3Rpb246ICdzdGF0ZScgfSkpLnBhdGhcclxuICApXHJcbiAgYXdhaXQgd3JpdGVGaWxlKHBhdGgsICd7YnJva2VuJylcclxuICBhd2FpdCBleHBlY3QobW9kYWwuZ2V0QnlSb2xlKCdhbGVydCcpLmZpcnN0KCkpLnRvQ29udGFpblRleHQoJ0ludmFsaWQgc2V0dGluZ3MgSlNPTicpXHJcbiAgYXdhaXQgcGFnZS5rZXlib2FyZC5wcmVzcygnRXNjYXBlJylcclxuICBhd2FpdCBjb25maXJtYXRpb24uZ2V0QnlSb2xlKCdidXR0b24nLCB7IG5hbWU6ICdTYXZlJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGF3YWl0IGV4cGVjdChjb25maXJtYXRpb24uZ2V0QnlSb2xlKCdhbGVydCcpKS50b0JlVmlzaWJsZSgpXHJcbiAgYXdhaXQgZXhwZWN0KGNvbmZpcm1hdGlvbi5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ1NhdmUnLCBleGFjdDogdHJ1ZSB9KSkudG9CZUVuYWJsZWQoKVxyXG4gIGF3YWl0IGV4cGVjdChtb2RhbCkudG9CZVZpc2libGUoKVxyXG4gIGF3YWl0IGV4cGVjdC5wb2xsKCgpID0+IHBhZ2UuZXZhbHVhdGUoKCkgPT4gZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LnN0eWxlLmZvbnRTaXplKSkudG9CZSgnMThweCcpXHJcbn0pXHJcblxyXG50ZXN0KCdwcm92aWRlciBzZXR0aW5ncyBzaG93IHJlbWFpbmluZyBxdW90YSwga2VlcCBkcmFmdHMgYmV0d2VlbiBwcm92aWRlcnMsIGFuZCBleHBvc2UgcmVhZGFibGUgY29udHJvbHMnLCBhc3luYyAoKSA9PiB7XHJcbiAgYXdhaXQgYXBwIS5ldmFsdWF0ZSgoeyBCcm93c2VyV2luZG93IH0pID0+IEJyb3dzZXJXaW5kb3cuZ2V0QWxsV2luZG93cygpWzBdLnNldFNpemUoMTEwMCwgMTA1MCkpXHJcbiAgYXdhaXQgcGFnZS5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ1NldHRpbmdzJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGNvbnN0IG1vZGFsID0gcGFnZS5nZXRCeVJvbGUoJ2RpYWxvZycsIHsgbmFtZTogJ1NldHRpbmdzJywgZXhhY3Q6IHRydWUgfSlcclxuICBhd2FpdCBtb2RhbC5nZXRCeVJvbGUoJ3RhYicsIHsgbmFtZTogJ1Byb3ZpZGVycycsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBhd2FpdCBleHBlY3QoXHJcbiAgICBtb2RhbC5nZXRCeVJvbGUoJ3Byb2dyZXNzYmFyJywgeyBuYW1lOiAnNWggbGltaXQgcmVtYWluaW5nIGFsbG93YW5jZScgfSlcclxuICApLnRvSGF2ZUF0dHJpYnV0ZSgnYXJpYS12YWx1ZW5vdycsICc4NicpXHJcbiAgYXdhaXQgZXhwZWN0KFxyXG4gICAgbW9kYWwuZ2V0QnlSb2xlKCdwcm9ncmVzc2JhcicsIHsgbmFtZTogJ1dlZWtseSBsaW1pdCByZW1haW5pbmcgYWxsb3dhbmNlJyB9KVxyXG4gICkudG9IYXZlQXR0cmlidXRlKCdhcmlhLXZhbHVlbm93JywgJzk4JylcclxuICBhd2FpdCBleHBlY3QobW9kYWwuZ2V0QnlUZXh0KC9eVXBkYXRlZCAvKS5maXJzdCgpKS50b0JlVmlzaWJsZSgpXHJcbiAgYXdhaXQgZXhwZWN0KG1vZGFsLmdldEJ5Um9sZSgnYnV0dG9uJywgeyBuYW1lOiAnU2F2ZSBzZXR0aW5ncycsIGV4YWN0OiB0cnVlIH0pKS50b0JlRGlzYWJsZWQoKVxyXG4gIGF3YWl0IG1vZGFsXHJcbiAgICAuZ2V0QnlSb2xlKCd0YWJwYW5lbCcsIHsgbmFtZTogJ0NvZGV4JywgZXhhY3Q6IHRydWUgfSlcclxuICAgIC5nZXRCeVRleHQoJ0Nvbm5lY3Rpb24gc2V0dGluZ3MnLCB7IGV4YWN0OiB0cnVlIH0pXHJcbiAgICAuY2xpY2soKVxyXG4gIGNvbnN0IGhvbWUgPSBtb2RhbC5nZXRCeVJvbGUoJ3RleHRib3gnLCB7IG5hbWU6ICdDb2RleCBob21lJywgZXhhY3Q6IHRydWUgfSlcclxuICBhd2FpdCBob21lLmZpbGwoJ3Vuc2F2ZWQtaG9tZScpXHJcbiAgYXdhaXQgbW9kYWwuZ2V0QnlSb2xlKCd0YWInLCB7IG5hbWU6ICdPcGVuQ29kZScsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBhd2FpdCBleHBlY3QobW9kYWwuZ2V0QnlSb2xlKCdwcm9ncmVzc2JhcicpKS50b0hhdmVDb3VudCgwKVxyXG4gIGF3YWl0IGV4cGVjdChtb2RhbC5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ1N0YXJ0IC8gY29ubmVjdCcsIGV4YWN0OiB0cnVlIH0pKS50b0JlRGlzYWJsZWQoKVxyXG4gIGF3YWl0IG1vZGFsLmdldEJ5Um9sZSgndGFiJywgeyBuYW1lOiAnQ29kZXgnLCBleGFjdDogdHJ1ZSB9KS5jbGljaygpXHJcbiAgYXdhaXQgZXhwZWN0KGhvbWUpLnRvSGF2ZVZhbHVlKCd1bnNhdmVkLWhvbWUnKVxyXG4gIGF3YWl0IGhvbWUuZmlsbCgnJylcclxuICBjb25zdCBjb2xvcnMgPSBhd2FpdCBob21lLmV2YWx1YXRlKChub2RlKSA9PiAoe1xyXG4gICAgaW5wdXQ6IGdldENvbXB1dGVkU3R5bGUobm9kZSkuYmFja2dyb3VuZENvbG9yLFxyXG4gICAgY2FyZDogZ2V0Q29tcHV0ZWRTdHlsZShub2RlLmNsb3Nlc3QoJy5wcm92aWRlci1zZXR0aW5ncycpISkuYmFja2dyb3VuZENvbG9yLFxyXG4gICAgYm9yZGVyOiBnZXRDb21wdXRlZFN0eWxlKG5vZGUpLmJvcmRlclRvcFdpZHRoXHJcbiAgfSkpXHJcbiAgZXhwZWN0KGNvbG9ycy5pbnB1dCkubm90LnRvQmUoY29sb3JzLmNhcmQpXHJcbiAgZXhwZWN0KHBhcnNlRmxvYXQoY29sb3JzLmJvcmRlcikpLnRvQmVHcmVhdGVyVGhhbigwKVxyXG4gIGF3YWl0IG1vZGFsXHJcbiAgICAuZ2V0QnlSb2xlKCd0YWJwYW5lbCcsIHsgbmFtZTogJ0NvZGV4JywgZXhhY3Q6IHRydWUgfSlcclxuICAgIC5nZXRCeVRleHQoJ0Nvbm5lY3Rpb24gc2V0dGluZ3MnLCB7IGV4YWN0OiB0cnVlIH0pXHJcbiAgICAuY2xpY2soKVxyXG4gIGF3YWl0IG1rZGlyKGpvaW4ocHJvY2Vzcy5jd2QoKSwgJ291dHB1dCcsICdwbGF5d3JpZ2h0JyksIHsgcmVjdXJzaXZlOiB0cnVlIH0pXHJcbiAgYXdhaXQgcGFnZS5zY3JlZW5zaG90KHtcclxuICAgIHBhdGg6IGpvaW4ocHJvY2Vzcy5jd2QoKSwgJ291dHB1dCcsICdwbGF5d3JpZ2h0JywgJ3Byb3ZpZGVyLXNldHRpbmdzLnBuZycpXHJcbiAgfSlcclxufSlcclxuXHJcbnRlc3QoJ3Vuc2F2ZWQgcHJvdmlkZXIgZWRpdHMgc3Vydml2ZSBhIHNlYXJjaCB0aGF0IGxlYXZlcyBldmVyeSBjYXRlZ29yeSByZWFjaGFibGUnLCBhc3luYyAoKSA9PiB7XHJcbiAgYXdhaXQgcGFnZS5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ1NldHRpbmdzJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGNvbnN0IG1vZGFsID0gcGFnZS5nZXRCeVJvbGUoJ2RpYWxvZycsIHsgbmFtZTogJ1NldHRpbmdzJywgZXhhY3Q6IHRydWUgfSlcclxuICBjb25zdCBzZWFyY2ggPSBtb2RhbC5nZXRCeVJvbGUoJ3RleHRib3gnLCB7IG5hbWU6ICdTZWFyY2ggc2V0dGluZ3MnIH0pXHJcbiAgY29uc3QgY29kZXggPSBtb2RhbC5nZXRCeVJvbGUoJ3RhYnBhbmVsJywgeyBuYW1lOiAnQ29kZXgnLCBleGFjdDogdHJ1ZSB9KVxyXG4gIGNvbnN0IGV4ZWN1dGFibGUgPSBjb2RleC5nZXRCeUxhYmVsKCdFeGVjdXRhYmxlIHBhdGgnKVxyXG4gIGF3YWl0IG1vZGFsLmdldEJ5Um9sZSgndGFiJywgeyBuYW1lOiAnUHJvdmlkZXJzJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGF3YWl0IGNvZGV4LmdldEJ5VGV4dCgnQ29ubmVjdGlvbiBzZXR0aW5ncycsIHsgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGF3YWl0IGV4ZWN1dGFibGUuZmlsbCgndW5zYXZlZC1jb2RleCcpXHJcbiAgZm9yIChjb25zdCBuYW1lIG9mIFsnR2VuZXJhbCcsICdBcHBlYXJhbmNlJywgJ1Rlcm1pbmFsJywgJ1Byb3ZpZGVycyddKSB7XHJcbiAgICBhd2FpdCBtb2RhbC5nZXRCeVJvbGUoJ3RhYicsIHsgbmFtZSwgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIH1cclxuICBhd2FpdCBleHBlY3QoZXhlY3V0YWJsZSkudG9IYXZlVmFsdWUoJ3Vuc2F2ZWQtY29kZXgnKVxyXG4gIGF3YWl0IHNlYXJjaC5maWxsKCdVSSBmb250IHNpemUnKVxyXG4gIGF3YWl0IGV4cGVjdChleGVjdXRhYmxlKS50b0hhdmVDb3VudCgwKVxyXG4gIGF3YWl0IHNlYXJjaC5wcmVzcygnVGFiJylcclxuICBhd2FpdCBleHBlY3QobW9kYWwuZ2V0QnlSb2xlKCd0YWInLCB7IG5hbWU6ICdHZW5lcmFsJywgZXhhY3Q6IHRydWUgfSkpLnRvQmVGb2N1c2VkKClcclxuICBhd2FpdCBtb2RhbC5nZXRCeVJvbGUoJ3RhYicsIHsgbmFtZTogJ0FnZW50cycsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBhd2FpdCBleHBlY3Qoc2VhcmNoKS50b0hhdmVWYWx1ZSgnJylcclxuICBhd2FpdCBtb2RhbC5nZXRCeVJvbGUoJ3RhYicsIHsgbmFtZTogJ1Byb3ZpZGVycycsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBhd2FpdCBleHBlY3QoZXhlY3V0YWJsZSkudG9IYXZlVmFsdWUoJ3Vuc2F2ZWQtY29kZXgnKVxyXG59KVxyXG5cclxudGVzdCgncmVjb21tZW5kZWQgbW9kZWxzIGFyZSBvZmZlcmVkIG9uY2UgZm9yIGNvbm5lY3RlZCBwcm92aWRlcnMgYW5kIGZpbGwgb25seSBlbXB0eSBzdGVwcycsIGFzeW5jICgpID0+IHtcclxuICBjb25zdCBtYW51YWwgPSB7IHByb3ZpZGVySWQ6ICdjb2RleCcsIG1vZGVsSWQ6ICd0ZXh0LW1vZGVsJywgZWZmb3J0OiBudWxsIH0gYXMgY29uc3RcclxuICBhd2FpdCBwYWdlLmV2YWx1YXRlKFxyXG4gICAgKHJldmlldykgPT5cclxuICAgICAgd2luZG93LmFwaS5zZXR0aW5ncy5yZXF1ZXN0KHtcclxuICAgICAgICBhY3Rpb246ICdwYXRjaCcsXHJcbiAgICAgICAgcGF0Y2g6IHsgJ21vZGVscy5yZWNvbW1lbmRhdGlvbktleSc6IG51bGwsICdyZXZpZXcudGFyZ2V0JzogcmV2aWV3IH1cclxuICAgICAgfSksXHJcbiAgICBtYW51YWxcclxuICApXHJcbiAgY29uc3QgZGlhbG9nID0gcGFnZS5nZXRCeVJvbGUoJ2RpYWxvZycsIHsgbmFtZTogJ1JlY29tbWVuZGVkIG1vZGVscycsIGV4YWN0OiB0cnVlIH0pXHJcbiAgYXdhaXQgZXhwZWN0KGRpYWxvZykudG9CZVZpc2libGUoeyB0aW1lb3V0OiAyMF8wMDAgfSlcclxuICBjb25zdCByb3dzID0gZGlhbG9nLmdldEJ5Um9sZSgnbGlzdCcsIHsgbmFtZTogJ1JlY29tbWVuZGVkIG1vZGVscycgfSkuZ2V0QnlSb2xlKCdsaXN0aXRlbScpXHJcbiAgYXdhaXQgZXhwZWN0KHJvd3MpLnRvSGF2ZUNvdW50KDkpXHJcbiAgYXdhaXQgZXhwZWN0KHJvd3MuZmlsdGVyKHsgaGFzVGV4dDogJ0ltcGxlbWVudGF0aW9uIG1vZGVsJyB9KSkudG9Db250YWluVGV4dChcclxuICAgICdGYWtlIE1vZGVsIMK3IENvZGV4IMK3IGhpZ2ggZWZmb3J0J1xyXG4gIClcclxuICBhd2FpdCBleHBlY3Qocm93cy5maWx0ZXIoeyBoYXNUZXh0OiAnUmV2aWV3IG1vZGVsJyB9KSkudG9IYXZlQ291bnQoMClcclxuICBhd2FpdCBkaWFsb2cuZ2V0QnlSb2xlKCdidXR0b24nLCB7IG5hbWU6ICdBcHBseScsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBhd2FpdCBleHBlY3QoZGlhbG9nKS5ub3QudG9CZVZpc2libGUoKVxyXG4gIGNvbnN0IHsgc2V0dGluZ3MgfSA9IGF3YWl0IHBhZ2UuZXZhbHVhdGUoKCkgPT4gd2luZG93LmFwaS5zZXR0aW5ncy5yZXF1ZXN0KHsgYWN0aW9uOiAnc3RhdGUnIH0pKVxyXG4gIGV4cGVjdChzZXR0aW5nc1snaW1wbGVtZW50YXRpb24udGFyZ2V0J10pLnRvRXF1YWwoe1xyXG4gICAgcHJvdmlkZXJJZDogJ2NvZGV4JyxcclxuICAgIG1vZGVsSWQ6ICdmYWtlLW1vZGVsJyxcclxuICAgIGVmZm9ydDogJ2hpZ2gnXHJcbiAgfSlcclxuICBleHBlY3Qoc2V0dGluZ3NbJ2dpdC5jb21taXRNZXNzYWdlVGFyZ2V0J10/LmVmZm9ydCkudG9CZSgnbG93JylcclxuICBleHBlY3Qoc2V0dGluZ3NbJ3Jldmlldy50YXJnZXQnXSkudG9FcXVhbChtYW51YWwpXHJcbiAgZXhwZWN0KHNldHRpbmdzWydtb2RlbHMucmVjb21tZW5kYXRpb25LZXknXSkudG9CZSgnY29kZXg6dW5rbm93bicpXHJcblxyXG4gIGF3YWl0IHBhZ2UuZ2V0QnlSb2xlKCdidXR0b24nLCB7IG5hbWU6ICdTZXR0aW5ncycsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBjb25zdCBtb2RhbCA9IHBhZ2UuZ2V0QnlSb2xlKCdkaWFsb2cnLCB7IG5hbWU6ICdTZXR0aW5ncycsIGV4YWN0OiB0cnVlIH0pXHJcbiAgYXdhaXQgbW9kYWwuZ2V0QnlSb2xlKCd0YWInLCB7IG5hbWU6ICdBZ2VudHMnLCBleGFjdDogdHJ1ZSB9KS5jbGljaygpXHJcbiAgYXdhaXQgbW9kYWwuZ2V0QnlSb2xlKCdidXR0b24nLCB7IG5hbWU6ICdVc2UgcmVjb21tZW5kZWQgbW9kZWxzJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGF3YWl0IGV4cGVjdChkaWFsb2cuZ2V0QnlUZXh0KC9FdmVyeSBzdGVwIGFscmVhZHkgaGFzIGEgbW9kZWwvKSkudG9CZVZpc2libGUoKVxyXG4gIGF3YWl0IGV4cGVjdChkaWFsb2cuZ2V0QnlSb2xlKCdidXR0b24nLCB7IG5hbWU6ICdBcHBseScsIGV4YWN0OiB0cnVlIH0pKS50b0JlRGlzYWJsZWQoKVxyXG59KVxyXG5cclxudGVzdCgnZXZlcnkgcHJvdmlkZXIgY2FyZCBvcGVucyBpdHMgY29ubmVjdGlvbiBzZXR0aW5ncyB3aXRob3V0IGxvZ2dpbmcgYW4gYXBwIGVycm9yJywgYXN5bmMgKCkgPT4ge1xyXG4gIGNvbnN0IGFwcEVycm9ycyA9IGFzeW5jICgpOiBQcm9taXNlPG51bWJlcj4gPT5cclxuICAgIChhd2FpdCBwYWdlLmV2YWx1YXRlKCgpID0+IHdpbmRvdy5hcGkuZGlhZ25vc3RpY3MucmVxdWVzdCh7IGFjdGlvbjogJ3N0YXRlJyB9KSkpLnJlcG9ydHNcclxuICAgICAgLmZpbHRlcigoeyB0cmlnZ2VyIH0pID0+IHRyaWdnZXIgPT09ICdhcHAtZXJyb3InKVxyXG4gICAgICAucmVkdWNlKCh0b3RhbCwgeyBvY2N1cnJlbmNlcyB9KSA9PiB0b3RhbCArIG9jY3VycmVuY2VzLCAwKVxyXG4gIGNvbnN0IGJlZm9yZSA9IGF3YWl0IGFwcEVycm9ycygpXHJcbiAgYXdhaXQgcGFnZS5nZXRCeVJvbGUoJ2J1dHRvbicsIHsgbmFtZTogJ1NldHRpbmdzJywgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gIGNvbnN0IG1vZGFsID0gcGFnZS5nZXRCeVJvbGUoJ2RpYWxvZycsIHsgbmFtZTogJ1NldHRpbmdzJywgZXhhY3Q6IHRydWUgfSlcclxuICBhd2FpdCBtb2RhbC5nZXRCeVJvbGUoJ3RhYicsIHsgbmFtZTogJ1Byb3ZpZGVycycsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBmb3IgKGNvbnN0IG5hbWUgb2YgT2JqZWN0LnZhbHVlcyhwcm92aWRlck5hbWVzKSkge1xyXG4gICAgYXdhaXQgbW9kYWwuZ2V0QnlSb2xlKCd0YWInLCB7IG5hbWUsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICAgIGNvbnN0IHBhbmVsID0gbW9kYWwuZ2V0QnlSb2xlKCd0YWJwYW5lbCcsIHsgbmFtZSwgZXhhY3Q6IHRydWUgfSlcclxuICAgIGF3YWl0IHBhbmVsLmdldEJ5VGV4dCgnQ29ubmVjdGlvbiBzZXR0aW5ncycsIHsgZXhhY3Q6IHRydWUgfSkuY2xpY2soKVxyXG4gICAgYXdhaXQgZXhwZWN0KHBhbmVsLmdldEJ5Um9sZSgndGV4dGJveCcsIHsgbmFtZTogJ0V4ZWN1dGFibGUgcGF0aCcsIGV4YWN0OiB0cnVlIH0pKS50b0JlVmlzaWJsZSgpXHJcbiAgfVxyXG4gIC8vIEEgcmVuZGVyIGNyYXNoIGJsYW5rcyB0aGUgd2luZG93IGFuZCBpcyByZWNvcmRlZCBieSBEaWFnbm9zdGljcyBhcyBhbiBhcHAgZXJyb3IuXHJcbiAgZXhwZWN0KGF3YWl0IGFwcEVycm9ycygpKS50b0JlKGJlZm9yZSlcclxuICBhd2FpdCBwYWdlLmtleWJvYXJkLnByZXNzKCdFc2NhcGUnKVxyXG59KVxyXG5cclxudGVzdCgnYSBzZXR0aW5nIHBsYWNlIG9wZW5zIFNldHRpbmdzIGF0IGl0cyBjb250cm9sLCBhbHNvIHdoaWxlIFNldHRpbmdzIHNob3cgc29tZXRoaW5nIGVsc2UnLCBhc3luYyAoKSA9PiB7XHJcbiAgY29uc3QgcGxhY2UgPSB7IGtpbmQ6ICdzZXR0aW5nJywga2V5OiAnYWdlbnRzLm1heENvbmN1cnJlbnRSdW5zJyB9IGFzIGNvbnN0XHJcbiAgZXhwZWN0KGF3YWl0IG9wZW5QbGFjZShwYWdlLCBwbGFjZSkpLnRvQmUoJ29wZW5lZCcpXHJcbiAgY29uc3QgZGlhbG9nID0gcGFnZS5nZXRCeVJvbGUoJ2RpYWxvZycsIHsgbmFtZTogJ1NldHRpbmdzJywgZXhhY3Q6IHRydWUgfSlcclxuICBjb25zdCBjb250cm9sID0gZGlhbG9nLmdldEJ5Um9sZSgndGV4dGJveCcsIHsgbmFtZTogJ01heGltdW0gY29uY3VycmVudCBSdW5zJywgZXhhY3Q6IHRydWUgfSlcclxuICBhd2FpdCBleHBlY3QoY29udHJvbCkudG9CZUZvY3VzZWQoKVxyXG4gIGF3YWl0IGV4cGVjdChjb250cm9sKS50b0JlSW5WaWV3cG9ydCgpXHJcbiAgYXdhaXQgZXhwZWN0KGRpYWxvZy5sb2NhdG9yKCdmaWVsZHNldFtkYXRhLXBsYWNlLWhpZ2hsaWdodF0nKSkudG9IYXZlQ291bnQoMSlcclxuXHJcbiAgYXdhaXQgZGlhbG9nLmdldEJ5Um9sZSgndGFiJywgeyBuYW1lOiAnQXBwZWFyYW5jZScsIGV4YWN0OiB0cnVlIH0pLmNsaWNrKClcclxuICBhd2FpdCBleHBlY3QoY29udHJvbCkudG9IYXZlQ291bnQoMClcclxuICBleHBlY3QoYXdhaXQgb3BlblBsYWNlKHBhZ2UsIHBsYWNlKSkudG9CZSgnb3BlbmVkJylcclxuICBhd2FpdCBleHBlY3QoY29udHJvbCkudG9CZUZvY3VzZWQoKVxyXG59KVxyXG4iXSwibWFwcGluZ3MiOiI7O0FBQUEsSUFBQUEsU0FBQSxHQUFBQyxPQUFBO0FBQ0EsSUFBQUMsU0FBQSxHQUFBRCxPQUFBO0FBQ0EsSUFBQUUsS0FBQSxHQUFBRixPQUFBO0FBQ0EsSUFBQUcsaUJBQUEsR0FBQUgsT0FBQTtBQUNBLElBQUFJLFVBQUEsR0FBQUosT0FBQTtBQUNBLElBQUFLLDJCQUFBLEdBQUFMLE9BQUE7QUFDQSxJQUFBTSxVQUFBLEdBQUFOLE9BQUE7QUFDQSxJQUFBTyxJQUFBLEdBQUFQLE9BQUE7QUFDQSxJQUFBUSxNQUFBLEdBQUFSLE9BQUE7QUFFQSxJQUFBUyxTQUFJLEVBQUMscUVBQXFFLEVBQUUsWUFBWTtFQUN0RixNQUFNQyxPQUFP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LENBQUMsQ0FBQy9FLElBQUksQ0FBQ3NGLE1BQU0sQ0FBQztFQUN0QyxNQUFNN0osU0FBSSxDQUFDd0UsUUFBUSxDQUFDQyxLQUFLLENBQUMsUUFBUSxDQUFDO0FBQ3JDLENBQUMsQ0FBQztBQUVGLElBQUEzRSxTQUFJLEVBQUMsd0ZBQXdGLEVBQUUsWUFBWTtFQUN6RyxNQUFNbUssS0FBSyxHQUFHO0lBQUVDLElBQUksRUFBRSxTQUFTO0lBQUVqRyxHQUFHLEVBQUU7RUFBMkIsQ0FBVTtFQUMzRSxJQUFBbEQsWUFBTSxFQUFDLE1BQU0sSUFBQW9KLG9CQUFTLEVBQUNuSyxTQUFJLEVBQUVpSyxLQUFLLENBQUMsQ0FBQyxDQUFDMUYsSUFBSSxDQUFDLFFBQVEsQ0FBQztFQUNuRCxNQUFNMEUsTUFBTSxHQUFHakosU0FBSSxDQUFDaUIsU0FBUyxDQUFDLFFBQVEsRUFBRTtJQUFFUCxJQUFJLEVBQUUsVUFBVTtJQUFFUSxLQUFLLEVBQUU7RUFBSyxDQUFDLENBQUM7RUFDMUUsTUFBTWtKLE9BQU8sR0FBR25CLE1BQU0sQ0FBQ2hJLFNBQVMsQ0FBQyxTQUFTLEVBQUU7SUFBRVAsSUFBSSxFQUFFLHlCQUF5QjtJQUFFUSxLQUFLLEVBQUU7RUFBSyxDQUFDLENBQUM7RUFDN0YsTUFBTSxJQUFBSCxZQUFNLEVBQUNxSixPQUFPLENBQUMsQ0FBQzNCLFdBQVcsQ0FBQyxDQUFDO0VBQ25DLE1BQU0sSUFBQTFILFlBQU0sRUFBQ3FKLE9BQU8sQ0FBQyxDQUFDQyxjQUFjLENBQUMsQ0FBQztFQUN0QyxNQUFNLElBQUF0SixZQUFNLEVBQUNrSSxNQUFNLENBQUM1SCxPQUFPLENBQUMsZ0NBQWdDLENBQUMsQ0FBQyxDQUFDSSxXQUFXLENBQUMsQ0FBQyxDQUFDO0VBRTdFLE1BQU13SCxNQUFNLENBQUNoSSxTQUFTLENBQUMsS0FBSyxFQUFFO0lBQUVQLElBQUksRUFBRSxZQUFZO0lBQUVRLEtBQUssRUFBRTtFQUFLLENBQUMsQ0FBQyxDQUFDQyxLQUFLLENBQUMsQ0FBQztFQUMxRSxNQUFNLElBQUFKLFlBQU0sRUFBQ3FKLE9BQU8sQ0FBQyxDQUFDM0ksV0FBVyxDQUFDLENBQUMsQ0FBQztFQUNwQyxJQUFBVixZQUFNLEVBQUMsTUFBTSxJQUFBb0osb0JBQVMsRUFBQ25LLFNBQUksRUFBRWlLLEtBQUssQ0FBQyxDQUFDLENBQUMxRixJQUFJLENBQUMsUUFBUSxDQUFDO0VBQ25ELE1BQU0sSUFBQXhELFlBQU0sRUFBQ3FKLE9BQU8sQ0FBQyxDQUFDM0IsV0FBVyxDQUFDLENBQUM7QUFDckMsQ0FBQyxDQUFDIiwiaWdub3JlTGlzdCI6W119