<p align="center">
  <img src="assets/logo.svg" alt="Temu Yerel Filtre" width="100" height="100">
</p>

<h1 align="center">Temu Yerel Filtre</h1>

<p align="center">
  Temu üzerindeki yerel depo ve satıcı ürünlerini otomatik olarak filtreleyen Manifest V3 tarayıcı eklentisi.
</p>

<p align="center">
  <a href="https://github.com/ozkancirak/temu-local-filter/releases/latest"><img src="https://img.shields.io/github/v/release/ozkancirak/temu-local-filter?logo=github&style=flat" alt="Sürüm"></a>
  <a href="https://github.com/ozkancirak/temu-local-filter/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/ozkancirak/temu-local-filter/ci.yml?branch=main&logo=githubactions&logoColor=white&style=flat" alt="CI"></a>
  <img src="https://img.shields.io/badge/Manifest-V3-4285F4?logo=googlechrome&logoColor=white&style=flat" alt="Manifest V3">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/ozkancirak/temu-local-filter?style=flat" alt="Lisans"></a>
</p>

<p align="center">
  <img src="assets/demo.webp" alt="Temu Yerel Filtre Demosu" width="100%">
</p>

## Özellikler

- **Otomatik filtreleme** — Sayfayı kaydırdıkça yüklenen ürünleri algılar. İlk değişiklikten itibaren 120 ms boyunca gelen değişiklikleri bir araya getirir ve etkilenen kartları toplu olarak kontrol eder.
- **Etiket algılama** — `[Yerel]`, `Local`, `YEREL SATICI` ve `TR Depo` gibi etiketleri tanır. Türkçe büyük ve küçük harfleri dikkate alır, fazladan boşlukları yok sayar.
- **Tamamen Gizle** — Yerel ürün kartlarını gizler.
- **Soluklaştır** — Yerel ürünleri gri ve yarı saydam gösterir, üzerlerine “Yerel Ürün” etiketi ekler. Fareyi kartın üzerine getirdiğinizde ürün belirginleşir.
- **Canlı sayaç** — Uzantı simgesindeki rozet ve açılır menü, etkin sekmede filtrelenen ürün sayısını gösterir. Temu dışındaki sayfalarda menüde “Filtre yalnızca Temu sayfalarında çalışır.” mesajı görünür.
- **Sistem teması** — Türkçe açılır menü, sistemin açık veya koyu tema tercihine uyum sağlar.
- **Gizlilik:** Ürün bilgisi toplamaz, yönlendirme (affiliate) kodu veya analitik içermez ve uzantı kendisi ağ isteği göndermez. Ayarlar `chrome.storage.sync` içinde saklanır; tarayıcı eşitlemesi açıksa açık/kapalı ve mod tercihleri tarayıcılar arasında eşitlenebilir.

## Kurulum

### Chrome / Edge / Brave

1. [**Buraya tıklayarak eklentiyi (.zip) indirin**](https://github.com/ozkancirak/temu-local-filter/releases/download/v1.0.2/temu-local-filter-v1.0.2.zip) ve arşivden bir klasöre çıkartın.
2. Tarayıcınızda uzantılar sayfasını açın:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
3. Sağ üstteki **Geliştirici modu** anahtarını etkinleştirin.
4. **Paketlenmemiş öğe yükle** butonuna tıklayarak arşivden çıkardığınız klasörü seçin.

> İndirme bağlantısı v1.0.2 paketine gider. Yukarıda anlatılan özelliklerin bazıları henüz yalnızca bu depodaki güncel kaynak kodda bulunur.

## Geliştirme

Node.js yüklüyse proje klasöründe `node --test` komutunu çalıştırın. Ek paket kurmanız gerekmez.

## Teşekkür

Bu proje, temel fikir olarak [@iltekin](https://github.com/iltekin)'in `remove-local-temu` eklentisinden esinlenerek Manifest V3 uyumluluğu ve temiz bir mimariyle sıfırdan yazılmıştır.

## Lisans

[MIT](LICENSE)
