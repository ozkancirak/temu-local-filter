// Temu Yerel Ürün Filtresi - Etiket Eşleştirme (content script ve testler paylaşır)

// Sabit yerel ürün belirteçleri
const LOCAL_KEYWORDS = [
  "yerel",
  "local",
  "yerel depo",
  "yerel satıcı",
  "local warehouse",
  "tr depo"
];

// Metnin yerel ürün belirteci olup olmadığını kontrol et
function isLocalBadgeText(text) {
  if (typeof text !== "string") return false;
  // \s kümesi NBSP'yi de kapsar; sınırlama normalize metne uygulanır.
  const cleanText = text.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr");
  if (!cleanText || cleanText.length > 25) return false;
  return LOCAL_KEYWORDS.some((kw) => {
    if (cleanText === kw || cleanText === `[${kw}]`) return true;
    // Tek kelimelik belirteçler ("local", "yerel") cümle içinde geçebilir, sadece tam eşleşir
    if (!kw.includes(" ")) return false;
    return cleanText.startsWith(`${kw} `) || cleanText.endsWith(` ${kw}`);
  });
}

if (typeof module !== "undefined") module.exports = { isLocalBadgeText };
