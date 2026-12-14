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
// setup verilirse makeEl ile kurulan ağaç kullanılır; verilmezse tek kartlı varsayılan ağaç.
function createEnv(setup) {
  const sent = [];
  const filtered = new Set();
  let storageCallback = null;
  let observerInstance = null;
  let observeCount = 0;
  const timers = new Map();
  let nextTimer = 1;

  // content.js'in kullandığı basit seçicileri (tag, .sınıf, [attr], [attr*="x"]) eşleştirir
  function matchesPart(el, part) {
    let rest = part;
    const bracket = rest.match(/\[([^\]]+)\]/);
    let attr = null;
    let op = null;
    let val = null;
    if (bracket) {
      const m = bracket[1].match(/^([\w-]+)(?:(\*?=)"?([^"]*)"?)?$/);
      if (!m) return false;
      attr = m[1];
      op = m[2] || null;
      val = m[3] || "";
      rest = rest.replace(bracket[0], "");
    }
    if (rest.startsWith(".")) {
      if (!(el.className || "").split(/\s+/).includes(rest.slice(1))) return false;
    } else if (rest) {
      if (el.tagName !== rest.toUpperCase()) return false;
    }
    if (attr) {
      const actual = el.attrs.get(attr);
      if (actual === undefined) return false;
      if (op === "*=" && !String(actual).includes(val)) return false;
      if (op === "=" && String(actual) !== val) return false;
    }
    return true;
  }

  function matchesSelector(el, selector) {
    return selector.split(",").some((part) => matchesPart(el, part.trim()));
  }

  function descendants(el, out = []) {
    for (const child of el.children || []) {
      out.push(child);
      descendants(child, out);
    }
    return out;
  }

  function makeEl({ tag = "div", text = "", className = "", display = "block", attrs = {}, href } = {}) {
    const el = {
      tagName: tag.toUpperCase(),
      children: [],
      textContent: text,
      className,
      nodeType: 1,
      isConnected: true,
      parentElement: null,
      classes: new Set(),
      attrs: new Map(Object.entries(attrs)),
      href: href || "",
      _display: display
    };
    if (href) el.attrs.set("href", href);
    el.classList = {
      toggle: (name, force) => (force ? el.classes.add(name) : el.classes.delete(name)),
      remove: (...names) => names.forEach((n) => el.classes.delete(n)),
      contains: (name) => el.classes.has(name)
    };
    el.setAttribute = (k, v) => {
      el.attrs.set(k, v);
      if (k === "data-temu-filtered") filtered.add(el);
    };
    el.getAttribute = (k) => (el.attrs.has(k) ? el.attrs.get(k) : null);
    el.removeAttribute = (k) => {
      el.attrs.delete(k);
      if (k === "data-temu-filtered") filtered.delete(el);
    };
    el.appendChild = (child) => {
      child.parentElement = el;
      el.children.push(child);
      return child;
    };
    el.matches = (sel) => matchesSelector(el, sel);
    el.closest = (sel) => {
      let node = el;
      while (node) {
        if (matchesSelector(node, sel)) return node;
        node = node.parentElement;
      }
      return null;
    };
    el.querySelectorAll = (sel) => descendants(el).filter((n) => matchesSelector(n, sel));
    el.querySelector = (sel) => el.querySelectorAll(sel)[0] || null;
    return el;
  }

  function defaultTree() {
    const badge = makeEl({ tag: "span", text: "Yerel" });
    const card = makeEl({ className: "goods-item" });
    card.appendChild(badge);
    const body = makeEl({ tag: "body" });
    body.appendChild(card);
    return { body, card, badge };
  }

  const tree = setup ? setup(makeEl) : defaultTree();
  const body = tree.body;

  const documentMock = {
    body,
    documentElement: {},
    readyState: "complete",
    addEventListener: () => {},
    // Gerçek belgede sorgu yalnızca bağlı düğümleri döndürür
    querySelectorAll: (sel) => (sel === "[data-temu-filtered]" ? [...filtered].filter((el) => el.isConnected) : [])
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

  // Beklenen "ürün kartı bulunamadı" kayıtları test çıktısını kirletmesin
  const quietConsole = Object.create(console);
  quietConsole.debug = () => {};

  const sandbox = {
    console: quietConsole,
    document: documentMock,
    window: {
      getComputedStyle: (el) => ({ display: (el && el._display) || "block" }),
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

  // Gözlenecek kayıtları uygular ve debounce'u anında çalıştırır
  const notify = (records) => {
    observerInstance.cb(records);
    flushTimers();
  };

  return {
    ...tree,
    classes: tree.card ? tree.card.classes : new Set(),
    attrs: tree.card ? tree.card.attrs : new Map(),
    sent,
    observeCount: () => observeCount,
    deliverStorage: (items) => storageCallback(items),
    notify,
    // Zamanlayıcıları çalıştırmadan observer'ı çağırır (sürekli mutation senaryosu)
    notifyOnly: (records) => observerInstance.cb(records),
    flushTimers,
    timerIds: () => [...timers.keys()],
    mutate: () => notify([{ type: "childList", addedNodes: [body], removedNodes: [] }])
  };
}

const LINK_111 = "https://www.temu.com/goods.html?goods_id=111";
const LINK_222 = "https://www.temu.com/goods.html?goods_id=222";

// Verilen bağlantılarla (istenirse yerel etiketli) bir ürün kartı kurar
function makeProduct(makeEl, { local = false, links = [], className = "goods-item", attrs = {} } = {}) {
  const card = makeEl({ className, attrs });
  if (local) card.appendChild(makeEl({ tag: "span", text: "Yerel" }));
  for (const href of links) card.appendChild(makeEl({ tag: "a", href }));
  return card;
}

function assertHidden(el) {
  assert.ok(el.classes.has("temu-local-hidden"), "kart gizlenmeli");
  assert.ok(el.attrs.has("data-temu-filtered"), "kart işaretlenmeli");
}

function assertNotHidden(el) {
  assert.ok(!el.classes.has("temu-local-hidden"), "kapsayıcı gizlenmemeli");
  assert.ok(!el.attrs.has("data-temu-filtered"), "kapsayıcı işaretlenmemeli");
}

function lastCount(env) {
  return env.sent[env.sent.length - 1].count;
}

// Öğeyi ağaçtan koparır (gerçek DOM'daki kaldırma gibi)
function detach(el) {
  const parent = el.parentElement;
  if (parent) parent.children.splice(parent.children.indexOf(el), 1);
  el.parentElement = null;
  el.isConnected = false;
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

test("tırmanış paylaşılan çok ürünlü kapsayıcıya çıkmaz; tek kartı gizler", () => {
  const env = createEnv((makeEl) => {
    // Aynı ürüne tekrarlanan bağlantı (görsel + başlık) yine de tek ürün sayılır
    const cardA = makeProduct(makeEl, { local: true, links: [LINK_111, `${LINK_111}&_x=1`] });
    const cardB = makeProduct(makeEl, { links: [LINK_222] });
    const shared = makeEl({});
    shared.appendChild(cardA);
    shared.appendChild(cardB);
    const grid = makeEl({ className: "product-grid", display: "grid" });
    grid.appendChild(shared);
    const body = makeEl({ tag: "body" });
    body.appendChild(grid);
    return { body, cardA, cardB, shared, grid };
  });

  env.deliverStorage({ enabled: true, mode: "hide" });

  assertHidden(env.cardA);
  assertNotHidden(env.cardB);
  assertNotHidden(env.shared);
  assertNotHidden(env.grid);
  assert.equal(env.sent[0].count, 1);
});

test("en yakın aday paylaşılan kapsayıcıysa tek kartı gizler", () => {
  const env = createEnv((makeEl) => {
    const innerA = makeProduct(makeEl, { local: true, links: [LINK_111], className: "" });
    const innerB = makeProduct(makeEl, { links: [LINK_222], className: "" });
    const shared = makeEl({ attrs: { role: "group" } });
    shared.appendChild(innerA);
    shared.appendChild(innerB);
    const body = makeEl({ tag: "body" });
    body.appendChild(shared);
    return { body, innerA, innerB, shared };
  });

  env.deliverStorage({ enabled: true, mode: "hide" });

  assertHidden(env.innerA);
  assertNotHidden(env.innerB);
  assertNotHidden(env.shared);
  assert.equal(env.sent[0].count, 1);
});

test("bağlantısız kartları ürün kimliklerine göre ayırır", () => {
  const env = createEnv((makeEl) => {
    const body = makeEl({ tag: "body" });
    const grid = body.appendChild(makeEl({ display: "grid" }));
    const shared = grid.appendChild(makeEl());
    const local = shared.appendChild(makeEl({ attrs: { "data-goods-id": "111" } }));
    local.appendChild(makeEl({ tag: "span", text: "Yerel" }));
    const other = shared.appendChild(makeEl({ attrs: { "goods-id": "222" } }));
    return { body, shared, local, other };
  });
  env.deliverStorage({ enabled: true, mode: "hide" });
  assertHidden(env.local);
  assertNotHidden(env.shared);
  assertNotHidden(env.other);
});

test("fallback yolu çok ürünlü kapsayıcıyı gizlemez", () => {
  const env = createEnv((makeEl) => {
    const wrap = makeEl({});
    wrap.appendChild(makeEl({ tag: "span", text: "Yerel" }));
    const shared = makeEl({});
    shared.appendChild(wrap);
    shared.appendChild(makeEl({ tag: "a", href: LINK_111 }));
    shared.appendChild(makeEl({ tag: "a", href: "/urun-g-222.html" }));
    const body = makeEl({ tag: "body" });
    body.appendChild(shared);
    return { body, wrap, shared };
  });

  env.deliverStorage({ enabled: true, mode: "hide" });

  assertNotHidden(env.wrap);
  assertNotHidden(env.shared);
  assert.equal(env.sent[0].count, 0);
});

test("fallback aynı ürüne tekrarlanan bağlantılarda tek kartı gizler", () => {
  const env = createEnv((makeEl) => {
    const card = makeProduct(makeEl, {
      local: true,
      className: "",
      links: [LINK_111, `${LINK_111}&_x=2`]
    });
    const body = makeEl({ tag: "body" });
    body.appendChild(card);
    return { body, card };
  });

  env.deliverStorage({ enabled: true, mode: "hide" });

  assertHidden(env.card);
  assert.equal(env.sent[0].count, 1);
});

test("etkilenmeyen kart yeniden taranmaz; metni değişen kart temizlenir ve yeniden filtrelenir", () => {
  const env = createEnv((makeEl) => {
    const grid = makeEl({ display: "grid" });
    const mk = (href) => {
      const badge = makeEl({ tag: "span", text: "Yerel" });
      const card = makeEl({ className: "goods-item" });
      card.appendChild(badge);
      card.appendChild(makeEl({ tag: "a", href }));
      grid.appendChild(card);
      return { card, badge };
    };
    const a = mk(LINK_111);
    const b = mk(LINK_222);
    const body = makeEl({ tag: "body" });
    body.appendChild(grid);
    return { body, grid, cardA: a.card, badgeA: a.badge, cardB: b.card, badgeB: b.badge };
  });

  env.deliverStorage({ enabled: true, mode: "hide" });
  assertHidden(env.cardA);
  assertHidden(env.cardB);
  assert.equal(lastCount(env), 2);

  // Etkilenmeyen kartın taranıp taranmadığını say
  let scansA = 0;
  const origQueryA = env.cardA.querySelectorAll;
  env.cardA.querySelectorAll = (sel) => {
    scansA++;
    return origQueryA(sel);
  };

  // Yalnızca B kartının etiket metni değişir
  env.badgeB.textContent = "İthal";
  env.notify([{ type: "characterData", target: env.badgeB }]);

  assert.equal(scansA, 0, "etkilenmeyen kart yeniden taranmamalı");
  assertHidden(env.cardA);
  assertNotHidden(env.cardB);
  assert.equal(lastCount(env), 1);

  // Metin yeniden yerel olursa kart yeniden filtrelenir
  env.badgeB.textContent = "Yerel";
  env.notify([{ type: "characterData", target: env.badgeB }]);

  assert.equal(scansA, 0, "etkilenmeyen kart yeniden taranmamalı");
  assertHidden(env.cardB);
  assert.equal(lastCount(env), 2);
});

test("etiketi kaldırılan kart temizlenir ve sayaç düşer", () => {
  const env = createEnv((makeEl) => {
    const badge = makeEl({ tag: "span", text: "Yerel" });
    const card = makeEl({ className: "goods-item" });
    card.appendChild(badge);
    card.appendChild(makeEl({ tag: "a", href: LINK_111 }));
    const body = makeEl({ tag: "body" });
    body.appendChild(card);
    return { body, card, badge };
  });

  env.deliverStorage({ enabled: true, mode: "hide" });
  assertHidden(env.card);
  assert.equal(lastCount(env), 1);

  detach(env.badge);
  env.notify([{ type: "childList", target: env.card, addedNodes: [], removedNodes: [env.badge] }]);

  assertNotHidden(env.card);
  assert.equal(lastCount(env), 0);
});

test("kart kaldırıldığında sayaç güncellenir", () => {
  const env = createEnv((makeEl) => {
    const grid = makeEl({ display: "grid" });
    const cardA = makeProduct(makeEl, { local: true, links: [LINK_111] });
    const cardB = makeProduct(makeEl, { local: true, links: [LINK_222] });
    grid.appendChild(cardA);
    grid.appendChild(cardB);
    const body = makeEl({ tag: "body" });
    body.appendChild(grid);
    return { body, grid, cardA, cardB };
  });

  env.deliverStorage({ enabled: true, mode: "hide" });
  assertHidden(env.cardA);
  assertHidden(env.cardB);
  assert.equal(lastCount(env), 2);

  const queryGrid = env.grid.querySelectorAll;
  let scans = 0;
  env.grid.querySelectorAll = (selector) => {
    scans++;
    return queryGrid(selector);
  };
  detach(env.cardB);
  env.notify([{ type: "childList", target: env.grid, addedNodes: [], removedNodes: [env.cardB] }]);

  assert.equal(scans, 0, "kart silinince liste yeniden taranmamalı");
  assertHidden(env.cardA);
  assert.equal(lastCount(env), 1);
});

test("yeniden eklenen kart güncel içeriğiyle denetlenir", () => {
  const env = createEnv((makeEl) => {
    const mk = (href) => {
      const badge = makeEl({ tag: "span", text: "Yerel" });
      const card = makeEl({ className: "goods-item" });
      card.appendChild(badge);
      card.appendChild(makeEl({ tag: "a", href }));
      return { card, badge };
    };
    const kept = mk(LINK_111);
    const reused = mk(LINK_222);
    const body = makeEl({ tag: "body" });
    body.appendChild(kept.card);
    body.appendChild(reused.card);
    return { body, cardKept: kept.card, badgeKept: kept.badge, cardReused: reused.card, badgeReused: reused.badge };
  });

  env.deliverStorage({ enabled: true, mode: "hide" });
  assertHidden(env.cardKept);
  assertHidden(env.cardReused);
  assert.equal(lastCount(env), 2);

  // Koparılıp yeniden kullanılırken birinin içeriği değişir, ötekininki aynı kalır
  detach(env.cardKept);
  detach(env.cardReused);
  env.badgeReused.textContent = "İthal";
  env.body.appendChild(env.cardKept);
  env.cardKept.isConnected = true;
  env.body.appendChild(env.cardReused);
  env.cardReused.isConnected = true;
  env.notify([
    { type: "childList", target: env.body, addedNodes: [env.cardKept, env.cardReused], removedNodes: [] }
  ]);

  assertHidden(env.cardKept);
  assertNotHidden(env.cardReused);
  assert.equal(lastCount(env), 1);
});

test("sürekli mutation'lar ilk zamanlayıcıyı yeniden başlatmaz; sonraki grup da işlenir", () => {
  const env = createEnv((makeEl) => {
    const grid = makeEl({ display: "grid" });
    const mk = (href) => {
      const badge = makeEl({ tag: "span", text: "Yerel" });
      const card = makeEl({ className: "goods-item" });
      card.appendChild(badge);
      card.appendChild(makeEl({ tag: "a", href }));
      grid.appendChild(card);
      return { card, badge };
    };
    const a = mk(LINK_111);
    const b = mk(LINK_222);
    const body = makeEl({ tag: "body" });
    body.appendChild(grid);
    return { body, cardA: a.card, badgeA: a.badge, cardB: b.card, badgeB: b.badge };
  });

  env.deliverStorage({ enabled: true, mode: "hide" });
  assertHidden(env.cardA);
  assertHidden(env.cardB);
  assert.equal(lastCount(env), 2);

  // Sürekli mutation: ilk zamanlayıcı yeniden başlatılmamalı, ikisi de toplu işlenmeli
  env.badgeA.textContent = "İthal";
  env.notifyOnly([{ type: "characterData", target: env.badgeA }]);
  const firstTimer = env.timerIds()[0];
  assert.ok(firstTimer !== undefined);
  env.badgeB.textContent = "İthal";
  env.notifyOnly([{ type: "characterData", target: env.badgeB }]);
  env.notifyOnly([{ type: "characterData", target: env.badgeA }]);
  assert.deepEqual(env.timerIds(), [firstTimer], "tek zamanlayıcı, ilk mutation'dan");
  assertHidden(env.cardA);
  assertHidden(env.cardB);

  env.flushTimers();
  assertNotHidden(env.cardA);
  assertNotHidden(env.cardB);
  assert.equal(lastCount(env), 0);

  // Sıfırlandıktan sonra sonraki grup yeni zamanlayıcıyla işlenir
  env.badgeA.textContent = "Yerel";
  env.notifyOnly([{ type: "characterData", target: env.badgeA }]);
  assert.equal(env.timerIds().length, 1);
  assert.notEqual(env.timerIds()[0], firstTimer);
  env.flushTimers();
  assertHidden(env.cardA);
  assertNotHidden(env.cardB);
  assert.equal(lastCount(env), 1);
});
