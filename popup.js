// Temu Yerel Ürün Gizleyici - Popup Mantığı

const toggleFilter = document.getElementById("toggleFilter");
const modeGroup = document.getElementById("modeGroup");
const countDisplay = document.getElementById("countDisplay");
const countLabel = document.getElementById("countLabel");
const temuNotice = document.getElementById("temuNotice");
const contentArea = document.getElementById("contentArea");

// Başlangıç ayarlarını yükle
// Ayarlar gelmeden kaydedilmiş durumu yansıtıyormuş gibi görünmemek için
// kontroller devre dışı başlar; sayaç da gerçek sayı gelene kadar nötr kalır.
let settingsReady = false;
toggleFilter.disabled = true;
setModeButtonsDisabled(true);
countDisplay.textContent = "–";

chrome.storage.sync.get(
  {
    enabled: true,
    mode: "hide"
  },
  (items) => {
    settingsReady = true;
    toggleFilter.checked = items.enabled;
    updateModeUI(items.mode);
    updateEnabledUI(items.enabled);
    toggleFilter.disabled = false;
  }
);

// Aktif sekmedeki gizlenen ürün sayısını öğren (Kesin sayı)
let activeTabId;
let hasLiveCount = false;
// null: sekme URL'si yok (bilinmiyor), true: Temu sayfası, false: bilinen Temu dışı sayfa
let tabIsTemu = null;

function isTemuUrl(url) {
  try {
    const { protocol, hostname } = new URL(url);
    const host = hostname.replace(/\.$/, "");
    return (
      (protocol === "http:" || protocol === "https:") &&
      (host === "temu.com" || host.endsWith(".temu.com"))
    );
  } catch {
    return false;
  }
}

function showNotice() {
  countDisplay.hidden = true;
  countLabel.hidden = true;
  temuNotice.hidden = false;
}

function showCount(text) {
  countDisplay.hidden = false;
  countLabel.hidden = false;
  temuNotice.hidden = true;
  countDisplay.textContent = text;
}

// Popup açıkken aktif sekmeden gelen canlı güncellemeleri dinle
chrome.runtime.onMessage.addListener((message, sender) => {
  if (
    !activeTabId ||
    tabIsTemu === false ||
    message?.action !== "UPDATE_COUNT" ||
    sender?.tab?.id !== activeTabId ||
    typeof message.count !== "number"
  )
    return;
  hasLiveCount = true;
  // URL yokken gelen canlı sayı, sekmenin Temu olduğunu kanıtlar
  // (içerik betiği yalnızca Temu eşleşmelerinde çalışır).
  tabIsTemu = true;
  showCount(message.count.toString());
});

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs?.[0];
  activeTabId = tab?.id;
  if (!activeTabId) {
    showNotice();
    return;
  }
  if (typeof tab.url === "string" && tab.url) {
    tabIsTemu = isTemuUrl(tab.url);
    if (!tabIsTemu) {
      showNotice();
      return;
    }
  } else {
    // Ek izin alınmadığından host izni olmayan sayfalarda URL gelmez.
    // Uyarıyı göster; geçerli canlı sayı gelirse sayaçla kurtar.
    showNotice();
  }
  chrome.tabs.sendMessage(activeTabId, { action: "GET_COUNT" }, (response) => {
    // Canlı güncelleme geldiyse geç gelen yanıt onu ezmemeli
    if (hasLiveCount) return;
    if (!chrome.runtime.lastError && response && typeof response.count === "number") {
      tabIsTemu = true;
      showCount(response.count.toString());
    } else if (tabIsTemu) {
      // Rozet yedeği yalnızca Temu olduğu bilinen sekmede kullanılır.
      chrome.action.getBadgeText({ tabId: activeTabId }, (badgeText) => {
        if (hasLiveCount) return;
        showCount(badgeText || "0");
      });
    }
  });
});

// Aç/Kapa anahtarı değiştiğinde
toggleFilter.addEventListener("change", () => {
  if (!settingsReady) return;
  const isEnabled = toggleFilter.checked;
  chrome.storage.sync.set({ enabled: isEnabled });
  updateEnabledUI(isEnabled);
});

// Filtre açık/kapalı durumuna göre arayüzün soluklaşması
function updateEnabledUI(isEnabled) {
  if (isEnabled) {
    contentArea.classList.remove("disabled");
  } else {
    contentArea.classList.add("disabled");
  }
  // Filtre kapalıyken (veya ayarlar henüz yüklenmemişken) mod butonları
  // yalnızca görsel olarak soluklaşmakla kalmaz, yerel olarak da devre dışı kalır.
  setModeButtonsDisabled(!settingsReady || !isEnabled);
}

function setModeButtonsDisabled(disabled) {
  modeGroup.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.disabled = disabled;
  });
}

// Mod butonları (Tamamen Gizle / Soluklaştır)
modeGroup.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (!settingsReady || !toggleFilter.checked) return;
    const mode = btn.getAttribute("data-mode");
    updateModeUI(mode);
    chrome.storage.sync.set({ mode: mode });
  });
});

function updateModeUI(mode) {
  modeGroup.querySelectorAll(".mode-btn").forEach((btn) => {
    const isActive = btn.getAttribute("data-mode") === mode;
    btn.setAttribute("aria-pressed", String(isActive));
    if (isActive) {
      btn.classList.add("active");
    } else {
      btn.classList.remove("active");
    }
  });
}

