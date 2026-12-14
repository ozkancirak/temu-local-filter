// Çalıştır: node --test popup.test.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const popupSrc = fs.readFileSync(path.join(__dirname, "popup.js"), "utf8");

// popup.js'i minimal DOM/Chrome taklitleriyle izole bağlamda çalıştırır;
// tabs/GET_COUNT/badge geri çağrıları ile UPDATE_COUNT mesajları testten elle iletilir.
function createEnv() {
  const makeEl = ({ checked = false, attributes = {} } = {}) => {
    const listeners = new Map();
    const classes = new Set();
    const attrs = new Map(Object.entries(attributes));
    return {
      checked,
      disabled: false,
      textContent: "",
      classList: {
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name),
        contains: (name) => classes.has(name)
      },
      addEventListener: (event, fn) => {
        const fns = listeners.get(event) || [];
        fns.push(fn);
        listeners.set(event, fns);
      },
      getAttribute: (name) => (attrs.has(name) ? attrs.get(name) : null),
      setAttribute: (name, value) => attrs.set(name, String(value)),
      querySelectorAll: () => [],
      _fire: (event) => (listeners.get(event) || []).forEach((fn) => fn())
    };
  };
  const modeButtons = ["hide", "dim"].map((mode) =>
    makeEl({ attributes: { "data-mode": mode, "aria-pressed": "false" } })
  );
  const modeGroup = makeEl();
  modeGroup.querySelectorAll = (selector) => (selector === ".mode-btn" ? modeButtons : []);
  const byId = {
    toggleFilter: makeEl(),
    modeGroup,
    countDisplay: makeEl(),
    contentArea: makeEl()
  };

  let settingsCallback, tabsCallback, getCountCallback, badgeCallback, messageListener;
  const storageWrites = [];
  const sentToTab = [];
  const badgeRequests = [];
  const runtime = {
    lastError: undefined,
    onMessage: { addListener: (fn) => (messageListener = fn) }
  };
  const chrome = {
    storage: {
      sync: {
        get: (_defaults, cb) => (settingsCallback = cb),
        set: (items) => storageWrites.push({ ...items })
      }
    },
    tabs: {
      query: (_query, cb) => (tabsCallback = cb),
      sendMessage: (tabId, msg, cb) => {
        sentToTab.push({ tabId, msg: { action: msg.action } });
        getCountCallback = cb;
      }
    },
    action: {
      getBadgeText: (opts, cb) => {
        badgeRequests.push({ tabId: opts.tabId });
        badgeCallback = cb;
      }
    },
    runtime
  };

  const context = vm.createContext({
    console,
    document: { getElementById: (id) => byId[id] },
    chrome
  });
  vm.runInContext(popupSrc, context);

  return {
    sentToTab,
    badgeRequests,
    count: () => byId.countDisplay.textContent,
    toggle: () => ({ checked: byId.toggleFilter.checked, disabled: byId.toggleFilter.disabled }),
    modes: () =>
      modeButtons.map((btn) => ({
        mode: btn.getAttribute("data-mode"),
        disabled: btn.disabled,
        pressed: btn.getAttribute("aria-pressed"),
        active: btn.classList.contains("active")
      })),
    contentDisabled: () => byId.contentArea.classList.contains("disabled"),
    storageWrites: () => storageWrites,
    answerSettings: (items = { enabled: true, mode: "hide" }) => settingsCallback(items),
    setToggle: (checked) => {
      byId.toggleFilter.checked = checked;
      byId.toggleFilter._fire("change");
    },
    clickMode: (mode) => {
      const btn = modeButtons.find((b) => b.getAttribute("data-mode") === mode);
      if (btn && !btn.disabled) btn._fire("click"); // devre dışı buton tarayıcıda tıklanamaz
    },
    answerQuery: (tabs = [{ id: 7 }]) => tabsCallback(tabs),
    answerGetCount: (response, lastError) => {
      runtime.lastError = lastError;
      getCountCallback(response);
    },
    answerBadge: (text) => badgeCallback(text),
    sendUpdate: (count, tabId = 7) =>
      messageListener({ action: "UPDATE_COUNT", count }, { tab: { id: tabId } })
  };
}

test("ilk GET_COUNT yanıtı aynen gösterilir", () => {
  const env = createEnv();
  env.answerQuery();
  assert.deepEqual(env.sentToTab, [{ tabId: 7, msg: { action: "GET_COUNT" } }]);
  env.answerGetCount({ count: 3 });
  assert.equal(env.count(), "3");
});

test("GET_COUNT başarısızsa rozet metnine düşülür; boş rozet 0 olur", () => {
  const env = createEnv();
  env.answerQuery();
  env.answerGetCount(undefined, new Error("alıcı yok"));
  assert.deepEqual(env.badgeRequests, [{ tabId: 7 }]);
  env.answerBadge("12");
  assert.equal(env.count(), "12");

  const empty = createEnv();
  empty.answerQuery();
  empty.answerGetCount(undefined, new Error("alıcı yok"));
  empty.answerBadge("");
  assert.equal(empty.count(), "0");
});

test("canlı UPDATE_COUNT yalnızca aktif sekmede uygulanır; sıfır da geçerlidir", () => {
  const env = createEnv();
  env.answerQuery();
  env.answerGetCount({ count: 2 });

  env.sendUpdate(9, 99); // etkin olmayan sekme
  assert.equal(env.count(), "2");
  env.sendUpdate(5, 7);
  assert.equal(env.count(), "5");
  env.sendUpdate(0, 7);
  assert.equal(env.count(), "0");
});

test("geç gelen GET_COUNT yanıtı canlı sayacı ezmez", () => {
  const env = createEnv();
  env.answerQuery();
  env.sendUpdate(5, 7);
  env.answerGetCount({ count: 2 });
  assert.equal(env.count(), "5");

  const zero = createEnv();
  zero.answerQuery();
  zero.sendUpdate(0, 7);
  zero.answerGetCount({ count: 4 });
  assert.equal(zero.count(), "0");
});

test("geç gelen rozet yanıtı canlı sayacı ezmez", () => {
  const env = createEnv();
  env.answerQuery();
  env.answerGetCount(undefined, new Error("alıcı yok")); // rozet isteğini tetikler
  env.sendUpdate(0, 7);
  env.answerBadge("9");
  assert.equal(env.count(), "0");
});

test("HTML varsayılanları kaydedilmiş durumu taklit etmez", () => {
  const html = fs.readFileSync(path.join(__dirname, "popup.html"), "utf8");
  assert.match(html, /id="toggleFilter"[^>]*\bdisabled\b/);
  assert.doesNotMatch(html, /id="toggleFilter"[^>]*\bchecked\b/);
  const buttons = [...html.matchAll(/<button[^>]*class="mode-btn[^"]*"[^>]*>/g)].map((m) => m[0]);
  assert.equal(buttons.length, 2);
  for (const btn of buttons) {
    assert.match(btn, /\bdisabled\b/);
    assert.match(btn, /aria-pressed="false"/);
    assert.doesNotMatch(btn, /aria-pressed="true"|\bactive\b/);
  }
  assert.match(html, /id="countDisplay">–<\/div>/);
});

test("ayarlar gelmeden kontroller devre dışı ve sayaç nötrdür; canlı sayaç ayarlar gelince korunur", () => {
  const env = createEnv();
  assert.deepEqual(env.toggle(), { checked: false, disabled: true });
  assert.deepEqual(env.modes().map((b) => b.disabled), [true, true]);
  assert.equal(env.count(), "–");

  env.setToggle(true); // ayarlar hazır değilken programatik değişim de yazmamalı
  assert.deepEqual(env.storageWrites(), []);

  env.answerQuery();
  env.sendUpdate(4, 7);
  assert.equal(env.count(), "4");

  env.answerSettings({ enabled: false, mode: "dim" });
  assert.equal(env.count(), "4");
  assert.deepEqual(env.toggle(), { checked: false, disabled: false });
  assert.deepEqual(env.modes(), [
    { mode: "hide", disabled: true, pressed: "false", active: false },
    { mode: "dim", disabled: true, pressed: "true", active: true }
  ]);
  assert.equal(env.contentDisabled(), true);
});

test("kayıtlı açık ayar yüklenince kontroller etkinleşir; sayaç gerçek sayı gelene kadar nötr kalır", () => {
  const env = createEnv();
  env.answerSettings({ enabled: true, mode: "dim" });
  assert.deepEqual(env.toggle(), { checked: true, disabled: false });
  assert.deepEqual(env.modes(), [
    { mode: "hide", disabled: false, pressed: "false", active: false },
    { mode: "dim", disabled: false, pressed: "true", active: true }
  ]);
  assert.equal(env.contentDisabled(), false);
  assert.equal(env.count(), "–");
});

test("filtre kapatılınca mod butonları yerel devre dışı kalır, açılınca geri gelir", () => {
  const env = createEnv();
  env.answerSettings({ enabled: true, mode: "dim" });

  env.setToggle(false);
  assert.deepEqual(env.storageWrites(), [{ enabled: false }]);
  assert.deepEqual(env.modes().map((b) => b.disabled), [true, true]);
  assert.equal(env.modes()[1].active, true); // seçili mod korunur
  assert.equal(env.contentDisabled(), true);

  env.clickMode("hide"); // devre dışı butona tıklanamaz
  assert.equal(env.modes()[1].active, true);

  env.setToggle(true);
  assert.deepEqual(env.storageWrites(), [{ enabled: false }, { enabled: true }]);
  assert.deepEqual(env.modes().map((b) => b.disabled), [false, false]);
  assert.equal(env.contentDisabled(), false);

  env.clickMode("hide");
  assert.deepEqual(env.modes(), [
    { mode: "hide", disabled: false, pressed: "true", active: true },
    { mode: "dim", disabled: false, pressed: "false", active: false }
  ]);
  assert.deepEqual(env.storageWrites().at(-1), { mode: "hide" });
});
