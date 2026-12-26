// Layar antrean (TV) — AM Doorsmeer · Copyright © SRISP 2026
// Buka di TV/tablet ruang tunggu. No. polisi disamarkan. Data diperbarui otomatis.
import { db } from './db.js';
import { esc } from './util.js';
import { VERSION } from './version.js';
import { setupTheme } from './theme.js';
document.querySelectorAll('[data-ver]').forEach((el) => (el.textContent = 'v' + VERSION));
setupTheme();

const box = document.getElementById('tv');
const LBL = { antri: 'Antri', dikerjakan: 'Dikerjakan', selesai: 'Selesai' };
let last = '';
const clock = () => new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
async function load() {
  let b = null;
  try { b = await db.get('board', 'live'); } catch (e) { console.error(e); }
  const key = JSON.stringify(b) + clock();
  if (key === last) return;
  last = key;
  if (!b) { box.innerHTML = '<div class="card"><p class="muted">Belum ada data antrean. Buka aplikasi kasir sekali agar layar ini terisi.</p></div>'; return; }
  const col = (title, rows, cls) => `<section class="tv-col ${cls}"><h2>${title}<span>${rows.length}</span></h2>${rows.length ? rows.map((r) => `
    <div class="tv-row ts-${r.status}"><span class="plate">${esc(r.plat)}</span><div><b>${esc(r.kendaraan || '')}</b><small>${esc(r.no)}</small></div><em>${esc(cls === 'cuci' && r.status === 'dikerjakan' ? 'Dicuci' : cls === 'cuci' && r.status === 'selesai' ? 'Siap diambil' : LBL[r.status] || r.label)}</em></div>`).join('') : '<p class="muted">Tidak ada antrean</p>'}</section>`;
  box.innerHTML = `<div class="tv-top"><h1>${esc(b.usaha || 'AM Doorsmeer')}</h1><div class="tv-clock">${clock()}</div></div>
    <div class="tv-grid">${col('Antrean Cuci', b.cuci || [], 'cuci')}${col('Bengkel', b.bengkel || [], 'bengkel')}
      <section class="tv-col kopi"><h2>Coffee Shop<span>${(b.kopi || []).length}</span></h2>${(b.kopi || []).map((k) => `<div class="tv-row"><span class="tv-meja">${esc(k.meja || '—')}</span><div><b>${esc(k.nama)}</b><small>${esc(k.tipe || '')} · ${esc(k.no)}</small></div><em>${k.saji === 'dibuat' ? 'Sedang dibuat' : 'Diterima'}</em></div>`).join('') || '<p class="muted">Tidak ada pesanan</p>'}</section></div>`;
}
(async () => {
  try { await db.init(); } catch (e) { console.error(e); }
  await load();
  setInterval(load, 5000);
})();
