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
  const makeEl = () => ({
    checked: true,
    textContent: "",
    classList: { add() {}, remove() {} },
    addEventListener() {},
    getAttribute: () => null,
    setAttribute() {},
    querySelectorAll: () => []
  });
  const byId = {
    toggleFilter: makeEl(),
    modeGroup: makeEl(),
    countDisplay: makeEl(),
    contentArea: makeEl()
  };

  let tabsCallback, getCountCallback, badgeCallback, messageListener;
  const sentToTab = [];
  const badgeRequests = [];
  const runtime = {
    lastError: undefined,
    onMessage: { addListener: (fn) => (messageListener = fn) }
  };
  const chrome = {
    storage: {
      sync: {
        get: (_defaults, cb) => cb({ enabled: true, mode: "hide" }),
        set() {}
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
