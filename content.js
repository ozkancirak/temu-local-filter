// Temu Yerel Ürün Filtresi - Content Script


(() => {
  let config = {
    enabled: true,
    mode: "hide" // 'hide' (tamamen gizle) veya 'dim' (yarı saydam yap)
  };

  let debounceTimer = null;
  // Sync ayarları gelene kadar varsayılanlarla filtreleme yapılmaz
  let settingsLoaded = false;

  // Ayarları hafızaya yükle
  chrome.storage.sync.get(
    {
      enabled: true,
      mode: "hide"
    },
    (items) => {
      config.enabled = items.enabled;
      config.mode = items.mode;
      settingsLoaded = true;

      // İzleme ve tek seferlik ilk tarama ancak kayıtlı ayarlar geldikten sonra başlar
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["data-goods-id", "goods-id"]
      });
      if (config.enabled) {
        runFilter();
      }
    }
  );

  // Ayar değişikliklerini dinle
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;

    let needsReapply = false;

    if (changes.enabled !== undefined) {
      config.enabled = changes.enabled.newValue;
      needsReapply = true;
    }
    if (changes.mode !== undefined) {
      config.mode = changes.mode.newValue;
      needsReapply = true;
    }

    if (needsReapply && settingsLoaded) {
      clearAllModifications();
      if (config.enabled) {
        runFilter();
      }
    }
  });

  const PRODUCT_LINK = 'a[href*="goods_id"], a[href*="/goods.html"], a[href*="goods-"], a[href*="-g-"]';

  // Aynı ürüne tekrarlanan bağlantılar (örn. görsel + başlık) tek ürün sayılır
  function hasMultipleProducts(container) {
    const seen = new Set();
    for (const el of container.querySelectorAll(`[data-goods-id], [goods-id], ${PRODUCT_LINK}`)) {
      const id = el.getAttribute("data-goods-id") || el.getAttribute("goods-id");
      const href = el.getAttribute("href");
      if (id) seen.add(id);
      if (href) {
        const match = href.match(/[?&]goods_id=([^&#]+)/) || href.match(/(?:goods-|-g-)(\d+)/);
        if (match) seen.add(match[1]);
        else if (!id) seen.add(href.split(/[?#]/)[0]);
      }
      if (seen.size > 1) return true;
    }
    return false;
  }

  // Ürün kartının en dış grid/liste kapsayıcısını bulma
  function findProductCard(badgeElement) {
    let cardCandidate = badgeElement.closest(
      '[data-goods-id], [goods-id], div[role="group"], .goods-item, article'
    );

    // Aday zaten paylaşılan çok ürünlü kapsayıcıysa ona tırmanma; fallback tek kartı denesin
    if (cardCandidate && !hasMultipleProducts(cardCandidate)) {
      let current = cardCandidate;
      while (
        current.parentElement &&
        current.parentElement !== document.body &&
        current.parentElement !== document.documentElement
      ) {
        const parent = current.parentElement;
        const parentDisplay = window.getComputedStyle(parent).display;

        if (parentDisplay === "grid" || (parentDisplay === "flex" && parent.children.length > 2)) {
          return current;
        }

        const classNames = parent.className || "";
        if (typeof classNames === "string" && /grid|list|waterfall|feed|goods_box/i.test(classNames)) {
          return current;
        }

        // Sonraki ata paylaşılan çok ürünlü kapsayıcıysa tırmanış burada dursun
        if (hasMultipleProducts(parent)) {
          return current;
        }

        current = parent;
      }
      return cardCandidate;
    }

    let current = badgeElement.parentElement;
    while (current && current !== document.body && current !== document.documentElement) {
      if (current.querySelector(PRODUCT_LINK)) {
        // İlk bağlantılı ata birden çok ürün içeriyorsa üst atalar da çok ürünlüdür; gizleme
        if (hasMultipleProducts(current)) {
          return null;
        }
        return current;
      }
      current = current.parentElement;
    }

    return null;
  }

  const BADGE_SELECTOR = "span, div, em, b, strong";

  // Kök ve altındaki yerel etiket elemanlarını döndür
  function findLocalBadges(root) {
    const els = Array.from(root.querySelectorAll(BADGE_SELECTOR));
    if (root.matches(BADGE_SELECTOR)) els.push(root);
    return els.filter((el) => el.children.length === 0 && isLocalBadgeText(el.textContent));
  }

  const FILTERED = "[data-temu-filtered]";

  // Filtreleme fonksiyonu: yalnızca verilen köklerin altını tarar
  function runFilter(roots = [document.body]) {
    if (!settingsLoaded || !config.enabled) return;

    // Değişen düğümü kapsayan veya yeniden eklenen kartları bir kez denetle.
    const affected = new Set();
    roots.forEach((root) => {
      const parentCard = root.closest(FILTERED);
      if (parentCard) affected.add(parentCard);
      root.querySelectorAll(FILTERED).forEach((card) => affected.add(card));
      findLocalBadges(root).forEach((el) => {
        const card = findProductCard(el);
        if (card) {
          applyCardStyle(card);
          affected.delete(card);
        } else console.debug("[temu-local-filter] ürün kartı bulunamadı", el);
      });
    });

    affected.forEach((card) => {
      if (findLocalBadges(card).length === 0) clearCardStyle(card);
    });
    updateStats();
  }

  // Karta gizleme veya saydamlaştırma stilini uygula
  function applyCardStyle(card) {
    const shouldDim = config.mode === "dim";
    card.classList.toggle("temu-local-hidden", !shouldDim);
    card.classList.toggle("temu-local-dimmed", shouldDim);
    card.setAttribute("data-temu-filtered", "true");
  }

  function clearCardStyle(card) {
    card.classList.remove("temu-local-hidden", "temu-local-dimmed");
    card.removeAttribute("data-temu-filtered");
  }

  // Sayacı güncelle ve background worker'a ilet
  function updateStats() {
    sendCount(document.querySelectorAll("[data-temu-filtered]").length);
  }

  // Eklenti güncellenip bağlam geçersiz olduysa sessizce geç, diğer hataları göster
  function sendCount(count) {
    try {
      chrome.runtime.sendMessage({ action: "UPDATE_COUNT", count });
    } catch (e) {
      if (!String(e.message).includes("context invalidated")) throw e;
    }
  }

  // Eklenti kapatıldığında veya mod değiştiğinde stilleri temizle
  function clearAllModifications() {
    document.querySelectorAll("[data-temu-filtered]").forEach((card) => {
      clearCardStyle(card);
    });
    sendCount(0);
  }

  // Popup sorguladığında anlık tam sayıyı dön
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "GET_COUNT") {
      const totalCurrent = document.querySelectorAll("[data-temu-filtered]").length;
      sendResponse({ count: totalCurrent });
    }
  });

  // DOM değişikliklerini izle (debounce)
  const pending = new Set();

  function queueNode(node) {
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (el) pending.add(el);
  }

  const observer = new MutationObserver((records) => {
    if (!settingsLoaded || !config.enabled) return;

    records.forEach((r) => {
      if (r.type === "childList") {
        r.addedNodes.forEach(queueNode);
        // Kart silinirse sayaç güncellemesi yeterli. Etiket silinirse kartı denetle.
        if (r.removedNodes?.length) {
          const card = r.target.closest(FILTERED);
          if (card) pending.add(card);
        }
      } else queueNode(r.target);
    });

    // İlk mutation'ın 120ms zamanlayıcısı sürerken yeniden başlatma;
    // sürekli mutation'larda filtreleme aç kalmasın, kayıtlar toplu işlensin
    if (debounceTimer !== null) return;
    debounceTimer = setTimeout(() => {
      window.requestAnimationFrame(() => {
        debounceTimer = null;
        const roots = [...pending].filter((el) => el.isConnected);
        pending.clear();
        runFilter(roots);
      });
    }, 120);
  });

  // İlk tarama ve DOM izleme, yukarıdaki storage.sync.get geri çağrısında başlar
  // (manifest "document_idle" ile çalışır, DOM hazırdır)
})();
