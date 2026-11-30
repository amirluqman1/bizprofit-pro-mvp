// Pasang HTML dialog ke <body> melalui satu pembungkus bertanda. Memanggil semula dengan "owner" yang sama
// menggantikan yang lama, supaya dialog boleh dibina semula bila bahasa ditukar (teks t() ditetapkan semasa dibina).
export function inject(owner, html) {
  document.querySelectorAll(`[data-inj="${owner}"]`).forEach(n => n.remove());
  const wrap = document.createElement('div');
  wrap.dataset.inj = owner;
  wrap.innerHTML = html;
  document.body.append(wrap);
}
