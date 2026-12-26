// Halaman status transaksi untuk pelanggan (cuci / servis / kopi) — AM Doorsmeer · Copyright © SRISP 2026
import { db } from './db.js';
import { esc, rp, fmtDT, waLink } from './util.js';
import { VERSION } from './version.js';
import { setupTheme } from './theme.js';
import { setupPWA } from './pwa.js';
document.querySelectorAll('[data-ver]').forEach((el) => (el.textContent = 'v' + VERSION));
setupTheme();
setupPWA();

const box = document.getElementById('st');
const t = new URLSearchParams(location.search).get('t') || '';
const UNIT = { cuci: 'Doorsmeer', bengkel: 'Bengkel', kopi: 'Coffee Shop' };
const STEPS = {
  cuci: [['antri', 'Dalam antrean'], ['dikerjakan', 'Sedang dicuci'], ['selesai', 'Siap diambil'], ['lunas', 'Selesai & lunas']],
  bengkel: [['antri', 'Dalam antrean'], ['dikerjakan', 'Sedang dikerjakan'], ['selesai', 'Selesai — siap diambil'], ['lunas', 'Selesai & lunas']],
  kopi: [['baru', 'Pesanan diterima'], ['dibuat', 'Sedang dibuat barista'], ['disajikan', 'Disajikan']],
};
let last = '';
async function load() {
  let r = null;
  try { if (t) r = await db.get('tracks', t); } catch (e) { console.error(e); }
  if (!r) {
    box.innerHTML = `<div class="card kw-invalid"><div class="done-check bad">!</div><h2>Status tidak ditemukan</h2><p class="muted">Tautan tidak valid atau transaksi sudah dihapus.</p></div>`;
    return;
  }
  const key = JSON.stringify(r);
  if (key === last) return;
  last = key;
  const u = r.unit in STEPS ? r.unit : 'bengkel';
  const steps = STEPS[u];
  const cur = u === 'kopi' ? (r.status === 'batal' ? -1 : steps.findIndex(([k]) => k === (r.saji || 'baru'))) : steps.findIndex(([k]) => k === r.status);
  const u2 = r.usaha || {};
  document.title = `${r.no} · ${u2.nama || 'AM Doorsmeer'}`;
  box.innerHTML = `
    <section class="card st-card">
      <div class="st-head"><span class="unit-badge u-${u}">${UNIT[u]}</span><small>${esc(r.no)} · ${fmtDT(r.createdAt)}</small></div>
      <h1>${u === 'kopi' ? esc(r.meja ? 'Meja ' + r.meja : r.nama || 'Pesanan Anda') : `<span class="plate">${esc(r.nopol)}</span>`}</h1>
      <p class="muted">${esc(u === 'kopi' ? r.tipe || '' : r.kendaraan || '')}${r.nama ? ` · ${esc(r.nama)}` : ''}</p>
      ${r.status === 'batal' ? '<div class="hint err">Transaksi ini dibatalkan.</div>' : `
      <ol class="st-steps">${steps.map(([, l], i) => `<li class="${i < cur ? 'done' : i === cur ? 'now' : ''}"><i></i><span>${l}</span></li>`).join('')}</ol>`}
      <div class="st-now">${u === 'kopi' ? esc(steps[Math.max(0, cur)]?.[1] || '') : esc(r.statusLabel || '')}${r.staff ? ` · ditangani <b>${esc(r.staff)}</b>` : ''}</div>
      <ul class="st-items">${(r.items || []).map((x) => `<li>${esc(x)}</li>`).join('') || '<li>—</li>'}</ul>
      <div class="st-tot"><span>Total</span><b>${rp(r.total)}</b></div>
      ${r.paidAt ? `<p class="muted small">Dibayar ${fmtDT(r.paidAt)}${r.sisa > 0 ? ` · sisa tempo ${rp(r.sisa)}` : ''}</p>` : ''}
      ${r.garansiSampai ? `<p class="hint ok">Garansi servis berlaku s/d ${new Date(r.garansiSampai).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>` : ''}
      <p class="muted small">Halaman ini diperbarui otomatis.</p>
    </section>
    <section class="card st-shop"><b>${esc(u2.nama || '')}</b><span>${esc(u2.alamat || '')}</span>${u2.jamBuka ? `<span>${esc(u2.jamBuka)}</span>` : ''}
      ${u2.hp ? `<a class="btn wa" href="${waLink(u2.hp, `Halo, saya ingin menanyakan ${r.no}`)}" target="_blank" rel="noopener">Hubungi via WhatsApp</a>` : ''}</section>`;
}
(async () => {
  try { await db.init(); } catch (e) { console.error(e); }
  await load();
  setInterval(load, 8000);
})();
