// Çalıştır: node --test content.test.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const badgeSrc = fs.readFileSync(path.join(__dirname, "badge.js"), "utf8");
const contentSrc = fs.readFileSync(path.join(__dirname, "content.js"), "utf8");

// Minimal DOM/Chrome taklitleriyle content.js'i izole bir bağlamda çalıştırır.
// storage.sync.get geri çağrısı test tarafından elle tetiklenir; böylece
// ayarlar gelmeden önce filtreleme yapılıp yapılmadığı doğrulanabilir.
function createEnv() {
  const classes = new Set();
  const attrs = new Map();
  const sent = [];
  let storageCallback = null;
  let observerInstance = null;
  let observeCount = 0;
  const timers = new Map();
  let nextTimer = 1;

  const badge = {
    children: [],
    textContent: "Yerel",
    nodeType: 1,
    isConnected: true,
    parentElement: null,
    closest: () => card,
    matches: () => true,
    querySelectorAll: () => [],
    querySelector: () => null
  };
  const card = {
    children: [badge],
    isConnected: true,
    parentElement: null, // body'ye aşağıda bağlanır
    classList: {
      toggle: (name, force) => (force ? classes.add(name) : classes.delete(name)),
      remove: (...names) => names.forEach((n) => classes.delete(n))
    },
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
    matches: () => false,
    querySelectorAll: () => [badge],
    querySelector: () => null
  };
  const body = {
    children: [card],
    isConnected: true,
    nodeType: 1,
    parentElement: null,
    matches: () => false,
    querySelectorAll: () => [badge],
    querySelector: () => null
  };
  card.parentElement = body;
  badge.parentElement = card;

  const documentMock = {
    body,
    documentElement: {},
    readyState: "complete",
    addEventListener: () => {},
    querySelectorAll: (sel) =>
      sel === "[data-temu-filtered]" && attrs.has("data-temu-filtered") ? [card] : []
  };

  class MutationObserverMock {
    constructor(cb) {
      this.cb = cb;
      observerInstance = this;
    }
    observe() {
      observeCount++;
    }
  }

  const sandbox = {
    console,
    document: documentMock,
    window: {
      getComputedStyle: () => ({ display: "block" }),
      requestAnimationFrame: (cb) => cb()
    },
    MutationObserver: MutationObserverMock,
    Node: { ELEMENT_NODE: 1 },
    setTimeout: (cb) => {
      const id = nextTimer++;
      timers.set(id, cb);
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    chrome: {
      storage: {
        sync: {
          get: (_defaults, cb) => {
            storageCallback = cb;
          }
        },
        onChanged: { addListener: () => {} }
      },
      runtime: {
        sendMessage: (msg) => sent.push(msg),
        onMessage: { addListener: () => {} }
      }
    }
  };
  sandbox.window.document = documentMock;

  const context = vm.createContext(sandbox);
  vm.runInContext(badgeSrc, context);
  vm.runInContext(contentSrc, context);

  const flushTimers = () => {
    const cbs = [...timers.values()];
    timers.clear();
    cbs.forEach((cb) => cb());
  };

  return {
    classes,
    attrs,
    sent,
    observeCount: () => observeCount,
    deliverStorage: (items) => storageCallback(items),
    mutate: () => {
      observerInstance.cb([{ type: "childList", addedNodes: [badge] }]);
      flushTimers();
    }
  };
}

test("kayıtlı ayarlar gelmeden filtrelemez; kapalıyken hiç filtrelemez", () => {
  const env = createEnv();

  // Ayarlar henüz gelmedi: DOM izlenmemeli, mutation da filtrelememeli
  assert.equal(env.observeCount(), 0);
  env.mutate();
  assert.equal(env.classes.size, 0);
  assert.equal(env.sent.length, 0);

  env.deliverStorage({ enabled: false, mode: "dim" });
  env.mutate();
  assert.equal(env.classes.size, 0);
  assert.equal(env.attrs.has("data-temu-filtered"), false);
  assert.equal(env.sent.length, 0);
});

test("kayıtlı ayarlarla yalnızca bir kez ilk tarama yapar", () => {
  const env = createEnv();

  env.mutate(); // ayar gelmeden gelen mutation sayılmamalı
  env.deliverStorage({ enabled: true, mode: "dim" });

  assert.ok(env.classes.has("temu-local-dimmed"));
  assert.ok(!env.classes.has("temu-local-hidden"));
  // UPDATE_COUNT yalnızca ilk taramada bir kez gönderilmeli
  assert.equal(env.sent.length, 1);
  assert.equal(env.sent[0].action, "UPDATE_COUNT");
  assert.equal(env.sent[0].count, 1);
});
