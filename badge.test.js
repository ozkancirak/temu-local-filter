// Çalıştır: node badge.test.js
const assert = require("node:assert");
const { isLocalBadgeText } = require("./badge.js");

for (const t of ["Yerel", "local", "[Yerel]", "Yerel depo", "Local Warehouse", "TR Depo", "tr depo hızlı",
  "YEREL SATICI", "LOCAL WAREHOUSE", "YEREL\u00A0SATICI", "  yerel\t  satıcı  ",
  `local${" ".repeat(12)}warehouse`]) { // ham hâli 26, normalize hâli 15 karakter
  assert.ok(isLocalBadgeText(t), `eşleşmeli: ${t}`);
}

for (const t of ["", "Local favorites", "en yerel", "Yerelleştirme", "x".repeat(26),
  "yerel satici", "yerel satıcılar", "local warehouses",
  `yerel depo ${"x".repeat(20)}`]) { // normalize hâli de 25'i aşar
  assert.ok(!isLocalBadgeText(t), `eşleşmemeli: ${t}`);
}

console.log("badge tests passed");
