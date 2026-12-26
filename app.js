// AM Doorsmeer — Doorsmeer, Bengkel & Sparepart, Coffee Shop dalam satu kasir
// Copyright © SRISP 2026
import { db } from './db.js';
// Namespace import: tetap jalan walau firebase-config.js versi lama belum punya baris baru
import * as CFG from './firebase-config.js';
const SUPERADMIN_EMAIL = CFG.SUPERADMIN_EMAIL || '';
const VAPID_KEY = CFG.VAPID_KEY || '';
import { setupPWA, canInstall } from './pwa.js';
import { setupTheme } from './theme.js';
import { loadLibs, buildReceipt, receiptPDF, receiptUrl, receiptFileName, genToken, terbilang } from './receipt.js';
import { VERSION, CHANGELOG } from './version.js';
import { buildXlsx } from './xlsx.js';
import { mechanicReportPDF, salarySlipPDF } from './pdfreport.js';
import { GUIDE } from './guide.js';
import {
  esc, rp, num, sum, pad, dayKey, today, addDays, fmtDate, fmtDT, fmtLong, toLocalInput, timeAgo,
  normPlate, fmtPlate, plateCanon, normHp, cleanMsg, waLink, toCSV, download, icon,
} from './util.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const view = $('#view');
const nowISO = () => new Date().toISOString();

const S = { user: null, staff: null, settings: {}, prefill: null, orderTab: 'aktif' };
// Peran: superadmin (ditampilkan "Management"), admin, staf (Kasir), mekanik
const isSuper = () => S.staff?.role === 'superadmin';
const isAdmin = () => ['admin', 'superadmin'].includes(S.staff?.role);
const isKasir = () => S.staff?.role === 'staf';
const isMekanik = () => S.staff?.role === 'mekanik';
const roleLabel = (r, b) => ({ superadmin: 'Management', admin: 'Admin', staf: 'Kasir', mekanik: b && UNITS[b] ? UNITS[b].staff : 'Tim Lapangan' }[r] || 'Kasir');
const showName = (n) => (/^super ?admin$/i.test(String(n || '').trim()) ? 'Management' : n);
const SUPER = (SUPERADMIN_EMAIL || '').toLowerCase();
const DEFAULT_SETTINGS = {
  nama: 'AM Doorsmeer', alamat: '', hp: '', jamBuka: 'Setiap hari, 08.00–21.00',
  catatanNota: 'Terima kasih atas kepercayaan Anda.',
  // Program pelanggan & kebijakan (bisa diubah di Pengaturan)
  poinAktif: true, poinPer: 10000, nilaiPoin: 200, kartuCuciN: 10, garansiHari: 7,
};

const STATUS = {
  draft: { label: 'Draft', cls: 's-antri', color: '#6b7280' },
  antri: { label: 'Antri', cls: 's-antri', color: '#1d4ed8' },
  dikerjakan: { label: 'Dikerjakan', cls: 's-kerja', color: '#d97706' },
  selesai: { label: 'Selesai', cls: 's-selesai', color: '#15803d' },
  lunas: { label: 'Lunas', cls: 's-lunas', color: '#151515' },
  batal: { label: 'Batal', cls: 's-batal', color: '#b91c1c' },
};
const BOOK_STATUS = {
  baru: { label: 'Baru', cls: 's-kerja' },
  dikonfirmasi: { label: 'Dikonfirmasi', cls: 's-antri' },
  diproses: { label: 'Diproses', cls: 's-selesai' },
  ditolak: { label: 'Ditolak', cls: 's-batal' },
};
/* ---------- Tiga unit usaha dalam satu kasir ---------- */
const UNITS = {
  cuci: { label: 'Doorsmeer', short: 'Cuci', icon: 'drop', list: 'cuci', staff: 'Pencuci', prefix: 'CW' },
  bengkel: { label: 'Bengkel', short: 'Bengkel', icon: 'wrench', list: 'servis', staff: 'Mekanik', prefix: 'WO' },
  kopi: { label: 'Coffee Shop', short: 'Kopi', icon: 'coffee', list: 'kopi-pesanan', staff: 'Barista', prefix: 'KP' },
};
const UNIT_KEYS = ['cuci', 'bengkel', 'kopi'];
const unitOf = (o) => (UNITS[o?.unit] ? o.unit : 'bengkel');
const bagianOf = (m) => (UNITS[m?.bagian] ? m.bagian : 'bengkel');
const unitBadge = (u, sm = true) => `<span class="unit-badge u-${u}${sm ? ' sm' : ''}">${icon(UNITS[u].icon)}${UNITS[u].label}</span>`;
const ST_UNIT = { cuci: { dikerjakan: 'Dicuci', selesai: 'Siap diambil' }, kopi: { antri: 'Belum bayar' } };
const stLabel = (o) => ST_UNIT[unitOf(o)]?.[o.status] || STATUS[o.status]?.label || o.status;
const SAJI = { baru: { label: 'Pesanan baru', cls: 's-kerja' }, dibuat: { label: 'Sedang dibuat', cls: 's-antri' }, disajikan: { label: 'Disajikan', cls: 's-selesai' } };
const JASA_TYPES = ['jasa', 'cuci', 'menu']; // dasar komisi "layanan" (mekanik, pencuci, barista)
const TYPE_LABEL = { jasa: 'Jasa', part: 'Part', cuci: 'Cuci', menu: 'Menu' };
const JENIS_KEND = [['motor', 'Motor'], ['mobil', 'Mobil']];
const jenisLabel = (j) => ({ motor: 'Motor', mobil: 'Mobil', semua: 'Motor & Mobil' }[j] || '');
const chip = (st, map = STATUS) => `<span class="chip ${map[st]?.cls || ''}">${esc(map[st]?.label || st)}</span>`;
const chipO = (o) => `<span class="chip ${STATUS[o.status]?.cls || ''}">${esc(stLabel(o))}</span>`;
const plate = (n) => `<span class="plate">${esc(n || '-')}</span>`;
const empty = (msg) => `<div class="empty">${icon('box')}<p>${esc(msg)}</p></div>`;

// ['—', judul] = judul kelompok menu
const NAV = [
  ['dashboard', 'Dashboard', 'dashboard'],
  ['kasir', 'Kasir', 'kasir'],
  ['—', 'Doorsmeer'],
  ['cuci', 'Antrean Cuci', 'drop'],
  ['paket', 'Paket Cuci', 'tag'],
  ['—', 'Bengkel'],
  ['servis', 'Servis', 'wrench'],
  ['jual', 'Jual Sparepart', 'cart'],
  ['sparepart', 'Sparepart', 'box'],
  ['jasa', 'Daftar Jasa', 'tag'],
  ['pengingat', 'Pengingat Servis', 'bell'],
  ['—', 'Coffee Shop'],
  ['kopi', 'Pesan Kopi', 'coffee'],
  ['barista', 'Papan Barista', 'clock'],
  ['menu', 'Menu', 'tag'],
  ['bahan', 'Stok Bahan', 'box'],
  ['—', 'Operasional'],
  ['antrean.html', 'Layar Antrean (TV)', 'clock'],
  ['booking', 'Booking', 'calendar'],
  ['kas', 'Kas Harian', 'cash'],
  ['persetujuan', 'Persetujuan', 'shield', 'admin'],
  ['pelanggan', 'Pelanggan', 'users'],
  ['kendaraan', 'Riwayat Kendaraan', 'car'],
  ['mekanik', 'Tim Lapangan', 'user'],
  ['—', 'Keuangan'],
  ['laporan', 'Laporan', 'chart'],
  ['pengeluaran', 'Pengeluaran', 'wallet'],
  ['piutang', 'Piutang & Hutang', 'receipt'],
  ['supplier', 'Supplier', 'users', 'admin'],
  ['komisi', 'Komisi Tim', 'percent', 'admin'],
  ['penggajian', 'Penggajian', 'wallet', 'admin'],
  ['gaji', 'Gaji Saya', 'cash', 'karyawan'],
  ['—', 'Sistem'],
  ['aktivitas', 'Aktivitas', 'history', 'admin'],
  ['pengaturan', 'Pengaturan', 'sliders'],
  ['panduan', 'Panduan', 'help'],
];
const NAV_MEK = [
  ['saya', 'Beranda', 'dashboard'],
  ['pekerjaan', 'Pekerjaan Saya', 'wrench'],
  ['penghasilan', 'Gaji & Komisi', 'wallet'],
  ['akun', 'Akun Saya', 'user'],
  ['panduan', 'Panduan', 'help'],
];

/* =========================================================
   UI HELPER
   ========================================================= */
function toast(msg, type = 'ok') {
  const t = $('#toast');
  t.textContent = type === 'err' ? cleanMsg(msg) : msg;
  t.className = 'toast show ' + type;
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.className = 'toast'), 2800);
}

function formData(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.type === 'number') o[el.name] = el.value === '' ? 0 : Number(el.value);
    else o[el.name] = el.value.trim();
  }
  return o;
}

function modal({ title, body, submit = 'Simpan', wide = false, hideSubmit = false, danger = false, onSubmit, onOpen, onClose }) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<form class="modal ${wide ? 'wide' : ''}" novalidate>
    <div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="icon-btn" data-close aria-label="Tutup">${icon('x')}</button></div>
    <div class="modal-body">${body}</div>
    <div class="modal-foot"><button type="button" class="btn ghost" data-close>${hideSubmit ? 'Tutup' : 'Batal'}</button>${hideSubmit ? '' : `<button class="btn ${danger ? 'danger-solid' : 'primary'}" type="submit">${esc(submit)}</button>`}</div>
  </form>`;
  $('#modalRoot').appendChild(wrap);
  const form = wrap.querySelector('form');
  const close = () => { if (!wrap.isConnected) return; wrap.remove(); onClose?.(); };
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.checkValidity()) { form.reportValidity(); return; }
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const r = await onSubmit?.(formData(form), form);
      if (r !== false) close();
    } catch (err) {
      console.error(err);
      toast(err.message || 'Gagal menyimpan', 'err');
    } finally { btn.disabled = false; }
  });
  onOpen?.(form, close);
  setTimeout(() => form.querySelector('.modal-body input:not([type=hidden]):not([readonly]), .modal-body select, .modal-body textarea')?.focus(), 60);
  return { form, close };
}

function confirmBox(message, ok = 'Ya, lanjutkan', danger = false) {
  return new Promise((res) => {
    let done = false;
    modal({
      title: 'Konfirmasi', submit: ok, danger,
      body: `<p class="confirm-msg">${esc(message)}</p>`,
      onSubmit: () => { done = true; res(true); },
      onClose: () => { if (!done) res(false); },
    });
  });
}

// Setiap penghapusan data wajib memasukkan kata sandi akun yang sedang login
function confirmDelete(message, ok = 'Hapus') {
  return new Promise((res) => {
    let done = false;
    modal({
      title: 'Konfirmasi Hapus', submit: ok, danger: true,
      body: `<p class="confirm-msg">${esc(message)}</p>
        <label class="field full"><span>Kata sandi Anda</span><input type="password" name="pw" required autocomplete="current-password" placeholder="Masukkan kata sandi untuk melanjutkan"></label>
        <p class="muted small">${icon('shield')} Demi keamanan, setiap penghapusan data wajib dikonfirmasi dengan kata sandi.</p>`,
      onOpen(form) { setTimeout(() => form.pw.focus(), 60); },
      onSubmit: async (_, form) => {
        try { await db.verifyPassword(form.pw.value); }
        catch (e) {
          const m = String(e?.code || e?.message || '');
          toast(/too-many/i.test(m) ? 'Terlalu banyak percobaan. Tunggu beberapa menit.' : /wrong-password|invalid-credential|invalid-login|mismatch/i.test(m) ? 'Kata sandi salah' : cleanMsg(e), 'err');
          form.pw.value = ''; form.pw.focus(); return false;
        }
        done = true; res(true);
      },
      onClose: () => { if (!done) res(false); },
    });
  });
}

function field(f, v) {
  const val = v ?? f.default ?? '';
  const req = f.required ? 'required' : '';
  const cls = `field ${f.full ? 'full' : ''}`;
  const lab = `<span>${esc(f.label)}${f.required ? ' <b class="req">*</b>' : ''}</span>`;
  if (f.type === 'checkbox')
    return `<label class="check ${f.full ? 'full' : ''}"><input type="checkbox" name="${f.name}" ${val === '' ? (f.default ? 'checked' : '') : val ? 'checked' : ''}> ${esc(f.label)}</label>`;
  let input;
  if (f.type === 'textarea')
    input = `<textarea name="${f.name}" rows="${f.rows || 3}" ${req} placeholder="${esc(f.placeholder || '')}">${esc(val)}</textarea>`;
  else if (f.type === 'select')
    input = `<select name="${f.name}" ${req}>${f.options.map((o) => {
      const [ov, ol] = Array.isArray(o) ? o : [o, o];
      return `<option value="${esc(ov)}" ${String(ov) === String(val) ? 'selected' : ''}>${esc(ol)}</option>`;
    }).join('')}</select>`;
  else
    input = `<input type="${f.type || 'text'}" name="${f.name}" value="${esc(val)}" ${req} ${f.type === 'number' ? `min="${f.min ?? 0}" step="${f.step || 1}"` : ''} ${f.attrs || ''} placeholder="${esc(f.placeholder || '')}">`;
  return `<label class="${cls}">${lab}${input}${f.help ? `<small>${esc(f.help)}</small>` : ''}</label>`;
}
const fieldsHTML = (fs, obj = {}) => `<div class="grid-form">${fs.map((f) => field(f, obj[f.name])).join('')}</div>`;

function table(cols, rows, { rowHref } = {}) {
  return `<div class="table-wrap"><table class="tbl"><thead><tr>${cols.map((c) => `<th class="${c.cls || ''}">${esc(c.label)}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r) => `<tr ${rowHref ? `data-href="${rowHref(r)}" class="clickable"` : ''}>${cols.map((c) => `<td class="${c.cls || ''}" data-label="${esc(c.label)}"><div class="cell">${c.render(r)}</div></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

const kpi = (label, value, ic, sub = '', hl = false) =>
  `<div class="kpi ${hl ? 'hl' : ''}"><div class="lbl">${icon(ic)}${esc(label)}</div><div class="val">${value}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>`;

function setTitle(t, actions = '') {
  $('#pageTitle').textContent = t;
  $('#topActions').innerHTML = actions;
  document.title = `${t} · ${S.settings.nama || 'AM Doorsmeer'}`;
}
function setBadge(route, n) {
  const b = $(`#nav a[data-r="${route}"] .badge`);
  if (b) { b.textContent = n; b.hidden = !n; }
}

/* ---------- Helper kuota, error & audit ---------- */
const ACTIVE = ['antri', 'dikerjakan', 'selesai'];
// Kolom bantu pada work order agar portal mekanik cukup memakai query "sama dengan"
// (tidak butuh index komposit di Firebase): aktif, bulanMasuk (YYYY-MM), bulanBayar (YYYY-MM)
const monthOf = (iso) => (iso ? dayKey(iso).slice(0, 7) : '');
const orderKeys = (o) => ({
  aktif: ACTIVE.includes(o.status),
  bulanMasuk: monthOf(o.createdAt || nowISO()),
  bulanBayar: o.status === 'lunas' ? monthOf(o.paidAt) : '',
});
// Daftar bulan "YYYY-MM" dalam rentang tanggal
function monthsBetween(from, to) {
  const out = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const [y2, m2] = to.slice(0, 7).split('-').map(Number);
  while (y < y2 || (y === y2 && m <= m2)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } if (out.length > 36) break; }
  return out;
}
// Pantau data milik mekanik untuk beberapa bulan sekaligus (realtime), gabungkan hasilnya
function watchMechMonths(mid, field, months, cb, onErr) {
  const parts = {};
  const subs = months.map((mo) => db.watchQ('orders', [['mechanicId', '==', mid], [field, '==', mo]], (rows) => {
    parts[mo] = rows;
    if (Object.keys(parts).length === months.length) cb(Object.values(parts).flat());
  }, onErr));
  return () => subs.forEach((u) => u?.());
}

// Rapikan data lama sekali saja (otomatis saat Admin/Management login; kasir sekali per perangkat)
async function autoMigrate() {
  if (isMekanik()) return;
  const VER = 5;
  try {
    const m = await db.get('settings', 'migrasi');
    const cur = m?.versi || 0;
    if (cur >= VER) return;
    if (!isAdmin() && localStorage.getItem('am_mig') === String(VER)) return;
    let n = 0;
    if (cur < 2 && localStorage.getItem('am_mig') !== '2') {
      for (const o of await db.list('orders')) {
        const k = orderKeys(o), patch = {};
        if (o.aktif !== k.aktif) patch.aktif = k.aktif;
        if ((o.bulanMasuk || '') !== k.bulanMasuk) patch.bulanMasuk = k.bulanMasuk;
        if ((o.bulanBayar || '') !== k.bulanBayar) patch.bulanBayar = k.bulanBayar;
        if (!o.nopolKey && o.nopol) patch.nopolKey = normPlate(o.nopol);
        if (Object.keys(patch).length) { await db.update('orders', o.id, patch); n++; }
      }
      for (const v of await db.list('vehicles')) if (!v.nopolKey && v.nopol) { await db.update('vehicles', v.id, { nopolKey: normPlate(v.nopol) }); n++; }
      for (const c of await db.list('customers')) if (c.namaKey === undefined || c.hpKey === undefined) { await db.update('customers', c.id, custKeys(c)); n++; }
    }
    if (isAdmin()) {
      // gaji pokok mekanik → payroll (tidak terbaca kasir)
      for (const mk of await db.list('mechanics')) {
        if (mk.gajiPokok === undefined) continue;
        const ex = await db.get('payroll', payKeyMek(mk.id)).catch(() => null);
        if (!ex) await db.set('payroll', payKeyMek(mk.id), { gajiPokok: Number(mk.gajiPokok) || 0, nama: mk.nama, peran: 'Mekanik' });
        await db.unset('mechanics', mk.id, ['gajiPokok']); n++;
      }
      if (cur < 4) {
        const last = {};
        for (const o of await db.find('orders', [['status', '==', 'lunas']])) {
          if (isJual(o) || unitOf(o) !== 'bengkel' || !o.vehicleId || !o.paidAt) continue;
          if (!last[o.vehicleId] || last[o.vehicleId].paidAt < o.paidAt) last[o.vehicleId] = o;
        }
        for (const v of await db.list('vehicles')) {
          const o = last[v.id];
          if (o && (v.servisTerakhir || '') < o.paidAt) { await db.update('vehicles', v.id, vehServisPatch(o)); n++; }
        }
      }
      if (cur < 5) {
        const cat = await partCats(), acc = {};
        const lunasAll = (await db.find('orders', [['status', '==', 'lunas']])).filter((o) => o.vehicleId && !isJual(o) && unitOf(o) !== 'kopi' && o.paidAt).sort((a, b) => a.paidAt.localeCompare(b.paidAt));
        for (const o of lunasAll) acc[o.vehicleId] = { ...(acc[o.vehicleId] || {}), ...vehVisitPatch(o, cat) };
        for (const [vid, p] of Object.entries(acc)) { await db.update('vehicles', vid, p).catch(() => {}); n++; }
      }
      await db.set('settings', 'migrasi', { versi: VER, at: nowISO(), oleh: S.staff?.nama || '', jumlah: n });
    }
    try { localStorage.setItem('am_mig', String(isAdmin() ? VER : 2)); } catch {}
    if (n) audit('Perapian data otomatis', `${n} data`);
  } catch (e) { console.warn('migrasi', e); }
}
// "YYYY-MM-DD" (jam lokal) → rentang ISO untuk query Firestore
const rangeISO = (from, to) => [new Date(from + 'T00:00:00').toISOString(), new Date(to + 'T23:59:59.999').toISOString()];
// Pesan error; bila Firestore meminta index, tampilkan tombol pembuatnya
function errHTML(e) {
  const m = String(e?.message || e || 'Terjadi kesalahan');
  const url = (m.match(/https:\/\/console\.firebase\.google\.com\S+/) || [])[0];
  if (!url) return `<div class="hint err m">${esc(cleanMsg(m))}</div>`;
  return `<div class="hint err m idx-hint"><b>Database perlu index tambahan untuk tampilan ini (sekali saja).</b><br>
    ${isAdmin() ? 'Tombol di bawah membuka konsol database — pastikan Anda login dengan akun Google pemilik sistem.' : 'Minta <b>Management</b> membuat index ini di Firebase Console (lihat menu Panduan › Masalah umum).'}
    <br><a class="btn sm primary" href="${esc(url)}" target="_blank" rel="noopener">Buat index sekarang</a><br><small>Setelah index aktif (±2–5 menit), muat ulang halaman.</small></div>`;
}
// Jejak aktivitas: dicatat diam-diam, tidak bisa diubah/dihapus siapa pun
function audit(aksi, target = '', detail = '') {
  if (!S.user || !S.staff) return;
  db.add('auditLogs', {
    at: nowISO(), uid: S.user.uid, nama: S.staff.nama || '', role: S.staff.role || '', aksi,
    target: String(target ?? '').slice(0, 140), detail: (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 600),
  }).catch(() => {});
}
// Nama perangkat ringkas untuk jejak login, mis. "Android · Chrome"
function deviceName() {
  const u = navigator.userAgent;
  const os = /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iPhone/iPad' : /Windows/.test(u) ? 'Windows' : /Mac OS/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : 'Perangkat lain';
  const br = /Edg\//.test(u) ? 'Edge' : /SamsungBrowser/.test(u) ? 'Samsung Internet' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'Browser';
  const pwa = matchMedia('(display-mode: standalone)').matches ? ' · aplikasi terpasang' : '';
  return `${os} · ${br}${pwa}`;
}
const diffText = (a, b, keys, labels = {}) => keys.filter((k) => String(a?.[k] ?? '') !== String(b?.[k] ?? ''))
  .map((k) => `${labels[k] || k}: ${a?.[k] ?? '-'} → ${b?.[k] ?? '-'}`).join('; ');

// Riwayat versi (tombol di samping copyright)
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-changelog]')) return;
  modal({
    title: 'Riwayat Versi', hideSubmit: true,
    body: `<div class="changelog">${CHANGELOG.map((c, i) => `<section class="${i === 0 ? 'now' : ''}"><div class="cl-head"><b>v${c.v}</b><span>${esc(c.d)}</span>${i === 0 ? '<em>Terbaru</em>' : ''}</div>
      <ul>${c.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>`).join('')}</div><p class="muted small center">Copyright © SRISP 2026</p>`,
  });
});
$$('[data-ver]').forEach((el) => (el.textContent = 'v' + VERSION));

// Klik baris tabel → buka detail
document.addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-href]');
  if (tr && !e.target.closest('a,button,input,select,label')) location.hash = tr.dataset.href;
});

/* =========================================================
   AUTH & BOOT
   ========================================================= */
function showLogin({ notStaff } = {}) {
  $('#app').classList.add('hidden');
  $('#login').classList.remove('hidden');
  const f = $('#loginForm');
  const msg = $('#loginMsg');
  $$('.login-fields', f).forEach((el) => (el.hidden = !!notStaff));
  if (notStaff) {
    msg.innerHTML = `<div class="hint warn"><b>Akun belum terdaftar sebagai staf.</b><br>
      Minta Management menambahkan akun ini di menu Pengaturan › Staf, dengan kode berikut:
      <div class="copy-row"><input readonly value="${esc(notStaff.uid)}"><button type="button" class="btn sm" id="cpUid">Salin</button></div>
      <button type="button" class="btn block" id="outBtn">${icon('logout')} Keluar</button></div>`;
    $('#cpUid').onclick = () => { navigator.clipboard?.writeText(notStaff.uid); toast('UID disalin'); };
    $('#outBtn').onclick = () => db.logout();
  } else if (db.demo) {
    msg.innerHTML = `<div class="hint">Mode demo aktif — data tersimpan di browser ini. Klik <b>Masuk</b> untuk mencoba sebagai Admin.<br><small>Akun demo lain: <b>kasir@amdoorsmeer.id</b> (Kasir), <b>mekanik@amdoorsmeer.id</b> (Mekanik), <b>pencuci@amdoorsmeer.id</b> (Pencuci) — kata sandi bebas.</small></div>`;
    f.email.value ||= 'demo@amdoorsmeer.id';
    f.password.value ||= 'demo123';
  } else msg.innerHTML = '';
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector('[type=submit]');
  btn.disabled = true;
  try { await db.login(f.email.value.trim(), f.password.value); }
  catch (err) {
    $('#loginMsg').innerHTML = `<div class="hint err">${esc(loginError(err))}</div>`;
  } finally { btn.disabled = false; }
});
function loginError(err) {
  const code = err.code || '';
  return /invalid-credential|wrong-password|user-not-found|invalid-email|invalid-login/.test(code) ? 'Email atau kata sandi salah.'
    : /too-many-requests/.test(code) ? 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.'
    : /network/.test(code) ? 'Tidak ada koneksi internet.' : cleanMsg(err.message || 'Gagal masuk');
}
$('#adminBtn').addEventListener('click', () => {
  const masked = SUPER.replace(/^(.{4}).*(@.*)$/, '$1••••••$2');
  modal({
    title: 'Login Management', submit: 'Masuk',
    body: `<div class="admin-head">${icon('shield')}<div><b>Akses Management</b><small>${esc(masked)}</small></div></div>
      <label class="field"><span>Kata sandi management</span><div class="pw-wrap"><input type="password" name="password" required autocomplete="current-password"><button type="button" class="pw-eye" tabindex="-1">${icon('eye')}</button></div></label>
      <div id="adminMsg"></div>`,
    onOpen(form) { bindEye(form); },
    onSubmit: async (d, form) => {
      try { await db.login(SUPERADMIN_EMAIL, d.password); }
      catch (err) { $('#adminMsg', form).innerHTML = `<div class="hint err">${esc(loginError(err))}</div>`; return false; }
    },
  });
});
function bindEye(root) {
  $$('.pw-eye', root).forEach((b) => (b.onclick = () => { const i = b.previousElementSibling; i.type = i.type === 'password' ? 'text' : 'password'; }));
}
bindEye($('#loginForm'));
$('#forgotBtn').addEventListener('click', async () => {
  const email = $('#loginForm').email.value.trim();
  if (!email) return toast('Isi email terlebih dahulu', 'err');
  try { await db.resetPassword(email); toast('Tautan reset kata sandi dikirim ke ' + email); }
  catch (err) { toast(err.message, 'err'); }
});

function showApp() {
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  const nav = isMekanik() ? NAV_MEK : NAV.filter((n) => (n[3] !== 'admin' || isAdmin()) && (n[3] !== 'karyawan' || !isSuper())).map((n) => (n[0] === 'pengaturan' && !isAdmin() ? ['pengaturan', 'Akun Saya', 'user'] : n))
    .filter((n, i, a) => n[0] !== '—' || (a[i + 1] && a[i + 1][0] !== '—'));
  $('#nav').innerHTML = nav.map(([r, l, ic]) => (r === '—' ? `<div class="nav-group">${esc(l)}</div>` : (r.endsWith('.html') ? `<a href="${r}" target="_blank" rel="noopener">${icon(ic)}<span>${l}</span></a>` : `<a href="#${r}" data-r="${r}">${icon(ic)}<span>${l}</span><b class="badge" hidden></b></a>`))).join('');
  const nm = S.staff?.nama || S.user.email;
  $('#userBox').innerHTML = `<div class="avatar">${esc(nm.charAt(0).toUpperCase())}</div>
    <div class="who"><b>${esc(nm)}</b><small>${roleLabel(S.staff?.role, S.staff?.bagian)}</small></div>
    <button class="icon-btn light" id="sideInstall" data-install title="Install aplikasi" hidden>${icon('download')}</button>
    <button class="icon-btn light" id="logoutBtn" title="Keluar">${icon('logout')}</button>`;
  const ib = $('#sideInstall'); if (ib) ib.hidden = !canInstall();
  $('#logoutBtn').onclick = async () => {
    if (!(await confirmBox('Keluar dari aplikasi?', 'Keluar'))) return;
    audit('Keluar aplikasi');
    S.bookWatch?.(); S.bookWatch = null; S.apprWatch?.(); S.apprWatch = null;
    S.kasWatch?.(); S.kasWatch = null; S.corWatch?.(); S.corWatch = null; clearInterval(S.kasTimer); S.kas = null; S.kasPrompted = false;
    const tk = localStorage.getItem('am_push');
    if (tk) { await db.remove('pushTokens', tk).catch(() => {}); localStorage.removeItem('am_push'); }
    db.logout();
  };
  if (!isMekanik()) { refreshBadges(); startBookingWatch(); startKasWatch(); }
  if (isAdmin()) startApprovalWatch();
}

// Badge menu: antrean per unit, tagihan siap bayar (Kasir), pesanan barista
async function refreshBadges() {
  try { badgeFromActive(await db.find('orders', [['status', 'in', [...ACTIVE, 'draft']]])); } catch {}
  try { setBadge('barista', await db.count('orders', [['saji', 'in', ['baru', 'dibuat']]])); } catch {}
}
function badgeFromActive(act) {
  const by = (u) => act.filter((o) => unitOf(o) === u && o.status !== 'draft').length;
  setBadge('servis', by('bengkel')); setBadge('cuci', by('cuci')); setBadge('kopi', by('kopi'));
  setBadge('kasir', act.filter(canPayO).length);
}

/* ---------- Notifikasi booking masuk ---------- */
function startBookingWatch() {
  S.bookWatch?.();
  let known = null;
  S.bookWatch = db.watchQ('bookings', [['status', '==', 'baru']], (rows) => {
    setBadge('booking', rows.length);
    try { navigator.setAppBadge?.(rows.length || 0); } catch {}
    if (known) {
      const fresh = rows.filter((r) => !known.has(r.id));
      if (fresh.length) notifyBooking(fresh);
    }
    known = new Set(rows.map((r) => r.id));
  }, () => {});
}
function beep() {
  try {
    const C = window.AudioContext || window.webkitAudioContext;
    const ctx = new C();
    [0, 0.2, 0.4].forEach((t0, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = i === 2 ? 1320 : 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t0);
      g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t0 + 0.16);
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t0); o.stop(ctx.currentTime + t0 + 0.17);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch {}
}
async function showSysNotif(title, body, tag, url = './index.html#booking') {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const opt = { body, icon: 'icon-192.png', badge: 'icon-192.png', tag, renotify: true, vibrate: [200, 100, 200], data: { url } };
    if (reg) await reg.showNotification(title, opt); else new Notification(title, opt);
    return true;
  } catch { return false; }
}
async function notifyBooking(list) {
  const b = list[0];
  const title = list.length > 1 ? `${list.length} booking servis baru` : `Booking baru: ${b.nama}`;
  const body = list.length > 1 ? list.map((x) => `${x.nama} (${x.nopol})`).join(', ') : `${b.nopol} · ${fmtDate(b.tanggal)} ${b.jam || ''} — ${b.keluhan || ''}`;
  beep();
  toast('🔔 ' + title);
  showSysNotif(title, body, 'booking-' + b.id);
  if ((location.hash || '').startsWith('#booking') || (location.hash || '#dashboard') === '#dashboard') router();
}
const notifState = () => (!('Notification' in window) ? 'unsupported' : Notification.permission);
async function enableNotifications() {
  if (!('Notification' in window)) throw new Error('Browser ini tidak mendukung notifikasi. Di iPhone, install aplikasi ke Layar Utama dulu (iOS 16.4+).');
  const p = await Notification.requestPermission();
  if (p !== 'granted') throw new Error('Izin notifikasi ditolak. Izinkan dari pengaturan browser / situs.');
  if (!VAPID_KEY || db.demo) return false;
  const reg = await navigator.serviceWorker.ready;
  const token = await db.pushToken(VAPID_KEY, reg);
  await db.set('pushTokens', token, { uid: S.user.uid, nama: S.staff?.nama || '', role: S.staff?.role || '', ua: navigator.userAgent.slice(0, 120) });
  localStorage.setItem('am_push', token);
  return true;
}

const layout = $('#app');
const closeDrawer = () => layout.classList.remove('drawer');
$('#menuBtn').onclick = () => layout.classList.add('drawer');
$('#scrim').onclick = closeDrawer;

async function start() {
  try { await db.init(); }
  catch (e) {
    $('#boot').innerHTML = `<div class="hint err">Gagal terhubung ke server.<br>Periksa koneksi internet lalu muat ulang halaman.</div>`;
    return;
  }
  db.onAuth(async (user) => {
    $('#boot').classList.add('hidden');
    S.user = user;
    if (!user) { S.staff = null; return showLogin(); }
    if (SUPER && (user.email || '').toLowerCase() === SUPER) {
      S.staff = { id: user.uid, nama: 'Management', email: user.email, role: 'superadmin' };
      db.set('staff', user.uid, { nama: 'Management', email: user.email, role: 'superadmin' }).catch(() => {});
    } else {
      try { S.staff = await db.get('staff', user.uid); } catch { S.staff = null; }
      if (S.staff) S.staff.nama = showName(S.staff.nama);
    }
    if (!S.staff) return showLogin({ notStaff: user });
    try { S.settings = { ...DEFAULT_SETTINGS, ...((await db.get('settings', 'bengkel')) || {}) }; }
    catch { S.settings = { ...DEFAULT_SETTINGS }; }
    showApp();
    router();
    setTimeout(autoMigrate, 1500);
    if (!sessionStorage.getItem('am_in_' + user.uid)) { try { sessionStorage.setItem('am_in_' + user.uid, '1'); } catch {} audit('Masuk aplikasi', roleLabel(S.staff.role), deviceName()); }
  });
}
window.addEventListener('hashchange', () => { if (S.staff) router(); });

/* =========================================================
   ROUTER
   ========================================================= */
const routes = {
  dashboard: pageDashboard,
  kasir: pageKasir,
  cuci: () => pageOrders('cuci'),
  'cuci-baru': pageWashNew,
  paket: pagePaket,
  kopi: pageKopi,
  'kopi-pesanan': () => pageOrders('kopi'),
  barista: pageBarista,
  menu: pageMenu,
  kendaraan: (p) => (p ? pageVehicle(p) : pageVehicles()),
  bahan: pageBahan,
  piutang: pagePiutang,
  supplier: pageSupplier,
  servis: () => pageOrders('bengkel'),
  'servis-baru': pageOrderNew,
  order: pageOrder,
  booking: pageBookings,
  pelanggan: pageCustomers,
  sparepart: pageParts,
  jasa: pageJasa,
  mekanik: pageMechanics,
  laporan: pageReport,
  pengeluaran: pageExpenses,
  komisi: pageKomisi,
  aktivitas: pageAudit,
  jual: pageSaleNew,
  penggajian: pagePayroll,
  kas: pageKas,
  pengingat: pageReminder,
  gaji: pageMyPay,
  persetujuan: pageApprovals,
  panduan: pageGuide,
  pengaturan: pageSettings,
};
const navOf = { 'servis-baru': 'servis', 'cuci-baru': 'cuci', 'kopi-pesanan': 'kopi' };

const routesMek = { saya: pageMekHome, pekerjaan: pageMekJobs, penghasilan: pageMekPay, akun: pageMekAccount, panduan: pageGuide };
// Tombol "?" di pojok atas → bagian panduan yang sesuai halaman
const HELP_OF = { bahan: 'bahan', piutang: 'piutang', supplier: 'piutang', kendaraan: 'kendaraan', kasir: 'kasir', cuci: 'cuci', 'cuci-baru': 'cuci', paket: 'paket', kopi: 'kopi', 'kopi-pesanan': 'kopi', barista: 'barista', menu: 'menu', dashboard: 'dashboard', servis: 'servis', 'servis-baru': 'servis', order: 'servis', booking: 'booking', pelanggan: 'pelanggan',
  sparepart: 'sparepart', jasa: 'jasa', jual: 'jual', persetujuan: 'persetujuan', kas: 'kas', pengingat: 'pengingat', penggajian: 'gaji-admin', gaji: 'gaji-saya', mekanik: 'mekanik-admin', laporan: 'laporan', pengeluaran: 'pengeluaran', komisi: 'komisi', aktivitas: 'aktivitas',
  saya: 'mek-beranda', pekerjaan: 'mek-pekerjaan', penghasilan: 'mek-gaji', akun: 'akun' };
async function router() {
  S.unsub?.(); S.unsub = null;
  const table = isMekanik() ? routesMek : routes;
  const home = isMekanik() ? 'saya' : 'dashboard';
  const [r, param] = (location.hash.slice(1) || home).split('/');
  const fn = table[r] || table[home];
  let active = navOf[r] || (table[r] ? r : home);
  if (r === 'order' && param) active = S.lastList || 'servis';
  const hb = $('#helpBtn');
  if (hb) { const sec = r === 'pengaturan' ? (isAdmin() ? 'pengaturan' : 'akun') : HELP_OF[r] || ''; hb.href = '#panduan' + (sec ? '/' + sec : ''); hb.hidden = r === 'panduan'; }
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.r === active));
  closeDrawer();
  $('#topActions').innerHTML = '';
  view.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
  try { await fn(param ? decodeURIComponent(param) : undefined); }
  catch (e) {
    console.error(e);
    view.innerHTML = /permission/i.test(e.message) ? `<div class="hint err">Akses ditolak untuk halaman ini. Hubungi Management bila ini keliru.</div>` : errHTML(e);
  }
  window.scrollTo(0, 0);
}

/* =========================================================
   DASHBOARD
   ========================================================= */
// Kartu ringkasan Dashboard yang bisa diketuk → rincian
const kpiClick = (k, html) => html.replace('<div class="kpi', `<div data-k="${k}" role="button" tabindex="0" title="Ketuk untuk melihat rincian" class="kpi click`).replace('</div></div>', `</div><span class="kpi-go">${icon('back')}</span></div>`);
const whoCell = (o) => (unitOf(o) === 'kopi' ? `${unitBadge('kopi')}<div class="small">${esc(o.customerNama || 'Tamu')}${o.meja ? ' · meja ' + esc(o.meja) : ''}</div>`
  : isJual(o) ? `<span class="sale-badge sm">${icon('cart')}Penjualan</span><div class="small">${esc(o.customerNama || 'Umum')}</div>`
  : `${plate(o.nopol)}<div class="small">${unitBadge(unitOf(o))} ${esc(o.kendaraan || '')} · ${esc(o.customerNama || '')}</div>`);
function dashDetail(k, { lunas, masuk, aktif, bookBaru, ready }) {
  const jam = (iso) => (iso ? new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-');
  const closeOnNav = (form, close) => form.addEventListener('click', (e) => { if (e.target.closest('a[href^="#"], tr[data-href]')) setTimeout(close, 0); });
  if (k === 'rev') {
    const per = {};
    lunas.forEach((o) => { const m = o.metodeBayar || '-'; per[m] = per[m] || { n: 0, t: 0 }; per[m].n++; per[m].t += Number(o.total) || 0; });
    const nTrx = new Set(lunas.map((o) => o.billId || o.id)).size;
    return modal({
      title: 'Pendapatan Hari Ini', hideSubmit: true, wide: true, onOpen: closeOnNav,
      body: `<div class="pay-total"><span>${nTrx} pembayaran · ${lunas.length} tagihan</span><strong>${rp(sum(lunas, (o) => o.total))}</strong></div>
        <div class="grid-2 top0">
          <div class="pl"><div class="pl-row sub"><span>Per unit usaha</span><span></span></div>
            ${UNIT_KEYS.map((u) => { const xs = lunas.filter((o) => unitOf(o) === u); return `<div class="pl-row"><span>${unitBadge(u)} <small>${xs.length}</small></span><span>${rp(sum(xs, (o) => o.total))}</span></div>`; }).join('')}</div>
          <div class="pl"><div class="pl-row sub"><span>Per metode bayar</span><span></span></div>
            ${Object.entries(per).sort((a, b) => b[1].t - a[1].t).map(([m, v]) => `<div class="pl-row"><span>${esc(m)} (${v.n})</span><span>${rp(v.t)}</span></div>`).join('') || '<p class="muted small">-</p>'}</div>
        </div>
        ${lunas.length ? table([
          { label: 'Jam', render: (o) => `<b>${jam(o.paidAt)}</b><div class="muted small">${esc(o.no)}${o.billNo ? '<br>' + esc(o.billNo) : ''}</div>` },
          { label: 'Transaksi', render: whoCell },
          { label: 'Metode', render: (o) => esc(o.metodeBayar || '-') + `<div class="muted small">${esc(showName(o.kasir) || '')}</div>` },
          { label: 'Total', cls: 'r', render: (o) => `<b>${rp(o.total)}</b>` },
        ], [...lunas].sort((a, b) => (b.paidAt || '').localeCompare(a.paidAt || '')), { rowHref: (o) => `#order/${o.id}` }) : empty('Belum ada transaksi lunas hari ini.')}
        <div class="btn-row wrap">${isAdmin() ? `<a class="btn sm" href="#laporan">${icon('chart')}Laporan lengkap</a>` : ''}<a class="btn sm ghost" href="#kas">${icon('cash')}Kas Harian</a></div>`,
    });
  }
  if (k === 'ready') return modal({
    title: 'Siap Dibayar di Kasir', hideSubmit: true, wide: true, onOpen: closeOnNav,
    body: (ready.length ? table([
      { label: 'No.', render: (o) => `<b>${esc(o.no)}</b><div class="muted small">${timeAgo(o.selesaiAt || o.createdAt)}</div>` },
      { label: 'Transaksi', render: whoCell },
      { label: 'Total', cls: 'r', render: (o) => `<b>${rp(o.total)}</b>` },
    ], ready, { rowHref: (o) => `#order/${o.id}` }) : empty('Tidak ada tagihan yang menunggu dibayar.')) + `<div class="btn-row"><a class="btn sm primary" href="#kasir">${icon('kasir')}Buka Kasir</a></div>`,
  });
  if (k === 'in') return modal({
    title: 'Kendaraan Masuk Hari Ini', hideSubmit: true, wide: true, onOpen: closeOnNav,
    body: masuk.length ? table([
      { label: 'Masuk', render: (o) => `<b>${jam(o.createdAt)}</b><div class="muted small">${esc(o.no)}</div>` },
      { label: 'Kendaraan', render: whoCell },
      { label: 'Pekerjaan', render: (o) => `<span class="small">${esc((o.items || []).map((i) => i.nama).join(', ') || o.keluhan || '-')}</span><div class="muted small">${esc(o.mechanicNama || 'Belum ditugaskan')}</div>` },
      { label: 'Status', render: (o) => chipO(o) + (o.status === 'lunas' ? `<div class="small">${rp(o.total)}</div>` : '') },
    ], [...masuk].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')), { rowHref: (o) => `#order/${o.id}` }) : empty('Belum ada kendaraan masuk hari ini.'),
  });
  if (k === 'book') return modal({
    title: 'Booking Baru', hideSubmit: true, wide: true, onOpen: closeOnNav,
    body: (bookBaru.length ? table([
      { label: 'Jadwal', render: (b) => `<b>${fmtDate(b.tanggal)}</b><div class="muted small">${esc(b.jam || '')}</div>` },
      { label: 'Layanan', render: (b) => unitBadge(b.layanan === 'cuci' ? 'cuci' : 'bengkel') },
      { label: 'Pelanggan', render: (b) => `<b>${esc(b.nama)}</b><div class="muted small">${esc(b.hp || '')}</div>` },
      { label: 'Kendaraan', render: (b) => `${plate(b.nopol)}<div class="small">${esc(b.kendaraan || '')}</div>` },
    ], [...bookBaru].sort((a, b) => `${a.tanggal}${a.jam}`.localeCompare(`${b.tanggal}${b.jam}`)), { rowHref: () => '#booking' }) : empty('Belum ada booking baru.'))
      + `<div class="btn-row"><a class="btn sm primary" href="#booking">${icon('calendar')}Proses di menu Booking</a></div>`,
  });
}

async function pageDashboard() {
  setTitle('Dashboard', `<a class="btn" href="#kopi">${icon('coffee')}<span>Kopi</span></a><a class="btn" href="#servis-baru">${icon('wrench')}<span>Servis</span></a><a class="btn primary" href="#cuci-baru">${icon('drop')}<span>Cuci Baru</span></a>`);
  const t = today();
  const [s0, e0] = rangeISO(t, t);
  const [aktifRaw, masukRaw, paidToday, parts, bookBaru, bookToday, mats] = await Promise.all([
    db.find('orders', [['status', 'in', [...ACTIVE, 'draft']]]),
    db.find('orders', [['createdAt', '>=', s0], ['createdAt', '<=', e0]]),
    db.find('orders', [['paidAt', '>=', s0], ['paidAt', '<=', e0]]),
    db.list('parts'),
    db.find('bookings', [['status', '==', 'baru']]),
    db.count('bookings', [['tanggal', '==', t]]),
    db.list('materials').catch(() => []),
  ]);
  scheduleBoard();
  countDue().then((n) => {
    setBadge('pengingat', n);
    const b = $('#dueBox'); if (b && n) b.innerHTML = `<div class="kas-strip">${icon('bell')}<span><b>${n} pelanggan bengkel</b> sudah waktunya servis — kirim pengingat WhatsApp.</span><a href="#pengingat">Pengingat Servis →</a></div>`;
  }).catch(() => {});
  badgeFromActive(aktifRaw);
  const rank = { selesai: 0, dikerjakan: 1, antri: 2 };
  const aktif = aktifRaw.filter((o) => o.status !== 'draft').sort((a, b) => rank[a.status] - rank[b.status] || (a.createdAt || '').localeCompare(b.createdAt || ''));
  const masuk = masukRaw.filter((o) => o.nopol && unitOf(o) !== 'kopi');
  const lunas = paidToday.filter((o) => o.status === 'lunas');
  const ready = aktifRaw.filter(canPayO);
  const low = [...parts.filter((p) => (Number(p.stok) || 0) <= (Number(p.stokMin) || 0)).map((p) => ({ ...p, u: 'bengkel', href: '#sparepart' })),
    ...mats.filter(isLowM).map((m) => ({ ...m, u: m.unit === 'cuci' ? 'cuci' : 'kopi', href: '#bahan' }))].sort((a, b) => a.stok - b.stok);
  const by = (u) => aktif.filter((o) => unitOf(o) === u);
  const revU = (u) => sum(lunas.filter((o) => unitOf(o) === u), (o) => o.total);
  setBadge('booking', bookBaru.length);

  const jam = new Date().getHours();
  const salam = jam < 11 ? 'Selamat pagi' : jam < 15 ? 'Selamat siang' : jam < 18 ? 'Selamat sore' : 'Selamat malam';
  const askNotif = notifState() === 'default' && !localStorage.getItem('am_notif_skip');
  const mNow = t.slice(0, 7), pday = paydayOf(mNow), dNow = +t.slice(8, 10);
  const gajian = isAdmin() && dNow >= pday - 3 ? (dNow === pday ? 'Hari ini gajian' : dNow < pday ? `Gajian ${pday - dNow} hari lagi (tgl ${pday})` : `Gajian tgl ${pday} sudah lewat`) : '';
  const qCard = (u, title, href, newHref) => {
    const xs = by(u);
    return `<section class="card unit-card u-${u}">
      <div class="card-head"><h2>${icon(UNITS[u].icon)}${title}</h2><div class="btn-row"><a class="btn sm" href="${newHref}">${icon('plus')}Baru</a><a href="${href}">Semua →</a></div></div>
      ${xs.length ? `<div class="queue">${xs.slice(0, 8).map(queueItem).join('')}</div>${xs.length > 8 ? `<p class="muted small">+${xs.length - 8} lainnya</p>` : ''}` : `<p class="muted small">${u === 'kopi' ? 'Tidak ada pesanan terbuka.' : 'Antrean kosong.'}</p>`}
    </section>`;
  };
  view.innerHTML = `
  <div class="greet"><div><h2>${salam}, ${esc(isSuper() ? 'Bos' : (S.staff?.nama || '').split(' ')[0])}</h2>
    <p class="muted">${new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div></div>
  ${askNotif ? `<div class="notif-ask">${icon('bell')}<div><b>Aktifkan notifikasi booking</b><small>HP/komputer ini akan berbunyi setiap ada booking online masuk.</small></div>
    <button class="btn sm primary" id="nAsk">Aktifkan</button><button class="icon-btn" id="nSkip" title="Nanti">${icon('x')}</button></div>` : ''}
  ${S.kas ? (kasStale(S.kas) ? `<div class="notif-ask warn">${icon('alert')}<div><b>Kas ${fmtDate(kasDay(S.kas))} belum ditutup</b><small>Tutup kas tersebut sebelum transaksi hari ini.</small></div><a class="btn sm primary" href="#kas">Tutup kas</a></div>`
      : `<div class="kas-strip">${icon('cash')}<span><b>Kas buka</b> sejak ${fmtDT(S.kas.openedAt).split(' ').pop()} · ${esc(showName(S.kas.kasirNama || S.kas.openedNama))}</span><a href="#kas">Kas Harian →</a></div>`)
    : `<div class="notif-ask">${icon('cash')}<div><b>Kas belum dibuka</b><small>${isKasir() ? 'Buka kas dulu agar bisa menerima pembayaran.' : 'Kasir belum membuka kas hari ini.'}</small></div><a class="btn sm primary" href="#kas">Buka kas</a></div>`}
  <div id="dueBox"></div>
  ${gajian ? `<div class="notif-ask">${icon('wallet')}<div><b>${gajian}</b><small>Bayar gaji pokok + komisi tim sekaligus di menu Penggajian.</small></div>
    <a class="btn sm primary" href="#penggajian">Buka Penggajian</a></div>` : ''}
  <div class="kpis">
    ${kpiClick('rev', kpi('Pendapatan hari ini', rp(sum(lunas, (o) => o.total)), 'cash', `Cuci ${rp(revU('cuci'))} · Bengkel ${rp(revU('bengkel'))} · Kopi ${rp(revU('kopi'))}`, true))}
    ${kpiClick('ready', kpi('Siap dibayar', ready.length, 'kasir', `${rp(sum(ready, (o) => o.total))} menunggu di kasir`))}
    ${kpiClick('in', kpi('Kendaraan masuk', masuk.length, 'car', `${masuk.filter((o) => unitOf(o) === 'cuci').length} cuci · ${masuk.filter((o) => unitOf(o) === 'bengkel').length} servis`))}
    ${kpiClick('book', kpi('Booking baru', bookBaru.length, 'calendar', `${bookToday} jadwal hari ini`))}
  </div>
  <form class="vh-quick" id="vhQ"><span>${icon('car')}</span><input name="p" placeholder="Cek riwayat kendaraan — ketik no. polisi" autocomplete="off" class="upper"><button class="btn sm primary">Cek</button></form>
  <div class="unit-cols">
    ${qCard('cuci', 'Antrean Cuci', '#cuci', '#cuci-baru')}
    ${qCard('bengkel', 'Bengkel', '#servis', '#servis-baru')}
    ${qCard('kopi', 'Coffee Shop', '#kopi-pesanan', '#kopi')}
  </div>
  <div class="grid-2">
    <section class="card">
      <div class="card-head"><h2>Stok Menipis</h2><a href="#bahan">Bahan →</a> <a href="#sparepart">Sparepart →</a></div>
      ${low.length ? `<ul class="mini-list">${low.slice(0, 10).map((p) => `<li><a href="${p.href}">${esc(p.nama)}<small>${UNITS[p.u].label}${p.kode ? ' · ' + esc(p.kode) : ''}</small></a><b class="low">${num(p.stok)} ${esc(p.satuan || '')}</b></li>`).join('')}</ul>` : '<p class="muted small">Semua stok sparepart & bahan aman.</p>'}
    </section>
    <section class="card">
      <div class="card-head"><h2>Booking Masuk</h2><a href="#booking">Kelola →</a></div>
      ${bookBaru.length ? `<ul class="mini-list">${bookBaru.sort((a, b) => (a.tanggal + a.jam).localeCompare(b.tanggal + b.jam)).slice(0, 6).map((b) => `<li><span>${esc(b.nama)}<small>${b.layanan === 'cuci' ? 'Cuci' : 'Servis'} · ${esc(b.nopol)} · ${esc(b.kendaraan || '')}</small></span><b>${fmtDate(b.tanggal)}<small>${esc(b.jam || '')}</small></b></li>`).join('')}</ul>` : '<p class="muted small">Belum ada booking baru.</p>'}
    </section>
  </div>`;
  $('#vhQ').onsubmit = async (e) => {
    e.preventDefault();
    const q = e.target.p.value.trim(); if (!q) return;
    const v = await findVehicle(q).catch(() => null);
    if (v) location.hash = '#kendaraan/' + v.id; else { S.vehQ = q; location.hash = '#kendaraan'; toast('No. polisi belum terdaftar — coba cari di daftar kendaraan', 'err'); }
  };
  const kpiOpen = (k) => dashDetail(k, { lunas, masuk, aktif, bookBaru, ready });
  $$('[data-k]').forEach((el) => {
    el.onclick = () => kpiOpen(el.dataset.k);
    el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); kpiOpen(el.dataset.k); } };
  });
  $('#nAsk') && ($('#nAsk').onclick = async () => {
    try { const push = await enableNotifications(); toast(push ? 'Notifikasi aktif (termasuk saat aplikasi ditutup)' : 'Notifikasi aktif saat aplikasi terbuka'); pageDashboard(); }
    catch (e) { toast(e.message, 'err'); }
  });
  $('#nSkip') && ($('#nSkip').onclick = () => { localStorage.setItem('am_notif_skip', '1'); $('.notif-ask')?.remove(); });
}

function queueItem(o) {
  const u = unitOf(o);
  if (u === 'kopi') return `<a class="q-item" href="#order/${o.id}" style="--c:${STATUS[o.status]?.color}">
    <span class="q-ic">${icon('coffee')}</span>
    <div class="q-main"><b>${esc(o.customerNama || 'Tamu')}${o.meja ? ' · meja ' + esc(o.meja) : ''}</b><small>${esc((o.items || []).map((i) => `${i.nama} ×${i.qty}`).join(', '))}</small></div>
    <div class="q-side">${o.saji ? chip(o.saji, SAJI) : ''}<small>${rp(o.total)}</small></div>
  </a>`;
  return `<a class="q-item" href="#order/${o.id}" style="--c:${STATUS[o.status]?.color}">
    ${plate(o.nopol)}
    <div class="q-main"><b>${esc(o.kendaraan || jenisLabel(o.jenisKendaraan) || '-')}</b><small>${esc(o.customerNama || '')} · ${esc(o.mechanicNama || 'Belum ditugaskan')}</small>
    <small class="q-kel">${esc(u === 'cuci' ? (o.items || []).map((i) => i.nama).join(', ') : o.keluhan || '')}</small></div>
    <div class="q-side">${chipO(o)}<small>${timeAgo(o.createdAt)}</small></div>
  </a>`;
}

/* =========================================================
   DAFTAR SERVIS / WORK ORDER
   ========================================================= */
// Cari motor berdasarkan no. polisi di SELURUH riwayat (pakai index nopolKey, hemat kuota)
async function findOrdersByPlate(q) {
  const k = normPlate(q);
  const forms = [...new Set([fmtPlate(q), plateCanon(q)])];
  const [a, b] = await Promise.all([db.find('orders', [['nopolKey', '==', k]]), db.find('orders', [['nopol', 'in', forms]])]);
  const m = new Map([...a, ...b].map((o) => [o.id, o]));
  return [...m.values()].sort((x, y) => (y.createdAt || '').localeCompare(x.createdAt || ''));
}

const markNav = (r) => $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.r === r));
// Daftar transaksi per unit: Doorsmeer (cuci), Bengkel (servis + jual sparepart), Coffee Shop (pesanan kopi)
async function pageOrders(unit = 'bengkel') {
  const U = UNITS[unit];
  S.lastList = unit === 'kopi' ? 'kopi' : U.list;
  const head = {
    cuci: [`Antrean Cuci`, `<a class="btn" href="#kasir">${icon('kasir')}<span>Kasir</span></a><a class="btn primary" href="#cuci-baru">${icon('plus')}<span>Cuci Baru</span></a>`],
    bengkel: ['Servis', `<a class="btn" href="#jual">${icon('cart')}<span>Jual Sparepart</span></a><a class="btn primary" href="#servis-baru">${icon('plus')}<span>Servis Baru</span></a>`],
    kopi: ['Pesanan Coffee Shop', `<a class="btn" href="#barista">${icon('clock')}<span>Papan Barista</span></a><a class="btn primary" href="#kopi">${icon('plus')}<span>Pesan</span></a>`],
  }[unit];
  setTitle(head[0], head[1]);
  const TABS = unit === 'kopi'
    ? [['aktif', 'Belum bayar'], ['lunas', 'Lunas'], ['batal', 'Batal'], ['semua', 'Semua']]
    : [['aktif', 'Aktif'], ['antri', 'Antri'], ['dikerjakan', unit === 'cuci' ? 'Dicuci' : 'Dikerjakan'], ['selesai', unit === 'cuci' ? 'Siap diambil' : 'Selesai'], ['lunas', 'Lunas'], ['batal', 'Batal'], ['semua', 'Semua']];
  const PERIOD_TABS = ['lunas', 'batal', 'semua'];
  const tabKey = 'orderTab_' + unit;
  if (!TABS.some(([k]) => k === S[tabKey])) S[tabKey] = 'aktif';
  const mine = (o) => unitOf(o) === unit;
  const activeAll = await db.find('orders', [['status', 'in', [...ACTIVE, 'draft']]]);
  badgeFromActive(activeAll);
  const active = activeAll.filter(mine);
  let periodRows = null, periodKey = '', allSearch = null;

  view.innerHTML = `
    <div class="tabs" id="tabs"></div>
    <div id="per" hidden>${periodPicker('today')}</div>
    <div class="toolbar">
      <div class="search">${icon('search')}<input id="q" type="search" placeholder="${unit === 'kopi' ? 'Cari nama, meja, no. pesanan…' : 'Cari no. polisi, nama, no. transaksi…'}"></div>
      <button class="btn sm" id="qAll" hidden>${icon('search')}Cari no. polisi di semua tanggal</button>
    </div>
    <div class="card flush" id="list"></div>`;

  const loadPeriod = async () => {
    const from = $('#dFrom').value, to = $('#dTo').value;
    const key = `${S[tabKey]}|${from}|${to}`;
    if (key === periodKey && periodRows) return;
    const [s0, e0] = rangeISO(from, to);
    $('#list').innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    periodRows = (S[tabKey] === 'lunas'
      ? await db.find('orders', [['paidAt', '>=', s0], ['paidAt', '<=', e0]])
      : await db.find('orders', [['createdAt', '>=', s0], ['createdAt', '<=', e0]])).filter(mine);
    periodKey = key;
  };
  const cols = {
    cuci: [
      { label: 'No.', render: (o) => `<b>${esc(o.no)}</b><div class="muted small">${fmtDT(o.createdAt)}</div>` },
      { label: 'Kendaraan', render: (o) => `${plate(o.nopol)}<div class="small">${esc([jenisLabel(o.jenisKendaraan), o.kendaraan].filter(Boolean).join(' · '))}</div>` },
      { label: 'Paket', render: (o) => `<span class="small">${esc((o.items || []).map((i) => i.nama).join(', ') || '-')}</span>` },
      { label: 'Pencuci', render: (o) => esc(o.mechanicNama || '—') },
      { label: 'Status', render: (o) => chipO(o) },
      { label: 'Total', cls: 'r', render: (o) => `<b>${rp(o.total)}</b>` },
    ],
    bengkel: [
      { label: 'No. WO', render: (o) => `<b>${esc(o.no)}</b><div class="muted small">${fmtDT(o.createdAt)}</div>` },
      { label: 'Kendaraan', render: (o) => (isJual(o) ? `<span class="sale-badge sm">${icon('cart')}Penjualan</span>` : `${plate(o.nopol)}<div class="small">${esc(o.kendaraan || '')}</div>`) },
      { label: 'Pelanggan', render: (o) => esc(o.customerNama || '-') },
      { label: 'Mekanik', render: (o) => esc(o.mechanicNama || '—') },
      { label: 'Status', render: (o) => chipO(o) },
      { label: 'Total', cls: 'r', render: (o) => `<b>${rp(o.total)}</b>` },
    ],
    kopi: [
      { label: 'No.', render: (o) => `<b>${esc(o.no)}</b><div class="muted small">${fmtDT(o.createdAt)}</div>` },
      { label: 'Pemesan', render: (o) => `<b>${esc(o.customerNama || 'Tamu')}</b>${o.meja ? `<div class="small">Meja ${esc(o.meja)}</div>` : ''}` },
      { label: 'Pesanan', render: (o) => `<span class="small">${esc((o.items || []).map((i) => `${i.nama} ×${i.qty}`).join(', ') || '-')}</span>` },
      { label: 'Barista', render: (o) => (o.saji ? chip(o.saji, SAJI) : '—') },
      { label: 'Status', render: (o) => chipO(o) },
      { label: 'Total', cls: 'r', render: (o) => `<b>${rp(o.total)}</b>` },
    ],
  }[unit];
  const draw = async () => {
    const tab = S[tabKey];
    const isPer = PERIOD_TABS.includes(tab);
    $('#per').hidden = !isPer || !!allSearch;
    $('#tabs').innerHTML = TABS.map(([k, l]) => {
      const n = ACTIVE.includes(k) ? active.filter((o) => o.status === k).length : k === 'aktif' ? active.filter((o) => o.status !== 'draft' || (o.items || []).length).length : '';
      return `<button data-tab="${k}" class="${k === tab && !allSearch ? 'on' : ''}">${l}${n !== '' ? `<span>${n}</span>` : ''}</button>`;
    }).join('');
    const q = $('#q').value.trim().toLowerCase();
    const qp = normPlate(q);
    $('#qAll').hidden = unit === 'kopi' || qp.length < 4;
    let base, note = '';
    if (allSearch) { base = allSearch.filter(mine); note = `<div class="hint m">Hasil pencarian <b>${esc(fmtPlate(q))}</b> di semua tanggal · <a href="#" id="qBack">kembali</a></div>`; }
    else if (isPer) {
      try { await loadPeriod(); } catch (e) { $('#list').innerHTML = errHTML(e); return; }
      base = periodRows.filter((o) => tab === 'semua' || o.status === tab);
    } else base = active.filter((o) => tab === 'aktif' || o.status === tab);
    const rows = base
      .filter((o) => allSearch || !q || (qp && normPlate(o.nopol).includes(qp)) || [o.customerNama, o.no, o.kendaraan, o.mechanicNama, o.meja].some((x) => String(x || '').toLowerCase().includes(q)))
      .sort((a, b) => (b.paidAt || b.createdAt || '').localeCompare(a.paidAt || a.createdAt || ''));
    const emptyMsg = isPer && !allSearch ? 'Tidak ada data pada periode ini. Coba pilih 7 hari / bulan ini.' : { cuci: 'Tidak ada kendaraan dalam antrean cuci.', bengkel: 'Tidak ada data servis.', kopi: 'Tidak ada pesanan yang belum dibayar.' }[unit];
    $('#list').innerHTML = note + (rows.length ? table(cols, rows, { rowHref: (o) => `#order/${o.id}` }) : empty(emptyMsg));
    $('#qBack') && ($('#qBack').onclick = (e) => { e.preventDefault(); allSearch = null; $('#q').value = ''; draw(); });
  };
  $('#tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { S[tabKey] = b.dataset.tab; allSearch = null; draw(); } };
  $('#q').oninput = () => { if (allSearch) allSearch = null; draw(); };
  $('#qAll').onclick = async () => {
    try { allSearch = await findOrdersByPlate($('#q').value); draw(); } catch (e) { $('#list').innerHTML = errHTML(e); }
  };
  bindPeriod(() => { periodKey = ''; draw(); });
  draw();
}

/* ---------- Form Servis Baru ---------- */
async function findVehicle(nopol) {
  const k = normPlate(nopol);
  if (k.length < 3) return null;
  let r = await db.find('vehicles', [['nopolKey', '==', k]], { limit: 1 });
  if (!r.length) r = await db.find('vehicles', [['nopol', 'in', [...new Set([fmtPlate(nopol), plateCanon(nopol)])]]], { limit: 1 });
  return r[0] || null;
}
async function findCustomerByHp(hp) {
  const k = normHp(hp);
  if (k.length < 9) return null;
  let r = await db.find('customers', [['hpKey', '==', k]], { limit: 1 });
  if (!r.length) r = await db.find('customers', [['hp', '==', String(hp).trim()]], { limit: 1 });
  return r[0] || null;
}
// No. mesin: huruf besar, tanpa spasi/tanda baca → kunci anti-duplikasi
const normMesin = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
async function findByMesin(no) {
  const k = normMesin(no);
  if (k.length < 5) return null;
  return (await db.find('vehicles', [['noMesinKey', '==', k]], { limit: 1 }))[0] || null;
}
const DL_MERK = `<datalist id="dlMerk">${['Honda', 'Yamaha', 'Suzuki', 'Kawasaki', 'Toyota', 'Daihatsu', 'Mitsubishi', 'Nissan', 'Wuling', 'Hyundai', 'Mazda', 'Isuzu', 'Vespa', 'TVS', 'KTM'].map((m) => `<option value="${m}">`).join('')}</datalist>`;
const custKeys = (d) => ({ hpKey: normHp(d.hp), namaKey: String(d.nama || '').trim().toLowerCase() });

async function pageOrderNew() {
  setTitle('Servis Baru', `<a class="btn ghost" href="#servis">${icon('back')}<span>Kembali</span></a>`);
  const [team, active] = await Promise.all([db.list('mechanics'), db.find('orders', [['status', 'in', ['antri', 'dikerjakan']]])]);
  const mechanics = team.filter((m) => bagianOf(m) === 'bengkel');
  const pre = S.prefill || {};
  S.prefill = null;
  const busy = (mid) => active.filter((o) => o.mechanicId === mid).length;
  let foundVeh = null, foundOwner = null, foundCust = null, mesinVeh = null, useMesinVeh = false;

  view.innerHTML = `
  <form class="card form-page" id="fNew" novalidate>
    ${pre.bookingId ? `<div class="hint ok">Dari booking online: <b>${esc(pre.nama)}</b> · ${fmtDate(pre.tanggal)} ${esc(pre.jam || '')}</div>` : ''}
    <h2>Kendaraan</h2>
    <div class="grid-form three">
      <label class="field"><span>No. Polisi <b class="req">*</b></span><input name="nopol" required placeholder="B 1234 XYZ" autocomplete="off" class="upper" value="${esc(pre.nopol || '')}"></label>
      <label class="field"><span>Jenis kendaraan</span><select name="jenis">${JENIS_KEND.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      <label class="field"><span>Merk</span><input name="merk" list="dlMerk" placeholder="Honda"></label>
      <label class="field"><span>Tipe / Model</span><input name="tipe" placeholder="Vario 125" value="${esc(pre.kendaraan || '')}"></label>
      <label class="field"><span>Tahun</span><input name="tahun" type="number" min="1970" max="2100" placeholder="2021"></label>
      <label class="field"><span>Warna</span><input name="warna" placeholder="Hitam"></label>
      <label class="field"><span>Kilometer (odometer)</span><input name="km" type="number" min="0" placeholder="12500"></label>
      <label class="field"><span>No. Mesin <b class="req">*</b></span><input name="noMesin" required minlength="5" placeholder="JM31E-1234567" autocomplete="off" class="upper"></label>
      <label class="field"><span>No. Rangka (opsional)</span><input name="noRangka" autocomplete="off" class="upper" placeholder="MH1JM31…"></label>
    </div>
    <div class="hint" id="vehHint"></div>
    <div class="hint" id="mesinHint" hidden></div>

    <h2>Pemilik</h2>
    <div class="grid-form">
      <label class="field"><span>Nama pelanggan <b class="req">*</b></span><input name="nama" required value="${esc(pre.nama || '')}"></label>
      <label class="field"><span>No. HP / WhatsApp</span><input name="hp" type="tel" placeholder="08xxxxxxxxxx" value="${esc(pre.hp || '')}"></label>
    </div>
    <div class="hint" id="custHint"></div>

    <h2>Pekerjaan</h2>
    <div class="grid-form">
      <label class="field full"><span>Keluhan / permintaan <b class="req">*</b></span><textarea name="keluhan" rows="3" required placeholder="Contoh: servis rutin, rem depan bunyi, ganti oli">${esc(pre.keluhan || '')}</textarea></label>
      <label class="field"><span>Mekanik</span><select name="mechanicId"><option value="">— Tentukan nanti —</option>
        ${mechanics.filter((m) => m.aktif !== false).sort((a, b) => busy(a.id) - busy(b.id)).map((m) => `<option value="${m.id}">${esc(m.nama)} (${busy(m.id)} antrean)</option>`).join('')}</select></label>
      <label class="field"><span>Estimasi selesai</span><input name="estimasi" type="datetime-local"></label>
    </div>
    <div class="form-actions"><a href="#servis" class="btn ghost">Batal</a><button class="btn primary" type="submit">${icon('check')}Buat Work Order</button></div>
  </form>
  ${DL_MERK}`;

  const f = $('#fNew');
  let seq = 0;
  const lookupVehicle = async () => {
    const my = ++seq;
    const hint = $('#vehHint');
    const val = f.nopol.value.trim();
    if (!val) { foundVeh = null; hint.textContent = ''; return; }
    hint.className = 'hint'; hint.textContent = 'Mencari data kendaraan…';
    try {
      const v = await findVehicle(val);
      if (my !== seq) return;
      foundVeh = v;
      if (v) {
        const [c, hist] = await Promise.all([v.customerId ? db.get('customers', v.customerId) : null, db.find('orders', [['vehicleId', '==', v.id]])]);
        if (my !== seq) return;
        foundOwner = c;
        ['merk', 'tipe', 'tahun', 'warna', 'noMesin', 'noRangka'].forEach((k) => (f[k].value = v[k] || ''));
        if (v.jenis) f.jenis.value = v.jenis;
        if (!v.noMesin) setTimeout(() => f.noMesin.focus(), 50);
        if (c) { f.nama.value = c.nama; f.hp.value = c.hp || ''; }
        const { orders: hx, cat } = await loadVehHistory(v);
        if (my !== seq) return;
        hint.className = 'hint ok';
        hint.innerHTML = `Kendaraan terdaftar${c ? ` milik <b>${esc(c.nama)}</b>` : ''} · ${vehHistBrief(v, vehStats(hx, cat))}`
          + (v.noMesin ? '' : '<br><b>No. mesin belum tercatat — wajib dilengkapi sekarang.</b>');
      } else { foundOwner = null; hint.className = 'hint'; hint.textContent = 'Kendaraan baru — akan didaftarkan otomatis.'; }
    } catch (e) { hint.className = 'hint err'; hint.textContent = e.message; }
  };
  const lookupCustomer = async () => {
    const h = $('#custHint');
    if (foundVeh) return;
    try {
      foundCust = f.hp.value ? await findCustomerByHp(f.hp.value) : null;
      if (foundCust) { f.nama.value = foundCust.nama; h.className = 'hint ok'; h.innerHTML = `Pelanggan terdaftar: <b>${esc(foundCust.nama)}</b>`; }
      else h.textContent = '';
    } catch {}
  };
  // Cek no. mesin: cegah motor yang sama terdaftar dua kali (mis. pelat berganti)
  const lookupMesin = async () => {
    const h = $('#mesinHint'); useMesinVeh = false; mesinVeh = null;
    const k = normMesin(f.noMesin.value);
    if (k.length < 5) { h.hidden = true; return; }
    try {
      const v = await findByMesin(k);
      if (!v || (foundVeh && v.id === foundVeh.id)) { h.hidden = true; return; }
      mesinVeh = v;
      const c = v.customerId ? await db.get('customers', v.customerId).catch(() => null) : null;
      h.hidden = false; h.className = 'hint err';
      h.innerHTML = `No. mesin <b>${esc(v.noMesin)}</b> sudah terdaftar untuk ${plate(v.nopol)} ${esc(`${v.merk || ''} ${v.tipe || ''}`.trim())}${c ? ` milik <b>${esc(c.nama)}</b>` : ''}.
        <div class="btn-row wrap" style="margin-top:8px"><button type="button" class="btn sm primary" id="useMv">Ini motor yang sama (pelat berganti)</button><button type="button" class="btn sm ghost" id="fixMv">Saya salah ketik</button></div>`;
      $('#useMv').onclick = () => {
        useMesinVeh = true; foundVeh = v; foundOwner = c;
        ['merk', 'tipe', 'tahun', 'warna', 'noRangka'].forEach((x) => (f[x].value = f[x].value || v[x] || ''));
        if (c && !f.nama.value) { f.nama.value = c.nama; f.hp.value = c.hp || ''; }
        h.className = 'hint ok'; h.innerHTML = `Memakai data kendaraan yang sama. No. polisi akan diperbarui dari ${plate(v.nopol)} menjadi <b>${esc(plateCanon(f.nopol.value) || '-')}</b>.`;
      };
      $('#fixMv').onclick = () => { f.noMesin.value = ''; f.noMesin.focus(); h.hidden = true; mesinVeh = null; };
    } catch {}
  };
  f.noMesin.addEventListener('change', lookupMesin);
  f.nopol.addEventListener('change', lookupVehicle);
  f.hp.addEventListener('change', lookupCustomer);
  if (pre.nopol) lookupVehicle();

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!f.checkValidity()) return f.reportValidity();
    const btn = f.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const d = formData(f);
      const nopol = plateCanon(d.nopol);
      const mKey = normMesin(d.noMesin);
      if (mKey.length < 5) { toast('No. mesin wajib diisi dengan benar (min. 5 karakter)', 'err'); f.noMesin.focus(); btn.disabled = false; return; }
      let veh = useMesinVeh && mesinVeh ? mesinVeh : foundVeh && normPlate(foundVeh.nopol) === normPlate(nopol) ? foundVeh : await findVehicle(nopol);
      const byMesin = await findByMesin(mKey);
      if (byMesin && byMesin.id !== veh?.id) {
        toast(`No. mesin sudah terdaftar untuk ${byMesin.nopol}. Periksa kembali.`, 'err');
        await lookupMesin(); f.noMesin.focus(); btn.disabled = false; return;
      }
      if (veh?.noMesin && normMesin(veh.noMesin) !== mKey && !useMesinVeh
        && !(await confirmBox(`No. polisi ${veh.nopol} tercatat dengan no. mesin ${veh.noMesin}, berbeda dengan yang diisi (${d.noMesin.toUpperCase()}). Perbarui no. mesin kendaraan ini?`, 'Perbarui'))) { btn.disabled = false; return; }
      // Pelat berganti: pastikan no. polisi baru belum dipakai kendaraan lain
      if (useMesinVeh && veh && normPlate(veh.nopol) !== normPlate(nopol)) {
        const other = await findVehicle(nopol);
        if (other && other.id !== veh.id) { toast(`No. polisi ${nopol} sudah dipakai kendaraan lain`, 'err'); btn.disabled = false; return; }
      }
      // Tentukan pelanggan: cocokkan HP → pemilik kendaraan (nama sama) → buat baru
      let cust = (d.hp && (foundCust && normHp(foundCust.hp) === normHp(d.hp) ? foundCust : await findCustomerByHp(d.hp)))
        || (veh && foundOwner && foundOwner.id === veh.customerId && foundOwner.nama.toLowerCase() === d.nama.toLowerCase() ? foundOwner : null);
      if (!cust) {
        const cd = { nama: d.nama, hp: d.hp, alamat: '', ...custKeys(d) };
        const id = await db.add('customers', cd);
        cust = { id, ...cd };
      } else if (!cust.hp && d.hp) await db.update('customers', cust.id, { hp: d.hp, hpKey: normHp(d.hp) });

      const vdata = { nopol, nopolKey: normPlate(nopol), jenis: d.jenis || 'motor', merk: d.merk, tipe: d.tipe, tahun: d.tahun || '', warna: d.warna, customerId: cust.id, kmTerakhir: d.km || 0,
        noMesin: d.noMesin.toUpperCase(), noMesinKey: mKey, noRangka: (d.noRangka || '').toUpperCase() };
      if (veh && normPlate(veh.nopol) !== normPlate(nopol)) vdata.nopolLama = [...(veh.nopolLama || []), veh.nopol];
      let vehicleId = veh?.id;
      if (veh) {
        await db.update('vehicles', veh.id, vdata);
        if (vdata.nopolLama) audit('Ganti no. polisi', `${veh.nopol} → ${nopol}`, `No. mesin ${vdata.noMesin}`);
      }
      else vehicleId = await db.add('vehicles', vdata);

      const mech = mechanics.find((m) => m.id === d.mechanicId);
      const order = {
        unit: 'bengkel', jenisKendaraan: vdata.jenis, no: genNo('WO'), status: 'antri', customerId: cust.id, customerNama: cust.nama || d.nama, hp: d.hp || cust.hp || '',
        vehicleId, nopol, nopolKey: normPlate(nopol), kendaraan: `${d.merk} ${d.tipe}`.trim(), noMesin: vdata.noMesin, km: d.km || 0, keluhan: d.keluhan,
        mechanicId: mech?.id || '', mechanicNama: mech?.nama || '', estimasi: d.estimasi ? new Date(d.estimasi).toISOString() : '',
        items: [], diskon: 0, total: 0, stokDipotong: false, bookingId: pre.bookingId || '', dibuatOleh: S.staff?.nama || S.user.email,
        trackId: genToken(14), ...(pre.garansiDari ? { garansiDari: pre.garansiDari } : {}),
        ...orderKeys({ status: 'antri', createdAt: nowISO() }),
      };
      const id = await db.add('orders', order);
      syncTrack({ ...order, id, createdAt: nowISO() });
      if (pre.bookingId) await db.update('bookings', pre.bookingId, { status: 'diproses', orderId: id });
      audit('Buat work order', `${order.no} · ${nopol}`, `${order.customerNama} — ${d.keluhan}`);
      toast('Work order dibuat');
      refreshBadges();
      location.hash = '#order/' + id;
    } catch (err) { toast(err.message, 'err'); btn.disabled = false; }
  });
}

/* =========================================================
   DOORSMEER — Cuci Baru
   ========================================================= */
async function pageWashNew() {
  setTitle('Cuci Baru', `<a class="btn ghost" href="#cuci">${icon('back')}<span>Kembali</span></a>`);
  const [team, pk, active] = await Promise.all([db.list('mechanics'), db.list('washPackages'), db.find('orders', [['status', 'in', ['antri', 'dikerjakan']]])]);
  const pre = S.prefill || {};
  S.prefill = null;
  const washers = team.filter((m) => bagianOf(m) === 'cuci' && m.aktif !== false);
  const busy = (mid) => active.filter((o) => o.mechanicId === mid).length;
  const pakets = pk.filter((p) => p.aktif !== false).sort((a, b) => (a.kategori === 'Tambahan') - (b.kategori === 'Tambahan') || a.harga - b.harga);
  let foundVeh = null, foundOwner = null;

  view.innerHTML = `
  <form class="card form-page" id="fWash" novalidate>
    ${pre.bookingId ? `<div class="hint ok">Dari booking online: <b>${esc(pre.nama)}</b> · ${fmtDate(pre.tanggal)} ${esc(pre.jam || '')}</div>` : ''}
    <h2>Kendaraan</h2>
    <div class="seg big" id="jenisSeg">${JENIS_KEND.map(([v, l], i) => `<button type="button" data-j="${v}" class="${i ? '' : 'on'}">${icon(v === 'mobil' ? 'car' : 'drop')}${l}</button>`).join('')}</div>
    <div class="grid-form three">
      <label class="field"><span>No. Polisi <b class="req">*</b></span><input name="nopol" required placeholder="B 1234 XYZ" autocomplete="off" class="upper" value="${esc(pre.nopol || '')}"></label>
      <label class="field"><span>Merk</span><input name="merk" list="dlMerk" placeholder="Toyota / Honda"></label>
      <label class="field"><span>Tipe / Model</span><input name="tipe" placeholder="Avanza / Vario" value="${esc(pre.kendaraan || '')}"></label>
      <label class="field"><span>Warna</span><input name="warna" placeholder="Hitam"></label>
      <label class="field"><span>Nama pelanggan</span><input name="nama" placeholder="Boleh dikosongkan" value="${esc(pre.nama || '')}"></label>
      <label class="field"><span>No. HP / WhatsApp</span><input name="hp" type="tel" placeholder="Untuk kabar selesai & kuitansi" value="${esc(pre.hp || '')}"></label>
    </div>
    <div class="hint" id="vehHint"></div>

    <h2>Paket Cuci</h2>
    <div class="pkg-grid" id="pkgs"></div>
    <div class="pay-change"><span>Total sementara</span><strong id="pkTot">Rp 0</strong></div>

    <h2>Pengerjaan</h2>
    <div class="grid-form">
      <label class="field"><span>Pencuci</span><select name="mechanicId"><option value="">— Tentukan nanti —</option>
        ${washers.sort((a, b) => busy(a.id) - busy(b.id)).map((m) => `<option value="${m.id}">${esc(m.nama)} (${busy(m.id)} antrean)</option>`).join('')}</select></label>
      <label class="field"><span>Permintaan khusus</span><input name="keluhan" placeholder="mis. jok kulit jangan disemprot, bagasi dibersihkan" value="${esc(pre.keluhan || '')}"></label>
    </div>
    <div class="form-actions"><a href="#cuci" class="btn ghost">Batal</a><button class="btn primary" type="submit">${icon('check')}Masukkan ke Antrean</button></div>
  </form>${DL_MERK}`;

  const f = $('#fWash');
  let jenis = /mobil|avanza|innova|xenia|brio|ertiga|jazz|fortuner|pajero|calya|agya|sigra|xpander|rush|terios/i.test(pre.kendaraan || '') ? 'mobil' : 'motor';
  const chosen = new Set();
  const drawPk = () => {
    $$('#jenisSeg button').forEach((b) => b.classList.toggle('on', b.dataset.j === jenis));
    const list = pakets.filter((p) => !p.jenis || p.jenis === 'semua' || p.jenis === jenis);
    [...chosen].forEach((id) => { if (!list.some((p) => p.id === id)) chosen.delete(id); });
    $('#pkgs').innerHTML = list.length ? list.map((p) => `<label class="pkg ${chosen.has(p.id) ? 'on' : ''} ${p.kategori === 'Tambahan' ? 'add' : ''}"><input type="checkbox" value="${p.id}" ${chosen.has(p.id) ? 'checked' : ''}>
      <b>${esc(p.nama)}</b><span>${rp(p.harga)}</span><small>${esc(p.kategori || '')}${p.estimasiMenit ? ` · ±${p.estimasiMenit} mnt` : ''}</small></label>`).join('')
      : `<p class="muted small">Belum ada paket cuci untuk ${jenisLabel(jenis).toLowerCase()}. ${isAdmin() ? '<a href="#paket">Tambah paket</a>' : 'Minta Admin menambah paket.'}</p>`;
    $('#pkTot').textContent = rp(sum(pakets.filter((p) => chosen.has(p.id)), (p) => p.harga));
  };
  $('#jenisSeg').onclick = (e) => { const b = e.target.closest('[data-j]'); if (b) { jenis = b.dataset.j; drawPk(); } };
  $('#pkgs').onchange = (e) => { const c = e.target; if (c.type !== 'checkbox') return; c.checked ? chosen.add(c.value) : chosen.delete(c.value); drawPk(); };
  drawPk();

  let seq = 0;
  const lookup = async () => {
    const my = ++seq, hint = $('#vehHint'), val = f.nopol.value.trim();
    if (normPlate(val).length < 3) { foundVeh = null; hint.textContent = ''; return; }
    hint.className = 'hint'; hint.textContent = 'Mencari data kendaraan…';
    try {
      const v = await findVehicle(val);
      if (my !== seq) return;
      foundVeh = v;
      if (!v) { foundOwner = null; hint.textContent = 'Kendaraan baru — akan didaftarkan otomatis.'; return; }
      const [c, hist] = await Promise.all([v.customerId ? db.get('customers', v.customerId) : null, db.find('orders', [['vehicleId', '==', v.id]])]);
      if (my !== seq) return;
      foundOwner = c;
      ['merk', 'tipe', 'warna'].forEach((k) => (f[k].value = f[k].value || v[k] || ''));
      if (v.jenis) { jenis = v.jenis; drawPk(); }
      if (c) { f.nama.value = f.nama.value || c.nama; f.hp.value = f.hp.value || c.hp || ''; }
      const { orders: hx, cat } = await loadVehHistory(v);
      if (my !== seq) return;
      const vst = vehStats(hx, cat);
      hint.className = 'hint ok';
      hint.innerHTML = `Kendaraan terdaftar${c ? ` milik <b>${esc(c.nama)}</b>` : ''}${vst.cuci.length >= 9 ? ' · <b>Pelanggan setia</b> — pertimbangkan bonus/diskon' : ''} · ${vehHistBrief(v, vst)}`;
    } catch (e) { hint.className = 'hint err'; hint.textContent = cleanMsg(e); }
  };
  f.nopol.addEventListener('change', lookup);
  if (pre.nopol) lookup();

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!f.checkValidity()) return f.reportValidity();
    if (!chosen.size) { toast('Pilih minimal satu paket cuci', 'err'); return; }
    const btn = f.querySelector('[type=submit]'); btn.disabled = true;
    try {
      const d = formData(f);
      const nopol = plateCanon(d.nopol);
      let veh = foundVeh && normPlate(foundVeh.nopol) === normPlate(nopol) ? foundVeh : await findVehicle(nopol);
      // Pelanggan: cocokkan no. HP → pemilik kendaraan → buat baru (bila nama/HP diisi)
      let cust = d.hp ? await findCustomerByHp(d.hp) : null;
      if (!cust && veh?.customerId) cust = foundOwner && foundOwner.id === veh.customerId ? foundOwner : await db.get('customers', veh.customerId);
      if (cust && d.nama && !d.hp && cust.nama.toLowerCase() !== d.nama.toLowerCase()) cust = null;
      if (!cust && (d.nama || d.hp)) {
        const cd = { nama: d.nama || 'Pelanggan', hp: d.hp, alamat: '', ...custKeys({ nama: d.nama || 'Pelanggan', hp: d.hp }) };
        cust = { id: await db.add('customers', cd), ...cd };
      } else if (cust && !cust.hp && d.hp) await db.update('customers', cust.id, { hp: d.hp, hpKey: normHp(d.hp) });
      const vdata = { nopol, nopolKey: normPlate(nopol), jenis, merk: d.merk, tipe: d.tipe, warna: d.warna, customerId: cust?.id || veh?.customerId || '' };
      let vehicleId = veh?.id;
      if (veh) await db.update('vehicles', veh.id, Object.fromEntries(Object.entries(vdata).filter(([, v]) => v !== '')));
      else vehicleId = await db.add('vehicles', vdata);
      const mech = washers.find((m) => m.id === d.mechanicId);
      const items = pakets.filter((p) => chosen.has(p.id)).map((p) => ({ uid: newUid(), type: 'cuci', refId: p.id, nama: p.nama, qty: 1, harga: Number(p.harga) || 0 }));
      const order = {
        unit: 'cuci', no: genNo('CW'), status: 'antri', customerId: cust?.id || '', customerNama: cust?.nama || d.nama || 'Pelanggan', hp: d.hp || cust?.hp || '',
        vehicleId, nopol, nopolKey: normPlate(nopol), kendaraan: `${d.merk} ${d.tipe}`.trim(), jenisKendaraan: jenis, km: 0, keluhan: d.keluhan || '',
        mechanicId: mech?.id || '', mechanicNama: mech?.nama || '', items, diskon: 0, total: sum(items, (i) => i.harga), stokDipotong: false,
        bookingId: pre.bookingId || '', dibuatOleh: S.staff?.nama || S.user.email, trackId: genToken(14), ...orderKeys({ status: 'antri', createdAt: nowISO() }),
      };
      const id = await db.add('orders', order);
      syncTrack({ ...order, id, createdAt: nowISO() });
      if (pre.bookingId) await db.update('bookings', pre.bookingId, { status: 'diproses', orderId: id });
      audit('Buat order cuci', `${order.no} · ${nopol}`, items.map((i) => i.nama).join(', '));
      toast('Masuk antrean cuci');
      refreshBadges();
      location.hash = '#order/' + id;
    } catch (err) { toast(err.message, 'err'); btn.disabled = false; }
  });
}

function genNo(prefix = 'WO') {
  const d = new Date();
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let r = '';
  for (let i = 0; i < 4; i++) r += chars[Math.floor(Math.random() * chars.length)];
  return `${prefix}${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${r}`;
}

/* ---------- Diskon: helper bersama ---------- */
const newUid = () => Math.random().toString(36).slice(2, 10);
const itemDisc = (o, it) => (it?.uid ? Math.min(Number(o.diskonItem?.[it.uid]) || 0, it.qty * it.harga) : 0);
const lineNet = (o, it) => it.qty * it.harga - itemDisc(o, it);
// Potongan program pelanggan (tidak butuh persetujuan): kartu cuci gratis & tukar poin
const potTotal = (o) => (Number(o.potonganKartu) || 0) + (Number(o.potonganPoin) || 0);
const discTotal = (o) => sum(o.items || [], (it) => itemDisc(o, it)) + (Number(o.diskon) || 0) + potTotal(o);
const calcTotal = (o) => Math.max(0, sum(o.items || [], (it) => it.qty * it.harga) - discTotal(o));
const isJual = (o) => o?.jenis === 'jual';
const orderLabel = (o) => (isJual(o) ? `${o.no} · Penjualan` : unitOf(o) === 'kopi' ? `${o.no} · ${o.customerNama || 'Tamu'}${o.meja ? ' (meja ' + o.meja + ')' : ''}` : `${o.no} · ${o.nopol}`);
const EDITABLE = ['antri', 'dikerjakan', 'draft'];

/* ---------- Detail Work Order / Penjualan Langsung ---------- */
async function pageOrder(id) {
  const o = await db.get('orders', id);
  if (!o) { setTitle('Transaksi'); view.innerHTML = empty('Transaksi tidak ditemukan.'); return; }
  const unit = unitOf(o), cuci = unit === 'cuci', kopi = unit === 'kopi', bengkel = unit === 'bengkel';
  const [parts, jasa, team, pakets, menus] = await Promise.all([
    bengkel ? db.list('parts') : [], bengkel ? db.list('services') : [], db.list('mechanics'),
    cuci ? db.list('washPackages') : [], kopi ? db.list('menu') : [],
  ]);
  const mechanics = team.filter((m) => bagianOf(m) === unit || m.id === o.mechanicId);
  const staffW = UNITS[unit].staff;
  const backHref = '#' + UNITS[unit].list;
  S.lastList = kopi ? 'kopi' : UNITS[unit].list; markNav(S.lastList);
  o.id = id;
  o.items ||= [];
  o.items.forEach((it) => { it.uid ||= newUid(); });
  const jual = isJual(o);
  const partMap = Object.fromEntries(parts.map((p) => [p.id, p]));
  let pending = []; // permintaan diskon yang menunggu persetujuan

  const calc = () => {
    const jasaT = sum(o.items.filter((i) => i.type === 'jasa'), (i) => i.qty * i.harga);
    const partT = sum(o.items.filter((i) => i.type === 'part'), (i) => i.qty * i.harga);
    const cuciT = sum(o.items.filter((i) => i.type === 'cuci'), (i) => i.qty * i.harga);
    const menuT = sum(o.items.filter((i) => i.type === 'menu'), (i) => i.qty * i.harga);
    const dItem = sum(o.items, (it) => itemDisc(o, it));
    return { jasaT, partT, cuciT, menuT, dItem, total: calcTotal(o) };
  };
  const persistItems = async () => {
    o.total = calcTotal(o);
    await db.update('orders', id, { items: o.items, total: o.total });
    syncTrack(o);
  };
  const setStatus = async (status, extra = {}) => {
    const patch = { status, ...extra, total: calcTotal(o) };
    const k = orderKeys({ ...o, ...patch });
    patch.aktif = k.aktif; patch.bulanBayar = k.bulanBayar;
    if (!o.bulanMasuk) patch.bulanMasuk = k.bulanMasuk;
    await db.update('orders', id, patch);
    Object.assign(o, patch);
    refreshBadges();
    syncTrack(o);
  };
  const deduct = async () => {
    if (o.stokDipotong) return;
    for (const it of o.items.filter((i) => i.type === 'part' && i.refId)) {
      await db.adjustStock(it.refId, -it.qty);
      if (partMap[it.refId]) partMap[it.refId].stok = (Number(partMap[it.refId].stok) || 0) - it.qty;
    }
    o.stokDipotong = true;
  };
  const restore = async () => {
    if (!o.stokDipotong) return;
    for (const it of o.items.filter((i) => i.type === 'part' && i.refId)) {
      await db.adjustStock(it.refId, it.qty);
      if (partMap[it.refId]) partMap[it.refId].stok = (Number(partMap[it.refId].stok) || 0) + it.qty;
    }
    o.stokDipotong = false;
  };
  const pendFor = (uid) => pending.find((p) => p.itemUid === uid);
  const canDisc = () => EDITABLE.includes(o.status) || o.status === 'selesai';

  function itemsTable(editable) {
    return `<div class="table-wrap"><table class="tbl items"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Harga</th><th class="r">Jumlah</th><th></th></tr></thead><tbody>
    ${o.items.map((it, i) => {
      const d = itemDisc(o, it), pd = pendFor(it.uid);
      return `<tr>
      <td data-label="Item"><span class="tag ${it.type}">${TYPE_LABEL[it.type] || it.type}</span> ${esc(it.nama)}${it.kode ? `<div class="muted small">${esc(it.kode)}</div>` : ''}${kopi && o.saji && !(o.sajiUids || []).includes(it.uid) && o.status !== 'lunas' ? ' <span class="chip s-kerja">ke barista</span>' : ''}</td>
      <td class="r" data-label="Qty">${editable ? `<input type="number" min="1" step="1" value="${it.qty}" data-qty="${i}" class="inp-sm r">` : num(it.qty)}</td>
      <td class="r" data-label="Harga">${editable && isAdmin() ? `<input type="number" min="0" step="500" value="${it.harga}" data-price="${i}" class="inp-md r">` : rp(it.harga)}</td>
      <td class="r" data-label="Jumlah">${d ? `<s class="muted small">${rp(it.qty * it.harga)}</s><div class="disc-line">− ${rp(d)}</div>` : ''}<b>${rp(lineNet(o, it))}</b>${pd ? `<div><span class="chip s-kerja">Diskon ${rp(pd.nilai)} menunggu</span></div>` : ''}</td>
      <td class="r nowrap" data-label="">${canDisc() ? `<button class="icon-btn" data-disc="${i}" title="${isAdmin() ? 'Diskon item' : 'Minta diskon'}">${icon('tag')}</button>` : ''}${editable ? `<button class="icon-btn" data-rm="${i}" title="Hapus">${icon('trash')}</button>` : ''}</td>
    </tr>`;
    }).join('')}</tbody></table></div>`;
  }

  function actionsHTML() {
    const a = (act, label, ic, cls = '') => `<button class="btn ${cls}" data-act="${act}">${icon(ic)}${label}</button>`;
    const kasirBtn = a('kasir', 'Bayar bersama tagihan lain (Kasir)', 'kasir', 'ghost');
    const trackBtn = o.trackId && o.status !== 'batal' ? a('track', 'Kirim Link Status ke Pelanggan', 'share', 'ghost') : '';
    if (kopi) {
      const saji = o.saji === 'baru' ? a('saji-buat', 'Barista: mulai buat', 'play', 'dark') : o.saji === 'dibuat' ? a('saji-done', 'Barista: sudah disajikan', 'check', 'ok') : '';
      switch (o.status) {
        case 'antri': return a('pay', 'Terima Pembayaran', 'cash', 'primary') + kasirBtn + saji + a('ticket', 'Cetak Tiket Barista', 'printer') + (o.items.length > 1 ? a('split', 'Pisah Tagihan', 'cart') : '') + a('print', 'Cetak Tagihan', 'printer') + trackBtn + a('cancel', 'Batalkan Pesanan', 'x', 'ghost danger');
        case 'lunas': return saji + a('receipt', 'Kuitansi PDF & WhatsApp', 'receipt', 'primary') + a('print', 'Cetak Nota', 'printer') + (isAdmin() ? a('unpay', 'Batalkan Pembayaran', 'undo', 'ghost danger') : a('koreksi', 'Ajukan Koreksi (salah input)', 'edit', 'ghost')) + (isSuper() ? a('delete', 'Hapus (Management)', 'trash', 'ghost danger') : '');
        case 'batal': return a('reactivate', 'Aktifkan Lagi', 'undo', 'dark') + (isAdmin() ? a('delete', 'Hapus', 'trash', 'ghost danger') : '');
        default: return '';
      }
    }
    if (jual) {
      switch (o.status) {
        case 'draft': return a('pay', 'Terima Pembayaran', 'cash', 'primary') + kasirBtn + a('print', 'Cetak Estimasi', 'printer') + a('cancel', 'Batalkan Penjualan', 'x', 'ghost danger');
        case 'lunas': return a('receipt', 'Kuitansi PDF & WhatsApp', 'receipt', 'primary') + a('print', 'Cetak Nota', 'printer') + (isAdmin() ? a('unpay', 'Batalkan Pembayaran', 'undo', 'ghost danger') : a('koreksi', 'Ajukan Koreksi (salah input)', 'edit', 'ghost')) + (isSuper() ? a('delete', 'Hapus (Management)', 'trash', 'ghost danger') : '');
        case 'batal': return a('reactivate', 'Aktifkan Lagi', 'undo', 'dark') + (isAdmin() ? a('delete', 'Hapus', 'trash', 'ghost danger') : '');
        default: return '';
      }
    }
    switch (o.status) {
      case 'antri': return a('start', cuci ? 'Mulai Cuci' : 'Mulai Kerjakan', 'play', 'dark') + trackBtn + a('cancel', cuci ? 'Batalkan' : 'Batalkan WO', 'x', 'ghost danger') + (isAdmin() ? a('delete', cuci ? 'Hapus' : 'Hapus WO', 'trash', 'ghost danger') : '');
      case 'dikerjakan': return a('finish', cuci ? 'Selesai Dicuci' : 'Tandai Selesai', 'check', 'ok') + trackBtn + a('print', 'Cetak Estimasi', 'printer') + (isAdmin() ? a('cancel', cuci ? 'Batalkan' : 'Batalkan WO', 'x', 'ghost danger') : '');
      case 'selesai': return a('pay', 'Terima Pembayaran', 'cash', 'primary') + kasirBtn + (o.hp ? a('wa', 'Kabari Pelanggan (WA)', 'chat', 'wa') : '') + trackBtn + a('print', 'Cetak Tagihan', 'printer') + a('reopen', 'Buka Kembali', 'undo', 'ghost');
      case 'lunas': return a('receipt', 'Kuitansi PDF & WhatsApp', 'receipt', 'primary') + a('print', 'Cetak Nota', 'printer') + (isAdmin() ? a('unpay', 'Batalkan Pembayaran', 'undo', 'ghost danger') : a('koreksi', 'Ajukan Koreksi (salah input)', 'edit', 'ghost')) + (isSuper() ? a('delete', 'Hapus WO (Management)', 'trash', 'ghost danger') : '');
      case 'batal': return a('reactivate', 'Aktifkan Lagi', 'undo', 'dark') + (isAdmin() ? a('delete', 'Hapus WO', 'trash', 'ghost danger') : '');
      default: return '';
    }
  }

  function headHTML(closed) {
    const staffSel = () => (closed ? esc(o.mechanicNama || '-') : `<select id="selMech" class="inline-select"><option value="">— Pilih ${staffW.toLowerCase()} —</option>${mechanics.filter((m) => m.aktif !== false || m.id === o.mechanicId).map((m) => `<option value="${m.id}" ${m.id === o.mechanicId ? 'selected' : ''}>${esc(m.nama)}</option>`).join('')}</select>`);
    if (kopi) return `
          <div class="wo-head">
            <div class="wo-id"><span class="sale-badge kopi">${icon('coffee')}COFFEE SHOP</span><div><div class="big">${esc(o.customerNama || 'Tamu')}${o.meja ? ` · Meja ${esc(o.meja)}` : ''}</div><div class="muted small">${esc(o.no)} · ${fmtDT(o.createdAt)}</div></div></div>
            ${chipO(o)}
          </div>
          ${o.status === 'batal' ? '<div class="hint err">Pesanan ini dibatalkan.</div>' : ''}
          <dl class="info-list">
            <dt>Pemesan</dt><dd>${o.customerId ? `<a href="#pelanggan/${o.customerId}">${esc(o.customerNama)}</a>` : esc(o.customerNama || 'Tamu')}${o.hp ? ` · <a href="${waLink(o.hp)}" target="_blank" rel="noopener">${esc(o.hp)}</a>` : ''}</dd>
            <dt>Meja</dt><dd>${esc(o.meja || '-')} · ${esc(o.tipe || 'Dine-in')}</dd>
            <dt>Status barista</dt><dd>${o.saji ? chip(o.saji, SAJI) : '-'}</dd>
            <dt>Barista</dt><dd>${staffSel()}</dd>
            ${o.catatan ? `<dt>Catatan</dt><dd class="pre">${esc(o.catatan)}</dd>` : ''}
            ${o.billNo ? `<dt>Transaksi kasir</dt><dd>${esc(o.billNo)} <span class="muted small">(dibayar bersama tagihan lain)</span></dd>` : ''}
          </dl>
          ${!closed ? `<button class="btn sm" id="btnEditInfo">${icon('edit')}Ubah pemesan / meja</button>` : ''}`;
    if (cuci) {
      const st = { antri: 0, dikerjakan: 1, selesai: 2, lunas: 3 }[o.status] ?? -1;
      return `
          <div class="wo-head">
            <div class="wo-id">${plate(o.nopol)}<div><div class="big">${esc(o.kendaraan || jenisLabel(o.jenisKendaraan) || '-')}</div><div class="muted small">${unitBadge('cuci')} ${esc(o.no)} · masuk ${fmtDT(o.createdAt)}</div></div></div>
            ${chipO(o)}
          </div>
          ${o.status === 'batal' ? '<div class="hint err">Order cuci ini dibatalkan.</div>' : `
          <div class="progress">${[0, 1, 2, 3].map((i) => `<div class="${i <= st ? 'on' : ''}"></div>`).join('')}</div>
          <div class="progress-labels"><span>Antri</span><span>Dicuci</span><span>Siap</span><span>Lunas</span></div>`}
          <dl class="info-list">
            <dt>Pelanggan</dt><dd>${o.customerId ? `<a href="#pelanggan/${o.customerId}">${esc(o.customerNama)}</a>` : esc(o.customerNama || '-')}${o.hp ? ` · <a href="${waLink(o.hp)}" target="_blank" rel="noopener">${esc(o.hp)}</a>` : ''}</dd>
            <dt>Jenis</dt><dd>${esc(jenisLabel(o.jenisKendaraan) || '-')}</dd>
            <dt>Permintaan</dt><dd class="pre">${esc(o.keluhan || '-')}</dd>
            <dt>Pencuci</dt><dd>${staffSel()}</dd>
            ${o.catatan ? `<dt>Catatan</dt><dd class="pre">${esc(o.catatan)}</dd>` : ''}
            ${o.billNo ? `<dt>Transaksi kasir</dt><dd>${esc(o.billNo)} <span class="muted small">(dibayar bersama tagihan lain)</span></dd>` : ''}
          </dl>
          ${!closed ? `<button class="btn sm" id="btnEditInfo">${icon('edit')}Ubah info</button>` : ''}`;
    }
    if (jual) return `
          <div class="wo-head">
            <div class="wo-id"><span class="sale-badge">${icon('cart')}PENJUALAN</span><div><div class="big">${esc(o.customerNama || 'Pembeli Umum')}</div><div class="muted small">${esc(o.no)} · ${fmtDT(o.createdAt)}</div></div></div>
            ${chip(o.status)}
          </div>
          ${o.status === 'batal' ? '<div class="hint err">Penjualan ini dibatalkan.</div>' : ''}
          <dl class="info-list">
            <dt>Pembeli</dt><dd>${esc(o.customerNama || 'Pembeli Umum')}${o.hp ? ` · <a href="${waLink(o.hp)}" target="_blank" rel="noopener">${esc(o.hp)}</a>` : ''}</dd>
            ${o.catatan ? `<dt>Catatan</dt><dd class="pre">${esc(o.catatan)}</dd>` : ''}
          </dl>
          ${!closed ? `<button class="btn sm" id="btnEditInfo">${icon('edit')}Ubah pembeli</button>` : ''}`;
    const step = { antri: 0, dikerjakan: 1, selesai: 2, lunas: 3 }[o.status] ?? -1;
    return `
          <div class="wo-head">
            <div class="wo-id">${plate(o.nopol)}<div><div class="big">${esc(o.kendaraan || '-')}</div><div class="muted small">${unitBadge('bengkel')} ${esc(o.no)} · masuk ${fmtDT(o.createdAt)}${o.noMesin ? ' · No. mesin ' + esc(o.noMesin) : ''}</div></div></div>
            ${chipO(o)}
          </div>
          ${o.status === 'batal' ? '<div class="hint err">Work order ini dibatalkan.</div>' : `
          <div class="progress">${[0, 1, 2, 3].map((i) => `<div class="${i <= step ? 'on' : ''}"></div>`).join('')}</div>
          <div class="progress-labels"><span>Antri</span><span>Dikerjakan</span><span>Selesai</span><span>Lunas</span></div>`}
          <dl class="info-list">
            <dt>Pelanggan</dt><dd>${o.customerId ? `<a href="#pelanggan/${o.customerId}">${esc(o.customerNama)}</a>` : esc(o.customerNama || '-')}${o.hp ? ` · <a href="${waLink(o.hp)}" target="_blank" rel="noopener">${esc(o.hp)}</a>` : ''}</dd>
            <dt>Kilometer</dt><dd>${o.km ? num(o.km) + ' km' : '-'}</dd>
            <dt>Keluhan</dt><dd class="pre">${esc(o.keluhan || '-')}</dd>
            <dt>Estimasi selesai</dt><dd>${o.estimasi ? fmtDT(o.estimasi) : '-'}</dd>
            <dt>Mekanik</dt><dd>${staffSel()}</dd>
            ${o.catatan ? `<dt>Catatan</dt><dd class="pre">${esc(o.catatan)}</dd>` : ''}
            ${o.billNo ? `<dt>Transaksi kasir</dt><dd>${esc(o.billNo)} <span class="muted small">(dibayar bersama tagihan lain)</span></dd>` : ''}
          </dl>
          ${!closed ? `<button class="btn sm" id="btnEditInfo">${icon('edit')}Ubah info</button>` : ''}`;
  }

  function draw() {
    setTitle(o.no, `<a class="btn ghost" href="${backHref}">${icon('back')}<span>Kembali</span></a>`);
    const editable = EDITABLE.includes(o.status);
    const closed = ['lunas', 'batal'].includes(o.status);
    const { jasaT, partT, cuciT, menuT, dItem, total } = calc();
    const secTitle = cuci ? 'Paket Cuci' : kopi ? 'Pesanan' : jual ? 'Sparepart Dibeli' : 'Jasa & Sparepart';
    const addBtns = cuci ? `<button class="btn sm" id="addCuci">${icon('plus')}Paket / Layanan</button>`
      : kopi ? `<button class="btn sm" id="addMenu">${icon('plus')}Menu</button>`
      : `${jual ? '' : `<button class="btn sm" id="addJasa">${icon('plus')}Jasa</button>`}<button class="btn sm" id="addPart">${icon('plus')}Sparepart</button>`;
    const emptyTxt = cuci ? ' Tambahkan paket cuci.' : kopi ? ' Tambahkan menu yang dipesan.' : jual ? ' Tambahkan sparepart yang dibeli.' : ' Tambahkan jasa atau sparepart yang dikerjakan.';
    const pNota = pendFor('');
    view.innerHTML = `
    <div class="wo-grid">
      <div class="stack">
        <section class="card">${headHTML(closed)}</section>
        <section class="card flush">
          <div class="card-head pad"><h2>${secTitle}</h2>${editable ? `<div class="btn-row">${addBtns}</div>` : ''}</div>
          ${o.items.length ? itemsTable(editable) : `<div class="empty small-empty"><p>Belum ada item.${editable ? emptyTxt : ''}</p></div>`}
          ${o.status === 'selesai' ? `<div class="hint m">Item terkunci karena ${cuci ? 'cucian' : 'servis'} sudah selesai${cuci ? '' : ' (stok sudah dipotong)'}. Klik “Buka Kembali” untuk mengubah.</div>` : ''}
          ${canDisc() && o.items.length ? `<p class="muted small pad">${icon('tag')} Ketuk ikon label pada item untuk ${isAdmin() ? 'memberi diskon' : 'mengajukan diskon (perlu persetujuan Management)'}.</p>` : ''}
        </section>
      </div>
      <aside class="stack sticky">
        <section class="card">
          <h2>Ringkasan Biaya</h2>
          <div class="totals">
            ${cuci ? `<div class="row"><span>Paket cuci</span><span>${rp(cuciT)}</span></div>` : ''}
            ${kopi ? `<div class="row"><span>Menu</span><span>${rp(menuT)}</span></div>` : ''}
            ${bengkel && !jual ? `<div class="row"><span>Jasa</span><span>${rp(jasaT)}</span></div>` : ''}
            ${bengkel || partT ? `<div class="row"><span>Sparepart</span><span>${rp(partT)}</span></div>` : ''}
            ${dItem ? `<div class="row disc"><span>Diskon item</span><span>− ${rp(dItem)}</span></div>` : ''}
            ${Number(o.potonganKartu) > 0 ? `<div class="row disc"><span>Kartu cuci gratis</span><span>− ${rp(o.potonganKartu)}</span></div>` : ''}
            ${Number(o.potonganPoin) > 0 ? `<div class="row disc"><span>Tukar poin (${num(o.poinPakai || 0)})</span><span>− ${rp(o.potonganPoin)}</span></div>` : ''}
            <div class="row"><span>Diskon nota</span>${closed || !isAdmin() ? `<span>− ${rp(o.diskon)}</span>` : `<input id="diskon" type="number" min="0" step="1000" value="${Number(o.diskon) || 0}" class="inp-md r">`}</div>
            ${!isAdmin() && canDisc() ? (pNota ? `<div class="row"><span class="chip s-kerja">Diskon nota ${rp(pNota.nilai)} menunggu</span></div>` : `<button class="btn sm ghost" id="reqNota">${icon('tag')}Minta diskon nota</button>`) : ''}
            <div class="row grand"><span>Total</span><span>${rp(total)}</span></div>
            ${o.status === 'lunas' ? `<div class="row"><span>Dibayar (${esc(o.metodeBayar)})</span><span>${rp(o.dibayar)}</span></div>
              <div class="row"><span>Kembali</span><span>${rp(o.kembali)}</span></div>
              <div class="muted small">Lunas ${fmtDT(o.paidAt)}${o.kasir ? ' · kasir ' + esc(showName(o.kasir)) : ''}${o.billNo ? `<br>Bagian dari transaksi gabungan <b>${esc(o.billNo)}</b>` : ''}</div>` : ''}
          </div>
          ${pending.length ? `<div class="hint warn">${pending.length} permintaan diskon menunggu persetujuan Management. Halaman ini otomatis diperbarui.</div>` : ''}
        </section>
        <section class="card"><h2>Tindakan</h2><div class="actions-stack">${actionsHTML()}</div>
          ${bengkel && !jual && o.status === 'lunas' && garansiSampai(o) ? `<div class="hint ${garansiSampai(o) > nowISO() ? 'ok' : ''}">${icon('shield')} Garansi servis s/d <b>${fmtDate(garansiSampai(o))}</b>${garansiSampai(o) > nowISO() ? ` — masih berlaku<div class="btn-row"><button class="btn sm" data-act="garansi">${icon('wrench')}Buat klaim garansi</button></div>` : ' (sudah berakhir)'}</div>` : ''}
          ${o.garansiDari ? `<div class="hint">${icon('shield')} Klaim garansi dari <b>${esc(o.garansiDari)}</b></div>` : ''}
          ${o.metodeBayar === 'Tempo' ? `<div class="hint ${o.piutangSisa > 0 ? 'warn' : 'ok'}">Pembayaran TEMPO · sisa piutang <b>${rp(o.piutangSisa)}</b> <a href="#piutang">Kelola →</a></div>` : ''}
        </section>
        ${!kopi && !jual ? kondisiCard(o) : ''}
        ${o.vehicleId && !kopi && !jual ? `<section class="card" id="vhBox"><div class="card-head"><h2>Riwayat Kendaraan</h2><a href="#kendaraan/${o.vehicleId}">Semua →</a></div><div id="vhBody"><div class="loading"><div class="spinner"></div></div></div></section>` : ''}
      </aside>
    </div>`;
    bind();
    fillVehHist();
    bindKondisi(o, draw);
  }
  // Riwayat cuci/oli/servis kendaraan ini (dimuat sekali lalu disimpan)
  let vhCache = null;
  async function fillVehHist() {
    if (!$('#vhBody')) return;
    try {
      if (!vhCache) { const v = await db.get('vehicles', o.vehicleId); if (!v) { $('#vhBox').remove(); return; } v.id = o.vehicleId; vhCache = await loadVehHistory(v); }
      const { orders: hx, cat } = vhCache;
      const st = vehStats(hx.filter((x) => x.id !== id), cat);
      const kc = cuci ? kartuCuci(hx, id) : null;
      const kartu = kc ? `<div class="kartu-box">${kartuHTML(kc)}${o.status !== 'lunas' && o.status !== 'batal' ? (Number(o.potonganKartu) > 0 ? `<button class="btn sm ghost" data-act="kartu-off">${icon('undo')}Batalkan cuci gratis</button>` : kc.gratis ? `<button class="btn sm primary" data-act="kartu-on">${icon('check')}Pakai cuci gratis</button>` : '') : ''}</div>` : '';
      $('#vhBody') && ($('#vhBody').innerHTML = `${kartu}<div class="vh-sum mini">${vehSumCards(st)}</div>${vehTimelineHTML(hx, cat, { limit: 4, skip: id })}`);
      $$('#vhBody [data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act, b)));
    } catch (e) { $('#vhBody') && ($('#vhBody').innerHTML = `<p class="muted small">${esc(cleanMsg(e))}</p>`); }
  }

  function bind() {
    $('#selMech')?.addEventListener('change', async (e) => {
      const m = mechanics.find((x) => x.id === e.target.value);
      o.mechanicId = m?.id || ''; o.mechanicNama = m?.nama || '';
      await db.update('orders', id, { mechanicId: o.mechanicId, mechanicNama: o.mechanicNama });
      audit('Ganti ' + staffW.toLowerCase(), orderLabel(o), o.mechanicNama || '(kosong)');
      toast(staffW + ' diperbarui');
    });
    $('#diskon')?.addEventListener('change', async (e) => {
      const old = Number(o.diskon) || 0; const nv = Math.max(0, Number(e.target.value) || 0); if (nv === old) return;
      o.diskon = nv; o.total = calcTotal(o); await db.update('orders', id, { diskon: nv, total: o.total });
      audit('Ubah diskon nota', orderLabel(o), `${rp(old)} → ${rp(nv)}`); draw();
    });
    $('#reqNota')?.addEventListener('click', () => discountModal(null));
    $('#addJasa')?.addEventListener('click', openJasa);
    $('#addCuci')?.addEventListener('click', openCuci);
    $('#addMenu')?.addEventListener('click', openMenu);
    $('#addPart')?.addEventListener('click', openPart);
    $('#btnEditInfo')?.addEventListener('click', editInfo);
    $$('[data-qty]').forEach((inp) => inp.addEventListener('change', async () => { const it = o.items[+inp.dataset.qty], old = it.qty; const nv = Math.max(1, Number(inp.value) || 1); if (nv === old) return; it.qty = nv; await persistItems(); audit('Ubah qty item', orderLabel(o), `${it.nama}: ${old} → ${it.qty}`); draw(); }));
    $$('[data-price]').forEach((inp) => inp.addEventListener('change', async () => { const it = o.items[+inp.dataset.price], old = it.harga; const nv = Math.max(0, Number(inp.value) || 0); if (nv === old) return; it.harga = nv; await persistItems(); audit('Ubah harga item', orderLabel(o), `${it.nama}: ${rp(old)} → ${rp(it.harga)}`); draw(); }));
    $$('[data-rm]').forEach((b) => b.addEventListener('click', async () => { const [it] = o.items.splice(+b.dataset.rm, 1); await persistItems(); audit('Hapus item', orderLabel(o), `${it.nama} x${it.qty} @ ${rp(it.harga)}`); draw(); }));
    $$('[data-disc]').forEach((b) => b.addEventListener('click', () => discountModal(o.items[+b.dataset.disc])));
    $$('[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act, b)));
  }

  // Diskon: Admin/Management langsung; Kasir mengajukan ke Management
  function discountModal(it) {
    const base = it ? it.qty * it.harga : sum(o.items, (x) => lineNet(o, x));
    const cur = it ? itemDisc(o, it) : Number(o.diskon) || 0;
    if (!isAdmin() && pendFor(it ? it.uid : '')) return toast('Permintaan diskon untuk ini masih menunggu persetujuan.', 'err');
    modal({
      title: isAdmin() ? (it ? 'Diskon Item' : 'Diskon Nota') : 'Ajukan Diskon', submit: isAdmin() ? 'Terapkan diskon' : 'Kirim ke Management',
      body: `<div class="disc-head"><b>${esc(it ? it.nama : 'Seluruh nota')}</b><span>${it ? `${num(it.qty)} × ${rp(it.harga)} = ` : 'Subtotal '}${rp(base)}</span>${cur ? `<small>Diskon saat ini: ${rp(cur)}</small>` : ''}</div>
        <div class="grid-form">
          ${field({ name: 'mode', label: 'Jenis diskon', type: 'select', options: [['rp', 'Nominal (Rp)'], ['pct', 'Persen (%)']] })}
          ${field({ name: 'nilai', label: 'Besar diskon', type: 'number', step: 1, required: true, attrs: 'min="0"' }, cur || '')}
          ${field({ name: 'alasan', label: isAdmin() ? 'Catatan (opsional)' : 'Alasan diskon', full: true, required: !isAdmin(), placeholder: 'Contoh: pelanggan langganan, promo, barang cacat kemasan' })}
        </div>
        <div class="pay-change"><span>Potongan</span><strong id="dPrev">Rp 0</strong></div>
        ${isAdmin() ? '' : '<p class="muted small">Diskon baru berlaku setelah disetujui Management. Halaman akan diperbarui otomatis.</p>'}`,
      onOpen(form) {
        const prev = () => { const v = Number(form.nilai.value) || 0; const n = form.mode.value === 'pct' ? Math.round(base * Math.min(v, 100) / 100) : Math.min(v, base); $('#dPrev', form).textContent = `${rp(n)} → total item ${rp(base - n)}`; };
        form.nilai.oninput = prev; form.mode.onchange = prev; prev();
      },
      onSubmit: async (d) => {
        const n = d.mode === 'pct' ? Math.round(base * Math.min(d.nilai, 100) / 100) : Math.min(Number(d.nilai) || 0, base);
        const pct = base ? Math.round((n / base) * 1000) / 10 : 0;
        if (isAdmin()) {
          if (it) { o.diskonItem = { ...(o.diskonItem || {}), [it.uid]: n }; } else o.diskon = n;
          o.total = calcTotal(o);
          await db.update('orders', id, { items: o.items, ...(it ? { diskonItem: o.diskonItem } : { diskon: n }), total: o.total });
          audit(it ? 'Diskon item' : 'Diskon nota', orderLabel(o), `${it ? it.nama + ': ' : ''}${rp(n)} (${pct}%)${d.alasan ? ' · ' + d.alasan : ''}`);
          toast('Diskon diterapkan'); draw();
        } else {
          if (n <= 0) { toast('Isi besar diskon', 'err'); return false; }
          await persistItems(); // pastikan ID item tersimpan
          const req = { orderId: id, orderNo: o.no, jenisTransaksi: jual ? 'jual' : unit === 'bengkel' ? 'servis' : unit, label: orderLabel(o), itemUid: it ? it.uid : '', itemNama: it ? it.nama : 'Seluruh nota', dasar: base, nilai: n, persen: pct, alasan: d.alasan, status: 'menunggu', requestedBy: S.user.uid, requestedNama: S.staff?.nama || '' };
          await db.add('discountRequests', req);
          audit('Ajukan diskon', orderLabel(o), `${req.itemNama}: ${rp(n)} (${pct}%) · ${d.alasan}`);
          toast('Permintaan diskon dikirim ke Management');
        }
      },
    });
  }

  async function act(a, btn) {
    btn.disabled = true;
    try {
      if (a === 'start') { await setStatus('dikerjakan', { mulaiAt: nowISO() }); toast(cuci ? 'Mulai dicuci' : 'Servis mulai dikerjakan'); }
      else if (a === 'kasir') { location.hash = '#kasir/' + id; return; }
      else if (a === 'saji-buat') { await db.update('orders', id, { saji: 'dibuat' }); o.saji = 'dibuat'; refreshBadges(); syncTrack(o); toast('Pesanan sedang dibuat'); }
      else if (a === 'saji-done') { const u = o.items.map((i) => i.uid); await db.update('orders', id, { saji: 'disajikan', sajiUids: u, disajikanAt: nowISO() }); o.saji = 'disajikan'; o.sajiUids = u; refreshBadges(); syncTrack(o); toast('Pesanan disajikan'); }
      else if (a === 'track') { await shareTrack(o); return draw(); }
      else if (a === 'ticket') { printTicket(o); return draw(); }
      else if (a === 'split') { await splitBill(o, () => pageOrder(id)); return draw(); }
      else if (a === 'garansi') { S.prefill = { nopol: o.nopol, nama: o.customerNama, hp: o.hp, kendaraan: o.kendaraan, keluhan: `Klaim garansi ${o.no}: `, garansiDari: o.no }; location.hash = '#servis-baru'; return; }
      else if (a === 'kartu-on' || a === 'kartu-off') {
        const harga = Math.max(0, ...o.items.filter((i) => i.type === 'cuci').map((i) => Number(i.harga) || 0));
        o.potonganKartu = a === 'kartu-on' ? harga : 0; o.total = calcTotal(o);
        await db.update('orders', id, { potonganKartu: o.potonganKartu, total: o.total });
        audit(a === 'kartu-on' ? 'Pakai kartu cuci gratis' : 'Batal kartu cuci gratis', orderLabel(o), rp(harga)); syncTrack(o);
        toast(a === 'kartu-on' ? `Cuci gratis diterapkan (− ${rp(harga)})` : 'Kartu cuci dibatalkan');
      }
      else if (a === 'finish') {
        if (!o.items.length && !(await confirmBox(cuci ? 'Belum ada paket cuci. Tetap tandai selesai?' : 'Belum ada item jasa/sparepart. Tetap tandai selesai?'))) return draw();
        const kurang = o.items.filter((i) => i.type === 'part' && partMap[i.refId] && (Number(partMap[i.refId].stok) || 0) < i.qty);
        if (kurang.length && !(await confirmBox(`Stok tidak mencukupi untuk: ${kurang.map((i) => i.nama).join(', ')}. Stok akan menjadi minus. Lanjutkan?`))) return draw();
        await deduct();
        await setStatus('selesai', { selesaiAt: nowISO(), stokDipotong: true });
        toast(cuci ? 'Selesai dicuci — siap diambil & dibayar' : 'Servis selesai — stok sparepart dipotong');
        if (cuci && o.hp && (await confirmBox('Kabari pelanggan lewat WhatsApp bahwa kendaraannya sudah bersih?', 'Kirim WA'))) window.open(waLink(o.hp, waMessage(o)), '_blank', 'noopener');
      } else if (a === 'reopen') { await restore(); await setStatus('dikerjakan', { stokDipotong: false }); toast('Work order dibuka kembali, stok dikembalikan'); }
      else if (a === 'cancel') {
        if (!(await confirmBox(jual ? 'Batalkan penjualan ini?' : kopi ? 'Batalkan pesanan ini?' : cuci ? 'Batalkan order cuci ini?' : 'Batalkan work order ini?', 'Ya, batalkan', true))) return draw();
        if (kopi && o.saji && o.saji !== 'disajikan') { await db.update('orders', id, { saji: 'disajikan' }); o.saji = 'disajikan'; }
        await restore(); await setStatus('batal', { stokDipotong: false, batalAt: nowISO() }); toast('Dibatalkan');
      } else if (a === 'reactivate') { await setStatus(jual ? 'draft' : 'antri'); }
      else if (a === 'pay') {
        if (!o.items.length) { toast('Belum ada item.', 'err'); return draw(); }
        await payOrders([o], { after: () => { if (location.hash === '#order/' + id) pageOrder(id); } });
        return draw();
      } else if (a === 'unpay') {
        if (await unpayOrder(o)) { const fresh = await db.get('orders', id); if (fresh) { Object.assign(o, fresh); o.items ||= []; } }
      } else if (a === 'koreksi') { orderCorrection(o); }
      else if (a === 'print') { printNota(o); }
      else if (a === 'receipt') { receiptModal(o); }
      else if (a === 'wa') { window.open(waLink(o.hp, waMessage(o)), '_blank', 'noopener'); }
      else if (a === 'delete') {
        if (o.billId) { toast(`Transaksi ini dibayar bersama tagihan lain (${o.billNo}). Batalkan pembayarannya dulu sebelum menghapus.`, 'err'); return draw(); }
        if (!(await confirmDelete(`Hapus permanen ${o.no}? Tindakan ini tidak bisa dibatalkan.`))) return draw();
        await restore(); if (o.receiptId) await db.remove('receipts', o.receiptId).catch(() => {}); await db.remove('orders', id);
        audit(jual ? 'Hapus penjualan' : 'Hapus work order', orderLabel(o), `Status ${o.status} · total ${rp(o.total)} · ${o.customerNama} · item: ${(o.items || []).map((i) => i.nama + ' x' + i.qty).join(', ')}`);
        toast('Dihapus'); refreshBadges(); location.hash = backHref; return;
      }
      const LBL = { start: cuci ? 'Mulai cuci' : 'Mulai kerjakan WO', finish: cuci ? 'Selesai dicuci' : 'Tandai WO selesai (stok dipotong)', reopen: 'Buka kembali (stok dikembalikan)', cancel: jual ? 'Batalkan penjualan' : kopi ? 'Batalkan pesanan kopi' : cuci ? 'Batalkan order cuci' : 'Batalkan WO', reactivate: 'Aktifkan lagi', 'saji-buat': 'Barista mulai buat', 'saji-done': 'Pesanan disajikan' };
      if (LBL[a]) audit(LBL[a], orderLabel(o), `Total ${rp(o.total)}`);
      draw();
    } catch (e) { toast(e.message, 'err'); draw(); }
  }

  function openJasa() {
    const list = [...jasa].sort((a, b) => a.nama.localeCompare(b.nama));
    modal({
      title: 'Tambah Jasa', submit: 'Tambahkan',
      body: `<div class="grid-form">
        <label class="field full"><span>Pilih dari daftar jasa</span><select name="refId" ${isAdmin() ? '' : 'required'}><option value="">${isAdmin() ? '— Jasa lain (isi manual) —' : '— Pilih jasa —'}</option>
          ${list.map((j) => `<option value="${j.id}">${esc(j.nama)} — ${rp(j.harga)}</option>`).join('')}</select></label>
        ${field({ name: 'nama', label: 'Nama jasa', required: true, full: true, attrs: isAdmin() ? '' : 'readonly' })}
        ${field({ name: 'qty', label: 'Qty', type: 'number', min: 1 }, 1)}
        ${field({ name: 'harga', label: 'Harga (Rp)', type: 'number', step: 500, required: true, attrs: isAdmin() ? '' : 'readonly' })}
      </div>`,
      onOpen(form) {
        form.refId.onchange = () => { const j = jasa.find((x) => x.id === form.refId.value); if (j) { form.nama.value = j.nama; form.harga.value = j.harga; } };
      },
      onSubmit: async (d) => {
        o.items.push({ uid: newUid(), type: 'jasa', refId: d.refId || '', nama: d.nama, qty: Math.max(1, d.qty || 1), harga: d.harga });
        await persistItems(); audit('Tambah jasa', orderLabel(o), `${d.nama} x${Math.max(1, d.qty || 1)} @ ${rp(d.harga)}`); draw(); toast('Jasa ditambahkan');
      },
    });
  }

  function openPart() {
    const list = [...parts].sort((a, b) => a.nama.localeCompare(b.nama));
    const opts = (q = '') => list.filter((p) => !q || `${p.nama} ${p.kode} ${p.kategori}`.toLowerCase().includes(q.toLowerCase()))
      .map((p) => `<option value="${p.id}">${esc(p.nama)} · stok ${num(p.stok)} · ${rp(p.hargaJual)}</option>`).join('');
    modal({
      title: 'Tambah Sparepart', submit: 'Tambahkan',
      body: `<label class="field full"><span>Cari sparepart</span><input type="search" id="pq" placeholder="Ketik nama, kode, atau kategori…"></label>
        <label class="field full"><span>Sparepart <b class="req">*</b></span><select name="refId" required size="7" class="listbox">${opts()}</select></label>
        <div class="grid-form">${field({ name: 'qty', label: 'Qty', type: 'number', min: 1 }, 1)}${field({ name: 'harga', label: 'Harga satuan (Rp)', type: 'number', step: 500, required: true, attrs: isAdmin() ? '' : 'readonly' })}</div>
        <div class="hint" id="stokInfo"></div>`,
      onOpen(form) {
        const info = () => {
          const p = partMap[form.refId.value];
          const el = $('#stokInfo', form);
          if (!p) { el.textContent = ''; return; }
          const kurang = (Number(p.stok) || 0) < (Number(form.qty.value) || 1);
          el.className = 'hint ' + (kurang ? 'warn' : 'ok');
          el.textContent = `Stok tersedia: ${num(p.stok)} ${p.satuan || ''}${kurang ? ' — stok tidak mencukupi!' : ''}`;
        };
        $('#pq', form).oninput = (e) => { form.refId.innerHTML = opts(e.target.value); info(); };
        form.refId.onchange = () => { const p = partMap[form.refId.value]; if (p) form.harga.value = p.hargaJual || 0; info(); };
        form.qty.oninput = info;
      },
      onSubmit: async (d) => {
        const p = partMap[d.refId];
        if (!p) { toast('Pilih sparepart', 'err'); return false; }
        const ex = o.items.find((i) => i.type === 'part' && i.refId === p.id && i.harga === d.harga && !itemDisc(o, i));
        if (ex) ex.qty += Math.max(1, d.qty || 1);
        else o.items.push({ uid: newUid(), type: 'part', refId: p.id, kode: p.kode || '', nama: p.nama, qty: Math.max(1, d.qty || 1), harga: d.harga });
        await persistItems(); audit('Tambah sparepart', orderLabel(o), `${p.nama} x${Math.max(1, d.qty || 1)} @ ${rp(d.harga)}`); draw(); toast('Sparepart ditambahkan');
      },
    });
  }

  // Doorsmeer: tambah paket / layanan cuci
  function openCuci() {
    const jk = o.jenisKendaraan;
    const list = pakets.filter((p) => p.aktif !== false && (!jk || !p.jenis || p.jenis === 'semua' || p.jenis === jk)).sort((a, b) => a.harga - b.harga);
    modal({
      title: 'Tambah Paket / Layanan Cuci', submit: 'Tambahkan',
      body: `<label class="field full"><span>Paket ${jk ? '(' + esc(jenisLabel(jk)) + ')' : ''} <b class="req">*</b></span><select name="refId" required size="8" class="listbox">${list.map((p) => `<option value="${p.id}">${esc(p.nama)} · ${esc(p.kategori || '')} · ${rp(p.harga)}</option>`).join('')}</select></label>
        <div class="grid-form">${field({ name: 'qty', label: 'Qty', type: 'number', min: 1 }, 1)}${field({ name: 'harga', label: 'Harga (Rp)', type: 'number', step: 500, required: true, attrs: isAdmin() ? '' : 'readonly' })}</div>`,
      onOpen(form) { form.refId.onchange = () => { const p = list.find((x) => x.id === form.refId.value); if (p) form.harga.value = p.harga; }; },
      onSubmit: async (d) => {
        const p = list.find((x) => x.id === d.refId);
        if (!p) { toast('Pilih paket', 'err'); return false; }
        o.items.push({ uid: newUid(), type: 'cuci', refId: p.id, nama: p.nama, qty: Math.max(1, d.qty || 1), harga: d.harga });
        await persistItems(); audit('Tambah paket cuci', orderLabel(o), `${p.nama} @ ${rp(d.harga)}`); draw(); toast('Paket ditambahkan');
      },
    });
  }

  // Coffee Shop: tambah menu ke pesanan terbuka (item baru otomatis dikirim ke barista)
  function openMenu() {
    const list = menus.filter((m) => m.aktif !== false).sort((a, b) => String(a.kategori).localeCompare(String(b.kategori)) || a.nama.localeCompare(b.nama));
    const opts = (q = '') => list.filter((m) => !q || `${m.nama} ${m.kategori}`.toLowerCase().includes(q.toLowerCase())).map((m) => `<option value="${m.id}">${esc(m.nama)} · ${esc(m.kategori || '')} · ${rp(m.harga)}</option>`).join('');
    modal({
      title: 'Tambah Menu', submit: 'Tambahkan',
      body: `<label class="field full"><span>Cari menu</span><input type="search" id="mq" placeholder="Ketik nama menu…"></label>
        <label class="field full"><span>Menu <b class="req">*</b></span><select name="refId" required size="8" class="listbox">${opts()}</select></label>
        <div class="grid-form">${field({ name: 'qty', label: 'Qty', type: 'number', min: 1 }, 1)}${field({ name: 'catatanItem', label: 'Catatan (opsional)', placeholder: 'less sugar, es sedikit…' })}</div>`,
      onOpen(form) { $('#mq', form).oninput = (e) => { form.refId.innerHTML = opts(e.target.value); }; },
      onSubmit: async (d) => {
        const m = list.find((x) => x.id === d.refId);
        if (!m) { toast('Pilih menu', 'err'); return false; }
        const nama = m.nama + (d.catatanItem ? ` (${d.catatanItem})` : '');
        const ex = o.items.find((i) => i.type === 'menu' && i.refId === m.id && i.nama === nama && !itemDisc(o, i) && !(o.sajiUids || []).includes(i.uid));
        if (ex) ex.qty += Math.max(1, d.qty || 1);
        else o.items.push({ uid: newUid(), type: 'menu', refId: m.id, nama, qty: Math.max(1, d.qty || 1), harga: Number(m.harga) || 0 });
        o.total = calcTotal(o);
        const patch = { items: o.items, total: o.total };
        if (o.saji === 'disajikan' || !o.saji) { patch.saji = 'baru'; o.saji = 'baru'; }
        await db.update('orders', id, patch);
        audit('Tambah menu', orderLabel(o), `${nama} x${Math.max(1, d.qty || 1)}`); refreshBadges(); draw(); toast('Menu ditambahkan — dikirim ke barista');
      },
    });
  }

  function editInfo() {
    if (kopi) {
      return modal({
        title: 'Ubah Pemesan',
        body: fieldsHTML([
          { name: 'customerNama', label: 'Nama pemesan', full: true, placeholder: 'Tamu' },
          { name: 'meja', label: 'Meja / lokasi', placeholder: '4 / Ruang tunggu / Bungkus' },
          { name: 'hp', label: 'No. WhatsApp', type: 'tel' },
          { name: 'catatan', label: 'Catatan', type: 'textarea', full: true },
        ], o),
        onSubmit: async (d) => {
          const patch = { customerNama: d.customerNama || 'Tamu', meja: d.meja, hp: d.hp, catatan: d.catatan };
          await db.update('orders', id, patch);
          audit('Ubah pemesan kopi', orderLabel(o), diffText(o, patch, ['customerNama', 'meja', 'hp', 'catatan'], { customerNama: 'Nama', meja: 'Meja', hp: 'HP', catatan: 'Catatan' }));
          Object.assign(o, patch); draw(); toast('Tersimpan');
        },
      });
    }
    if (cuci) {
      return modal({
        title: 'Ubah Info Cuci',
        body: fieldsHTML([
          { name: 'customerNama', label: 'Nama pelanggan', full: true },
          { name: 'hp', label: 'No. WhatsApp', type: 'tel' },
          { name: 'jenisKendaraan', label: 'Jenis kendaraan', type: 'select', options: JENIS_KEND },
          { name: 'keluhan', label: 'Permintaan khusus', type: 'textarea', full: true },
          { name: 'catatan', label: 'Catatan internal', type: 'textarea', full: true, placeholder: 'mis. ada baret di pintu kiri sebelum dicuci' },
        ], o),
        onSubmit: async (d) => {
          const patch = { customerNama: d.customerNama || o.customerNama, hp: d.hp, jenisKendaraan: d.jenisKendaraan, keluhan: d.keluhan, catatan: d.catatan };
          await db.update('orders', id, patch);
          if (o.vehicleId && d.jenisKendaraan) db.update('vehicles', o.vehicleId, { jenis: d.jenisKendaraan }).catch(() => {});
          audit('Ubah info cuci', orderLabel(o), diffText(o, patch, ['customerNama', 'hp', 'jenisKendaraan', 'keluhan', 'catatan']));
          Object.assign(o, patch); draw(); toast('Tersimpan');
        },
      });
    }
    if (jual) {
      return modal({
        title: 'Ubah Pembeli',
        body: fieldsHTML([
          { name: 'customerNama', label: 'Nama pembeli', full: true, placeholder: 'Pembeli Umum' },
          { name: 'hp', label: 'No. WhatsApp (untuk kirim kuitansi)', type: 'tel', full: true },
          { name: 'catatan', label: 'Catatan', type: 'textarea', full: true },
        ], o),
        onSubmit: async (d) => {
          const patch = { customerNama: d.customerNama || 'Pembeli Umum', hp: d.hp, catatan: d.catatan };
          await db.update('orders', id, patch);
          audit('Ubah data pembeli', orderLabel(o), diffText(o, patch, ['customerNama', 'hp', 'catatan'], { customerNama: 'Nama', hp: 'HP', catatan: 'Catatan' }));
          Object.assign(o, patch); draw(); toast('Tersimpan');
        },
      });
    }
    modal({
      title: 'Ubah Info Servis',
      body: fieldsHTML([
        { name: 'km', label: 'Kilometer', type: 'number' },
        { name: 'estimasi', label: 'Estimasi selesai', type: 'datetime-local' },
        { name: 'keluhan', label: 'Keluhan / permintaan', type: 'textarea', full: true, required: true },
        { name: 'catatan', label: 'Catatan mekanik / internal', type: 'textarea', full: true, placeholder: 'Temuan saat pengecekan, rekomendasi servis berikutnya…' },
      ], { ...o, estimasi: toLocalInput(o.estimasi) }),
      onSubmit: async (d) => {
        const patch = { km: d.km, keluhan: d.keluhan, catatan: d.catatan, estimasi: d.estimasi ? new Date(d.estimasi).toISOString() : '' };
        await db.update('orders', id, patch);
        if (o.vehicleId && d.km) db.update('vehicles', o.vehicleId, { kmTerakhir: d.km }).catch(() => {});
        audit('Ubah info WO', orderLabel(o), diffText(o, patch, ['km', 'keluhan', 'catatan'], { km: 'KM', keluhan: 'Keluhan', catatan: 'Catatan' }));
        Object.assign(o, patch); draw(); toast('Info diperbarui');
      },
    });
  }

  // Pantau permintaan diskon untuk transaksi ini (realtime). Bila diputuskan → muat ulang data.
  let firstWatch = true;
  S.unsub = db.watchQ('discountRequests', [['orderId', '==', id]], async (rows) => {
    const before = pending.map((p) => p.id).join();
    pending = rows.filter((r) => r.status === 'menunggu');
    const decided = rows.filter((r) => r.status !== 'menunggu' && r.keputusanAt && Date.now() - new Date(r.keputusanAt) < 60000);
    if (!firstWatch && before !== pending.map((p) => p.id).join()) {
      const fresh = await db.get('orders', id);
      if (fresh) { Object.assign(o, fresh); o.items ||= []; }
      const last = decided.sort((a, b) => (b.keputusanAt || '').localeCompare(a.keputusanAt || ''))[0];
      if (last) { beep(); toast(last.status === 'disetujui' ? `✓ Diskon ${rp(last.nilai)} disetujui` : `✗ Diskon ditolak${last.catatanKeputusan ? ': ' + last.catatanKeputusan : ''}`, last.status === 'disetujui' ? 'ok' : 'err'); }
    }
    firstWatch = false;
    if ($('.wo-grid') || !view.innerHTML.includes('wo-grid')) draw();
  }, () => { draw(); });
}

/* =========================================================
   PERSETUJUAN DISKON (Management & Admin)
   ========================================================= */
async function decideDiscount(req, approve, note = '') {
  const o = await db.get('orders', req.orderId);
  let status = approve ? 'disetujui' : 'ditolak';
  if (!o || !EDITABLE.concat('selesai').includes(o.status)) status = 'kedaluwarsa';
  if (status === 'disetujui') {
    const patch = {};
    if (req.itemUid) {
      const it = (o.items || []).find((i) => i.uid === req.itemUid);
      if (!it) status = 'kedaluwarsa';
      else patch.diskonItem = { ...(o.diskonItem || {}), [req.itemUid]: Math.min(Number(req.nilai) || 0, it.qty * it.harga) };
    } else patch.diskon = Number(req.nilai) || 0;
    if (status === 'disetujui') { patch.total = calcTotal({ ...o, ...patch }); await db.update('orders', o.id, patch); }
  }
  await db.update('discountRequests', req.id, { status, keputusanOleh: S.staff?.nama || '', keputusanUid: S.user.uid, keputusanAt: nowISO(), catatanKeputusan: note });
  audit(status === 'disetujui' ? 'Setujui diskon' : status === 'ditolak' ? 'Tolak diskon' : 'Diskon kedaluwarsa', req.label || req.orderNo, `${req.itemNama}: ${rp(req.nilai)} (${req.persen}%) · diajukan ${showName(req.requestedNama)}${note ? ' · ' + note : ''}`);
  return status;
}

/* =========================================================
   KAS HARIAN (buka & tutup kas laci kasir)
   - Kasir: buka kas (modal awal) → transaksi → tutup kas (hitung uang fisik, tanpa
     melihat angka "seharusnya") → setor ke Management.
   - Management/Admin: akses penuh — buka/tutup atas nama kasir, verifikasi setoran,
     buka ulang, ubah, hitung ulang, hapus.
   Uang seharusnya di laci = modal awal + penerimaan TUNAI − pengeluaran tunai dari laci.
   ========================================================= */
const PECAHAN = [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100];
const KAS_ST = { buka: { label: 'Buka', cls: 's-kerja' }, tutup: { label: 'Menunggu verifikasi', cls: 's-antri' }, diverifikasi: { label: 'Terverifikasi', cls: 's-selesai' } };
const kasDay = (s) => dayKey(s?.openedAt || '');
const kasStale = (s) => s && kasDay(s) < today();
const jamTutup = () => (/^\d{1,2}:\d{2}$/.test(S.settings.jamTutupKas || '') ? S.settings.jamTutupKas : '17:00');

function kasBadge() {
  const b = $('#nav a[data-r="kas"] .badge');
  if (b) { b.textContent = S.kas ? (kasStale(S.kas) ? '!' : 'Buka') : 'Tutup'; b.hidden = false; b.classList.toggle('off', !S.kas); }
}
function startKasWatch() {
  S.kasWatch?.(); S.corWatch?.(); clearInterval(S.kasTimer);
  let first = true;
  S.kasWatch = db.watchQ('cashSessions', [['status', '==', 'buka']], (rows) => {
    S.kas = rows.sort((a, b) => (b.openedAt || '').localeCompare(a.openedAt || ''))[0] || null;
    kasBadge();
    if (first) { first = false; if (isKasir() && !S.kasPrompted) { S.kasPrompted = true; clearTimeout(S.kasPromptT); S.kasPromptT = setTimeout(() => kasPrompt(), 700); } }
    if (/^#(kas|dashboard)?$/.test(location.hash || '') && !$('.modal-wrap')) router();
  }, () => {});
  if (isKasir()) {
    S.kasTimer = setInterval(kasReminder, 60000);
    // Kasir: kabar keputusan koreksi dari Management
    let known = null;
    S.corWatch = db.watchQ('corrections', [['byUid', '==', S.user.uid]], (rows) => {
      if (known) rows.filter((r) => r.status !== 'menunggu' && known.get(r.id) === 'menunggu').forEach((r) => {
        beep(); toast(r.status === 'disetujui' ? `✓ Koreksi disetujui: ${r.label}` : `✗ Koreksi ditolak: ${r.label}${r.catatanKeputusan ? ' — ' + r.catatanKeputusan : ''}`, r.status === 'disetujui' ? 'ok' : 'err');
      });
      known = new Map(rows.map((r) => [r.id, r.status]));
    }, () => {});
  }
}

// Pop-up saat kasir masuk: buka kas / tutup kas kemarin
function kasPrompt(force = false) {
  if ($('.modal-wrap') && !force) return;
  if (S.kas && kasStale(S.kas)) {
    return modal({
      title: 'Kas belum ditutup', submit: 'Tutup kas sekarang',
      body: `<div class="kas-pop warn">${icon('alert')}<div><b>Kas tanggal ${fmtDate(kasDay(S.kas))} masih terbuka.</b><small>Tutup dulu kas tersebut sebelum memulai transaksi hari ini.</small></div></div>`,
      onSubmit: () => { setTimeout(() => openCloseKas(S.kas), 50); },
    });
  }
  if (!S.kas) openOpenKas(true);
}
let kasLastRemind = 0;
function kasReminder() {
  if (!S.kas || !isKasir()) return;
  const now = new Date(), [h, m] = jamTutup().split(':').map(Number);
  const due = kasStale(S.kas) || now.getHours() * 60 + now.getMinutes() >= h * 60 + m;
  if (!due || Date.now() - kasLastRemind < 30 * 60000 || $('.modal-wrap')) return;
  kasLastRemind = Date.now();
  beep(); showSysNotif('Waktunya tutup kas', `Jam tutup kas ${jamTutup()}. Hitung uang di laci lalu tutup kas.`, 'kas-tutup', './index.html#kas');
  modal({
    title: 'Waktunya Tutup Kas', submit: 'Tutup kas sekarang',
    body: `<div class="kas-pop">${icon('clock')}<div><b>Sudah lewat jam tutup kas (${jamTutup()}).</b><small>Jika masih ada transaksi, pilih "Nanti" — pengingat muncul lagi 30 menit kemudian.</small></div></div>`,
    onSubmit: () => { setTimeout(() => openCloseKas(S.kas), 50); },
  });
}
// Dipanggil sebelum kasir menerima uang / mencatat pengeluaran tunai
function kasReady() {
  if (!isKasir()) return true;
  if (S.kas && !kasStale(S.kas)) return true;
  toast(S.kas ? 'Tutup dulu kas kemarin' : 'Buka kas dulu sebelum menerima pembayaran', 'err');
  kasPrompt(true);
  return false;
}

async function lastClosedKas() {
  const rows = await db.find('cashSessions', [['tanggal', '>=', addDays(today(), -14)]]).catch(() => []);
  return rows.filter((r) => r.status !== 'buka').sort((a, b) => (b.closedAt || '').localeCompare(a.closedAt || ''))[0] || null;
}

async function openOpenKas(fromPrompt = false) {
  if (S.kas) { toast('Kas sudah dibuka', 'err'); return; }
  const last = await lastClosedKas();
  const kasir = isAdmin() ? (await db.list('staff')).filter((s) => ['staf', 'admin'].includes(s.role)) : [];
  if ($('.modal [name=modalAwal]')) return;
  modal({
    title: 'Buka Kas', submit: 'Buka kas',
    body: `${fromPrompt ? `<div class="kas-pop">${icon('cash')}<div><b>Kas hari ini belum dibuka.</b><small>Hitung uang modal (kembalian) di laci, lalu buka kas agar bisa menerima pembayaran.</small></div></div>` : ''}
      ${last ? `<p class="muted small">Sisa laci dari penutupan terakhir (${fmtDT(last.closedAt)}): <b>${rp(last.sisaLaci)}</b></p>` : ''}`
      + fieldsHTML([
        { name: 'modalAwal', label: 'Uang modal di laci (Rp)', type: 'number', step: 500, required: true, full: true },
        ...(isAdmin() && kasir.length ? [{ name: 'atasNama', label: 'Kasir yang bertugas', type: 'select', full: true, options: [['', '— Saya sendiri —'], ...kasir.map((s) => [s.id, showName(s.nama)])] }] : []),
        { name: 'catatanBuka', label: 'Catatan (opsional)', full: true },
      ], { modalAwal: last ? Number(last.sisaLaci) || 0 : 0 }),
    onSubmit: async (d) => {
      if (S.kas) { toast('Kas sudah dibuka', 'err'); return; }
      const who = d.atasNama ? kasir.find((s) => s.id === d.atasNama) : null;
      const rec = { status: 'buka', tanggal: today(), modalAwal: d.modalAwal, openedAt: nowISO(), openedUid: S.user.uid, openedNama: S.staff?.nama || '',
        kasirUid: who?.id || S.user.uid, kasirNama: who ? who.nama : S.staff?.nama || '', catatanBuka: d.catatanBuka || '' };
      if (last && d.modalAwal !== Number(last.sisaLaci || 0)) rec.selisihBuka = d.modalAwal - Number(last.sisaLaci || 0);
      const id = await db.add('cashSessions', rec);
      S.kas = { id, ...rec }; kasBadge();
      audit('Buka kas', fmtDate(rec.tanggal), `Modal awal ${rp(d.modalAwal)}${who ? ' · kasir ' + who.nama : ''}${rec.selisihBuka ? ' · beda dengan sisa laci terakhir ' + rp(rec.selisihBuka) : ''}`);
      toast('Kas dibuka — ' + rp(d.modalAwal));
      if ((location.hash || '').match(/^#(kas|dashboard)?$/)) router();
    },
  });
}

async function kasSummary(s) {
  const a0 = s.openedAt, a1 = s.closedAt || nowISO();
  const [ords, exps, pbs] = await Promise.all([
    db.find('orders', [['paidAt', '>=', a0], ['paidAt', '<=', a1]]),
    db.find('expenses', [['dariKas', '==', true], ['kasId', '==', s.id]]),
    db.find('piutangBayar', [['kasId', '==', s.id]]).catch(() => []),
  ]);
  const lunas = ords.filter((o) => o.status === 'lunas');
  const tunai = lunas.filter((o) => o.metodeBayar === 'Tunai');
  const nonTunai = {};
  lunas.filter((o) => o.metodeBayar !== 'Tunai').forEach((o) => { nonTunai[o.metodeBayar || '-'] = (nonTunai[o.metodeBayar || '-'] || 0) + (Number(o.total) || 0); });
  const keluar = exps.filter((e) => e.metode === 'Tunai');
  const pbT = pbs.filter((p) => p.metode === 'Tunai');
  pbs.filter((p) => p.metode !== 'Tunai').forEach((p) => { nonTunai['Pelunasan ' + p.metode] = (nonTunai['Pelunasan ' + p.metode] || 0) + (Number(p.jumlah) || 0); });
  delete nonTunai.Tempo;
  const masukTunai = sum(tunai, (o) => o.total) + sum(pbT, (p) => p.jumlah), keluarTunai = sum(keluar, (e) => e.jumlah);
  return { masukTunai, nTunai: new Set(tunai.map((o) => o.billId || o.id)).size, nonTunai, nTrx: new Set(lunas.map((o) => o.billId || o.id)).size, keluarTunai, nKeluar: keluar.length, seharusnya: (Number(s.modalAwal) || 0) + masukTunai - keluarTunai, ords: lunas, exps: keluar };
}

const pecahanHTML = () => `<div class="pecahan">${PECAHAN.map((p) => `<label><span>${p >= 1000 ? num(p / 1000) + 'rb' : num(p)}</span><input type="number" min="0" step="1" inputmode="numeric" data-pc="${p}" placeholder="0"><b data-pt="${p}">0</b></label>`).join('')}</div>`;

async function openCloseKas(s) {
  if (!s) { toast('Tidak ada kas yang terbuka', 'err'); return; }
  const sm = isAdmin() ? await kasSummary(s) : null;
  modal({
    title: 'Tutup Kas — ' + fmtDate(kasDay(s)), submit: 'Tutup kas', wide: true,
    body: `<p class="muted small">Dibuka ${fmtDT(s.openedAt)} oleh ${esc(showName(s.openedNama))} · modal awal <b>${rp(s.modalAwal)}</b></p>
      ${sm ? `<div class="pl kas-exp"><div class="pl-row"><span>Modal awal</span><span>${rp(s.modalAwal)}</span></div>
        <div class="pl-row"><span>+ Penerimaan tunai (${sm.nTunai})</span><span>${rp(sm.masukTunai)}</span></div>
        <div class="pl-row minus"><span>− Pengeluaran tunai dari laci (${sm.nKeluar})</span><span>${rp(sm.keluarTunai)}</span></div>
        <div class="pl-row grand"><span>Seharusnya di laci</span><span>${rp(sm.seharusnya)}</span></div></div>`
        : `<div class="hint">${icon('alert')}<div>Hitung <b>semua uang di laci</b> per pecahan. Angka "seharusnya" akan muncul setelah kas ditutup.</div></div>`}
      <h4 class="sub-h">Hitung uang fisik</h4>${pecahanHTML()}`
      + fieldsHTML([
        { name: 'fisik', label: 'Total uang di laci (Rp)', type: 'number', step: 100, required: true },
        { name: 'setor', label: 'Disetor ke Management (Rp)', type: 'number', step: 500 },
        { name: 'catatanTutup', label: 'Catatan (opsional)', full: true, placeholder: 'mis. ada uang pecahan rusak' },
      ], { fisik: 0, setor: 0 })
      + `<div class="pay-change"><span>Sisa di laci (modal besok)</span><strong id="sisaL">Rp 0</strong></div>`,
    onOpen(form) {
      let manual = false;
      const upd = () => ($('#sisaL', form).textContent = rp(Math.max(0, (Number(form.fisik.value) || 0) - (Number(form.setor.value) || 0))));
      const calc = () => {
        let t = 0;
        $$('[data-pc]', form).forEach((i) => { const v = (Number(i.value) || 0) * Number(i.dataset.pc); t += v; $(`[data-pt="${i.dataset.pc}"]`, form).textContent = num(v); });
        if (!manual || t) { form.fisik.value = t; manual = false; }
        form.setor.value = Math.max(0, (Number(form.fisik.value) || 0) - (Number(s.modalAwal) || 0));
        upd();
      };
      $$('[data-pc]', form).forEach((i) => (i.oninput = calc));
      form.fisik.oninput = () => { manual = true; form.setor.value = Math.max(0, (Number(form.fisik.value) || 0) - (Number(s.modalAwal) || 0)); upd(); };
      form.setor.oninput = upd;
    },
    onSubmit: async (d, form) => {
      if (d.setor > d.fisik) { toast('Setoran melebihi uang di laci', 'err'); return false; }
      const fresh = await db.get('cashSessions', s.id);
      if (!fresh || fresh.status !== 'buka') { toast('Kas ini sudah ditutup', 'err'); return; }
      const closedAt = nowISO();
      const r = await kasSummary({ ...s, closedAt });
      const pecahan = {}; $$('[data-pc]', form).forEach((i) => { if (Number(i.value)) pecahan[i.dataset.pc] = Number(i.value); });
      const patch = { status: 'tutup', closedAt, closedUid: S.user.uid, closedNama: S.staff?.nama || '', fisik: d.fisik, pecahan, setor: d.setor || 0, sisaLaci: d.fisik - (d.setor || 0),
        catatanTutup: d.catatanTutup || '', masukTunai: r.masukTunai, nonTunai: r.nonTunai, nTrx: r.nTrx, keluarTunai: r.keluarTunai, seharusnya: r.seharusnya, selisih: d.fisik - r.seharusnya };
      await db.update('cashSessions', s.id, patch);
      S.kas = null; kasBadge();
      audit('Tutup kas', fmtDate(kasDay(s)), `Fisik ${rp(d.fisik)} · seharusnya ${rp(r.seharusnya)} · selisih ${rp(patch.selisih)} · setor ${rp(patch.setor)}`);
      setTimeout(() => kasResult({ ...s, ...patch }), 60);
    },
  });
}

function kasResult(s) {
  const sel = Number(s.selisih) || 0;
  modal({
    title: 'Kas Ditutup', submit: sel ? 'Kirim penjelasan' : 'Selesai', hideSubmit: !sel,
    body: `<div class="kas-res ${sel === 0 ? 'ok' : sel > 0 ? 'lebih' : 'kurang'}">
        <span>${sel === 0 ? 'Kas COCOK' : sel > 0 ? 'Kas LEBIH' : 'Kas KURANG'}</span><strong>${sel ? (sel > 0 ? '+ ' : '− ') + rp(Math.abs(sel)) : rp(0)}</strong></div>
      <div class="pl">
        <div class="pl-row"><span>Seharusnya di laci</span><span>${rp(s.seharusnya)}</span></div>
        <div class="pl-row"><span>Uang fisik</span><span>${rp(s.fisik)}</span></div>
        <div class="pl-row"><span>Disetor ke Management</span><span>${rp(s.setor)}</span></div>
        <div class="pl-row sub"><span>Sisa di laci (modal besok)</span><span>${rp(s.sisaLaci)}</span></div>
      </div>
      ${sel ? fieldsHTML([{ name: 'catatanSelisih', label: 'Penjelasan selisih (dikirim ke Management)', type: 'textarea', rows: 2, full: true, required: true }]) : '<p class="muted small">Serahkan setoran ke Management. Management akan memverifikasi.</p>'}`,
    onSubmit: async (d) => { await db.update('cashSessions', s.id, { catatanSelisih: d.catatanSelisih }); toast('Penjelasan terkirim'); },
    onClose: () => { if ((location.hash || '').match(/^#(kas|dashboard)?$/)) router(); },
  });
}

async function kasExcel(rows, from, to) {
  const sheets = [{ name: 'Kas Harian', title: 'REKAP KAS HARIAN', subtitle: `${fmtDate(from)} – ${fmtDate(to)}`,
    columns: [{ label: 'Tanggal', width: 13 }, { label: 'Kasir', width: 16 }, { label: 'Buka', width: 16 }, { label: 'Tutup', width: 16 }, { label: 'Modal Awal', width: 14, type: 'money' }, { label: 'Tunai Masuk', width: 14, type: 'money' }, { label: 'Tunai Keluar', width: 14, type: 'money' }, { label: 'Seharusnya', width: 14, type: 'money' }, { label: 'Fisik', width: 14, type: 'money' }, { label: 'Selisih', width: 12, type: 'money' }, { label: 'Setor', width: 14, type: 'money' }, { label: 'Status', width: 16 }, { label: 'Catatan', width: 34 }],
    rows: rows.map((s) => [fmtDate(kasDay(s)), showName(s.kasirNama || s.openedNama), fmtDT(s.openedAt), s.closedAt ? fmtDT(s.closedAt) : '-', Number(s.modalAwal) || 0, Number(s.masukTunai) || 0, Number(s.keluarTunai) || 0, Number(s.seharusnya) || 0, Number(s.fisik) || 0, Number(s.selisih) || 0, Number(s.setor) || 0, KAS_ST[s.status]?.label || s.status, [s.catatanTutup, s.catatanSelisih, s.catatanVerif].filter(Boolean).join(' · ')]),
    totals: ['TOTAL', '', '', '', '', 'SUM', 'SUM', '', '', 'SUM', 'SUM', '', ''] }];
  download(`Kas-Harian-${from}_${to}.xlsx`, await buildXlsx(sheets));
}

async function verifyKas(s) {
  modal({
    title: 'Verifikasi Kas — ' + fmtDate(kasDay(s)), submit: 'Verifikasi',
    body: `<div class="kas-res ${!s.selisih ? 'ok' : s.selisih > 0 ? 'lebih' : 'kurang'}"><span>Selisih</span><strong>${rp(s.selisih)}</strong></div>
      ${s.catatanSelisih ? `<p class="appr-why">“${esc(s.catatanSelisih)}”</p>` : ''}`
      + fieldsHTML([
        { name: 'setorDiterima', label: 'Setoran yang Anda terima (Rp)', type: 'number', step: 500, required: true, full: true },
        { name: 'catatanVerif', label: 'Catatan Management', full: true },
      ], { setorDiterima: s.setor }),
    onSubmit: async (d) => {
      await db.update('cashSessions', s.id, { status: 'diverifikasi', setorDiterima: d.setorDiterima, catatanVerif: d.catatanVerif, verifiedAt: nowISO(), verifiedBy: S.staff?.nama || '' });
      audit('Verifikasi kas', fmtDate(kasDay(s)), `Setoran diterima ${rp(d.setorDiterima)} (dilaporkan ${rp(s.setor)}) · selisih kas ${rp(s.selisih)}${d.catatanVerif ? ' · ' + d.catatanVerif : ''}`);
      toast('Kas terverifikasi'); router();
    },
  });
}

async function reopenKas(s) {
  if (S.kas) { toast('Masih ada kas lain yang terbuka. Tutup dulu.', 'err'); return false; }
  await db.update('cashSessions', s.id, { status: 'buka' });
  await db.unset('cashSessions', s.id, ['closedAt', 'closedUid', 'closedNama', 'fisik', 'pecahan', 'setor', 'sisaLaci', 'seharusnya', 'selisih', 'masukTunai', 'keluarTunai', 'nonTunai', 'nTrx', 'catatanSelisih', 'verifiedAt', 'verifiedBy', 'setorDiterima', 'catatanVerif']);
  return true;
}

async function pageKas() {
  setTitle('Kas Harian', isAdmin() ? '<span class="live"><i></i>Live</span>' : '');
  const s = S.kas;
  const sm = s ? await kasSummary(s) : null;
  const top = s ? `
    <section class="card kas-now open">
      <div class="kas-head"><span class="kas-dot"></span><div><b>KAS BUKA${kasStale(s) ? ' — BELUM DITUTUP SEJAK ' + fmtDate(kasDay(s)).toUpperCase() : ''}</b>
        <small>Sejak ${fmtDT(s.openedAt)} · ${esc(showName(s.kasirNama || s.openedNama))} · modal awal ${rp(s.modalAwal)}</small></div></div>
      <div class="kpis">
        ${kpi('Transaksi lunas', num(sm.nTrx), 'cash', `${sm.nTunai} tunai`)}
        ${isAdmin() ? kpi('Tunai masuk', rp(sm.masukTunai), 'check') : ''}
        ${kpi('Non-tunai', rp(sum(Object.values(sm.nonTunai), (v) => v)), 'receipt', Object.keys(sm.nonTunai).join(', ') || '-')}
        ${kpi('Keluar dari laci', rp(sm.keluarTunai), 'wallet', `${sm.nKeluar} pengeluaran`)}
        ${isAdmin() ? kpi('Seharusnya di laci', rp(sm.seharusnya), 'shield', 'modal + tunai masuk − keluar', true) : ''}
      </div>
      <div class="btn-row wrap"><button class="btn primary" id="kClose">${icon('shield')}Tutup Kas</button></div>
    </section>` : `
    <section class="card kas-now">
      <div class="kas-head"><span class="kas-dot off"></span><div><b>KAS TUTUP</b><small>Buka kas untuk mulai menerima pembayaran${isKasir() ? '' : ' (wajib untuk kasir)'}.</small></div></div>
      <div class="btn-row"><button class="btn primary" id="kOpen">${icon('cash')}Buka Kas</button></div>
    </section>`;
  view.innerHTML = top + (isAdmin() ? periodPicker('7') : '') + '<div id="kHist"></div>' + (isAdmin() ? '' : '<div id="kCor"></div>');
  $('#kOpen') && ($('#kOpen').onclick = () => openOpenKas());
  $('#kClose') && ($('#kClose').onclick = () => openCloseKas(S.kas));

  let rows = [];
  const draw = async () => {
    const from = isAdmin() ? $('#dFrom').value : addDays(today(), -13), to = isAdmin() ? $('#dTo').value : today();
    try { rows = await db.find('cashSessions', [['tanggal', '>=', from], ['tanggal', '<=', to]]); }
    catch (e) { $('#kHist').innerHTML = errHTML(e); return; }
    rows = rows.filter((r) => r.status !== 'buka').sort((a, b) => (b.openedAt || '').localeCompare(a.openedAt || ''));
    if (!isAdmin()) rows = rows.filter((r) => r.kasirUid === S.user.uid || r.openedUid === S.user.uid || r.closedUid === S.user.uid);
    const pend = isAdmin() ? [] : await db.find('corrections', [['byUid', '==', S.user.uid], ['target', '==', 'kas'], ['status', '==', 'menunggu']]).catch(() => []);
    const selTag = (v) => `<b class="${!v ? '' : v > 0 ? 'pos' : 'neg'}">${v > 0 ? '+' : ''}${rp(v)}</b>`;
    $('#kHist').innerHTML = `${isAdmin() ? `<div class="kpis">
        ${kpi('Total disetor', rp(sum(rows, (r) => r.setor)), 'cash', `${rows.length} penutupan`, true)}
        ${kpi('Total selisih', rp(sum(rows, (r) => r.selisih)), 'alert', `${rows.filter((r) => r.selisih).length} hari tidak cocok`)}
        ${kpi('Menunggu verifikasi', num(rows.filter((r) => r.status === 'tutup').length), 'clock')}
        ${kpi('Tunai masuk', rp(sum(rows, (r) => r.masukTunai)), 'check')}
      </div>` : ''}
      <section class="card flush"><div class="card-head pad"><h2>${isAdmin() ? 'Riwayat Kas' : 'Riwayat Kas Saya (14 hari)'}</h2>
        ${isAdmin() && rows.length ? `<button class="btn sm" id="kXls">${icon('download')}Excel</button>` : ''}</div>
      ${rows.length ? table([
        { label: 'Tanggal', render: (r) => `<b>${fmtDate(kasDay(r))}</b><div class="muted small">${esc(showName(r.kasirNama || r.openedNama))}</div>` },
        { label: 'Buka–Tutup', render: (r) => `<span class="small">${fmtDT(r.openedAt).split(' ').pop()} – ${r.closedAt ? fmtDT(r.closedAt).split(' ').pop() : '-'}</span>` },
        ...(isAdmin() ? [{ label: 'Seharusnya', cls: 'r', render: (r) => rp(r.seharusnya) }] : []),
        { label: 'Fisik', cls: 'r', render: (r) => rp(r.fisik) },
        { label: 'Selisih', cls: 'r', render: (r) => selTag(r.selisih) },
        { label: 'Setor', cls: 'r', render: (r) => rp(r.setor) + (r.setorDiterima !== undefined && r.setorDiterima !== r.setor ? `<div class="muted small">diterima ${rp(r.setorDiterima)}</div>` : '') },
        { label: 'Status', render: (r) => chip(r.status, KAS_ST) },
        { label: '', cls: 'r nowrap', render: (r) => isAdmin()
          ? `${r.status === 'tutup' ? `<button class="btn sm ok" data-kv="${r.id}">${icon('check')}Verifikasi</button>` : ''}<button class="icon-btn" data-kd="${r.id}" title="Rincian">${icon('receipt')}</button><button class="icon-btn" data-ke="${r.id}" title="Ubah">${icon('edit')}</button><button class="icon-btn" data-kr="${r.id}" title="Buka ulang">${icon('undo')}</button><button class="icon-btn" data-kx="${r.id}" title="Hapus">${icon('trash')}</button>`
          : r.status === 'tutup' ? (pend.some((p) => p.targetId === r.id) ? '<span class="chip s-antri">Koreksi menunggu</span>' : `<button class="btn sm" data-kk="${r.id}">${icon('edit')}Ajukan koreksi</button>`) : '' },
      ], rows) : empty('Belum ada riwayat kas.')}</section>`;
    $('#kXls') && ($('#kXls').onclick = () => kasExcel(rows, from, to));
  };
  $('#kHist').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const id = b.dataset.kv || b.dataset.kd || b.dataset.ke || b.dataset.kr || b.dataset.kx || b.dataset.kk;
    const r = rows.find((x) => x.id === id); if (!r) return;
    if (b.dataset.kv) verifyKas(r);
    if (b.dataset.kd) {
      const d = await kasSummary(r);
      modal({ title: 'Rincian Kas — ' + fmtDate(kasDay(r)), hideSubmit: true, wide: true,
        body: `<div class="pl"><div class="pl-row"><span>Modal awal</span><span>${rp(r.modalAwal)}</span></div>
          <div class="pl-row"><span>+ Tunai masuk (${d.nTunai})</span><span>${rp(d.masukTunai)}</span></div>
          <div class="pl-row minus"><span>− Keluar dari laci (${d.nKeluar})</span><span>${rp(d.keluarTunai)}</span></div>
          <div class="pl-row sub"><span>Seharusnya (hitung ulang sekarang)</span><span>${rp(d.seharusnya)}</span></div>
          <div class="pl-row"><span>Fisik dilaporkan</span><span>${rp(r.fisik)}</span></div>
          ${Object.entries(d.nonTunai).map(([k, v]) => `<div class="pl-row"><span>${esc(k)} (tidak masuk laci)</span><span>${rp(v)}</span></div>`).join('')}</div>
          ${d.seharusnya !== r.seharusnya ? `<div class="hint">${icon('alert')}<div>Angka berubah sejak kas ditutup (ada transaksi yang dikoreksi). Tekan <i>Ubah</i> → simpan untuk memperbarui.</div></div>` : ''}
          ${r.pecahan && Object.keys(r.pecahan).length ? `<h4 class="sub-h">Pecahan</h4><p class="small">${Object.entries(r.pecahan).sort((a, b) => b[0] - a[0]).map(([p, n]) => `${rp(+p)} × ${n}`).join(' · ')}</p>` : ''}
          <h4 class="sub-h">Penerimaan tunai</h4>${d.ords.filter((o) => o.metodeBayar === 'Tunai').map((o) => `<div class="pl-row"><span>${fmtDT(o.paidAt).split(' ').pop()} · ${esc(orderLabel(o))}</span><span>${rp(o.total)}</span></div>`).join('') || '<p class="muted small">-</p>'}
          <h4 class="sub-h">Pengeluaran dari laci</h4>${d.exps.map((x) => `<div class="pl-row"><span>${esc(x.kategori)} · ${esc(x.keterangan || '')}</span><span>${rp(x.jumlah)}</span></div>`).join('') || '<p class="muted small">-</p>'}
          ${[r.catatanBuka && 'Buka: ' + r.catatanBuka, r.catatanTutup && 'Tutup: ' + r.catatanTutup, r.catatanSelisih && 'Selisih: ' + r.catatanSelisih, r.catatanVerif && 'Management: ' + r.catatanVerif].filter(Boolean).map((t) => `<p class="appr-why">${esc(t)}</p>`).join('')}` });
    }
    if (b.dataset.ke) modal({
      title: 'Ubah Data Kas — ' + fmtDate(kasDay(r)), submit: 'Simpan',
      body: fieldsHTML([
        { name: 'modalAwal', label: 'Modal awal', type: 'number', step: 500 },
        { name: 'fisik', label: 'Uang fisik', type: 'number', step: 100 },
        { name: 'setor', label: 'Disetor', type: 'number', step: 500 },
        { name: 'catatanVerif', label: 'Catatan Management', full: true },
      ], r) + '<p class="muted small">Angka "seharusnya" & selisih dihitung ulang otomatis dari transaksi.</p>',
      onSubmit: async (d) => {
        const sm2 = await kasSummary({ ...r, modalAwal: d.modalAwal });
        const patch = { ...d, sisaLaci: d.fisik - d.setor, masukTunai: sm2.masukTunai, keluarTunai: sm2.keluarTunai, nonTunai: sm2.nonTunai, nTrx: sm2.nTrx, seharusnya: sm2.seharusnya, selisih: d.fisik - sm2.seharusnya };
        await db.update('cashSessions', r.id, patch);
        audit('Ubah data kas', fmtDate(kasDay(r)), diffText(r, patch, ['modalAwal', 'fisik', 'setor', 'selisih']));
        toast('Data kas diperbarui'); draw();
      },
    });
    if (b.dataset.kr && (await confirmBox(`Buka ulang kas ${fmtDate(kasDay(r))}? Kasir bisa menghitung & menutup ulang.`, 'Buka ulang'))) {
      if (await reopenKas(r)) { audit('Buka ulang kas', fmtDate(kasDay(r))); toast('Kas dibuka ulang'); }
    }
    if (b.dataset.kx && (await confirmDelete(`Hapus catatan kas ${fmtDate(kasDay(r))}? Transaksi tidak ikut terhapus.`))) {
      await db.remove('cashSessions', r.id); audit('Hapus catatan kas', fmtDate(kasDay(r)), `Fisik ${rp(r.fisik)} · setor ${rp(r.setor)}`); toast('Dihapus'); draw();
    }
    if (b.dataset.kk) correctionModal({ target: 'kas', targetId: r.id, label: 'Kas ' + fmtDate(kasDay(r)), jenisOpts: [['bukaUlang', 'Salah hitung — buka ulang kas agar bisa dihitung & ditutup lagi']], before: { fisik: r.fisik, setor: r.setor }, done: draw });
  };
  if (isAdmin()) bindPeriod(draw);
  await draw();
  if (!isAdmin()) myCorrections($('#kCor'));
}

/* =========================================================
   KOREKSI SALAH INPUT (kasir ajukan → Management setujui → otomatis diterapkan)
   ========================================================= */
const COR_ST = { menunggu: { label: 'Menunggu', cls: 's-antri' }, disetujui: { label: 'Disetujui', cls: 's-selesai' }, ditolak: { label: 'Ditolak', cls: 's-batal' }, kedaluwarsa: { label: 'Kedaluwarsa', cls: 's-lunas' } };

function correctionModal({ target, targetId, label, jenisOpts, before = {}, fields = [], done }) {
  modal({
    title: 'Ajukan Koreksi', submit: 'Kirim ke Management',
    body: `<p><b>${esc(label)}</b></p>` + fieldsHTML([
      { name: 'jenis', label: 'Jenis koreksi', type: 'select', full: true, options: jenisOpts },
      ...fields,
      { name: 'alasan', label: 'Alasan / apa yang salah', type: 'textarea', rows: 2, full: true, required: true, placeholder: 'Jelaskan kesalahannya agar Management mudah memeriksa' },
    ], before) + '<p class="muted small">Data belum berubah sampai Management menyetujui. Anda akan mendapat notifikasi keputusan.</p>',
    onOpen(form) {
      const sync = () => $$('[data-only]', form).forEach((el) => (el.closest('.field').hidden = !el.dataset.only.split(',').includes(form.jenis.value)));
      fields.forEach((f) => f.only && form[f.name] && (form[f.name].dataset.only = f.only));
      form.jenis.onchange = sync; sync();
    },
    onSubmit: async (d) => {
      const dup = await db.find('corrections', [['byUid', '==', S.user.uid], ['targetId', '==', targetId], ['status', '==', 'menunggu']]).catch(() => []);
      if (dup.length) { toast('Masih ada koreksi yang menunggu untuk data ini', 'err'); return false; }
      const after = {};
      fields.forEach((f) => { if (!f.only || f.only.split(',').includes(d.jenis)) after[f.name] = d[f.name]; });
      const jl = jenisOpts.find((j) => j[0] === d.jenis)?.[1] || d.jenis;
      await db.add('corrections', { target, targetId, label, jenis: d.jenis, jenisLabel: jl, before, after, alasan: d.alasan, status: 'menunggu', byUid: S.user.uid, byNama: S.staff?.nama || '' });
      audit('Ajukan koreksi', label, `${jl} · ${d.alasan}`);
      toast('Koreksi dikirim ke Management'); done?.();
    },
  });
}

function orderCorrection(o, done) {
  correctionModal({
    target: 'order', targetId: o.id, label: `${orderLabel(o)} · ${rp(o.total)}`,
    jenisOpts: [['metode', 'Salah metode bayar (mis. tercatat Tunai padahal Transfer)'], ['unpay', 'Salah item / harga / jumlah — batalkan pembayaran agar bisa diperbaiki']],
    before: { metodeBayar: o.metodeBayar, total: o.total },
    fields: [{ name: 'metodeBayar', label: 'Metode yang benar', type: 'select', options: ['Tunai', 'Transfer', 'QRIS', 'Debit'], only: 'metode' }],
    done,
  });
}

function expenseCorrection(e, done) {
  correctionModal({
    target: 'expense', targetId: e.id, label: `${e.kategori} · ${rp(e.jumlah)} · ${fmtDate(e.tanggal)}`,
    jenisOpts: [['ubah', 'Ubah data (jumlah / tanggal / metode / keterangan salah)'], ['hapus', 'Hapus — tercatat dobel / tidak jadi']],
    before: { tanggal: e.tanggal, jumlah: e.jumlah, metode: e.metode, keterangan: e.keterangan },
    fields: [
      { name: 'tanggal', label: 'Tanggal', type: 'date', only: 'ubah' },
      { name: 'jumlah', label: 'Jumlah benar (Rp)', type: 'number', step: 500, only: 'ubah' },
      { name: 'metode', label: 'Dibayar dengan', type: 'select', options: ['Tunai', 'Transfer', 'QRIS', 'Debit'], only: 'ubah' },
      { name: 'keterangan', label: 'Keterangan', full: true, only: 'ubah' },
    ],
    done,
  });
}

const corDetail = (c) => {
  const L = { metodeBayar: 'Metode', total: 'Total', tanggal: 'Tanggal', jumlah: 'Jumlah', metode: 'Metode', keterangan: 'Keterangan', fisik: 'Fisik', setor: 'Setor' };
  const v = (k, x) => (['total', 'jumlah', 'fisik', 'setor'].includes(k) ? rp(x) : k === 'tanggal' ? fmtDate(x) : esc(x ?? '-'));
  return Object.keys(c.after || {}).filter((k) => String(c.after[k]) !== String(c.before?.[k])).map((k) => `${L[k] || k}: ${v(k, c.before?.[k])} → <b>${v(k, c.after[k])}</b>`).join('<br>');
};

async function applyCorrection(c, approve, note = '') {
  let status = approve ? 'disetujui' : 'ditolak', hasil = '';
  if (approve) {
    if (c.target === 'order') {
      const o = await db.get('orders', c.targetId);
      if (!o || o.status !== 'lunas') status = 'kedaluwarsa';
      else if (c.jenis === 'metode') {
        await db.update('orders', o.id, { metodeBayar: c.after.metodeBayar });
        o.metodeBayar = c.after.metodeBayar;
        if (o.receiptId) await ensureReceipt(o).catch(() => {});
        hasil = `Metode ${c.before.metodeBayar} → ${c.after.metodeBayar}`;
      } else if (c.jenis === 'unpay') {
        if (o.receiptId) await db.remove('receipts', o.receiptId).catch(() => {});
        const patch = { status: isJual(o) ? 'draft' : 'selesai', paidAt: '', dibayar: 0, kembali: 0, metodeBayar: '', kasir: '', receiptId: '' };
        if (isJual(o) && o.stokDipotong) {
          for (const it of (o.items || []).filter((i) => i.type === 'part' && i.refId)) await db.adjustStock(it.refId, it.qty);
          patch.stokDipotong = false;
        }
        const k = orderKeys({ ...o, ...patch }); patch.aktif = k.aktif; patch.bulanBayar = k.bulanBayar;
        await db.update('orders', o.id, patch);
        hasil = 'Pembayaran dibatalkan — transaksi bisa diperbaiki lalu dibayar ulang';
      }
    } else if (c.target === 'expense') {
      const e = await db.get('expenses', c.targetId);
      if (!e) status = 'kedaluwarsa';
      else if (c.jenis === 'hapus') { await db.remove('expenses', e.id); hasil = 'Pengeluaran dihapus'; }
      else { await db.update('expenses', e.id, c.after); hasil = 'Pengeluaran diperbarui'; }
    } else if (c.target === 'kas') {
      const s = await db.get('cashSessions', c.targetId);
      if (!s || s.status !== 'tutup') status = 'kedaluwarsa';
      else if (!(await reopenKas(s))) throw new Error('Masih ada kas lain yang terbuka. Tutup dulu, lalu setujui lagi.');
      else hasil = 'Kas dibuka ulang';
    }
  }
  await db.update('corrections', c.id, { status, keputusanOleh: S.staff?.nama || '', keputusanAt: nowISO(), catatanKeputusan: note, hasil });
  audit(status === 'disetujui' ? 'Setujui koreksi' : status === 'ditolak' ? 'Tolak koreksi' : 'Koreksi kedaluwarsa', c.label, `${c.jenisLabel} · diajukan ${showName(c.byNama)} · ${c.alasan}${note ? ' · ' + note : ''}`);
  return status;
}

async function myCorrections(box) {
  if (!box) return;
  const rows = (await db.find('corrections', [['byUid', '==', S.user.uid]]).catch(() => [])).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 20);
  box.innerHTML = `<section class="card flush"><div class="card-head pad"><h2>Pengajuan Koreksi Saya</h2></div>
    ${rows.length ? table([
      { label: 'Data', render: (c) => `<b>${esc(c.label)}</b><div class="muted small">${esc(c.jenisLabel)}</div>${corDetail(c) ? `<div class="small">${corDetail(c)}</div>` : ''}` },
      { label: 'Diajukan', render: (c) => `<span class="small">${fmtDT(c.createdAt)}</span>` },
      { label: 'Status', render: (c) => chip(c.status, COR_ST) + (c.catatanKeputusan ? `<div class="muted small">${esc(c.catatanKeputusan)}</div>` : '') },
    ], rows) : '<p class="muted small pad">Belum ada pengajuan. Salah input? Buka transaksi / pengeluaran / riwayat kas lalu tekan <b>Ajukan koreksi</b>.</p>'}</section>`;
}

/* =========================================================
   PERSETUJUAN (Management & Admin): diskon, koreksi, verifikasi kas
   ========================================================= */
function startApprovalWatch() {
  S.apprWatch?.();
  const st = { d: [], c: [], k: [] }, known = { d: null, c: null, k: null };
  const upd = () => setBadge('persetujuan', st.d.length + st.c.length + st.k.length);
  const fresh = (key, rows) => { const f = known[key] ? rows.filter((r) => !known[key].has(r.id)) : []; known[key] = new Set(rows.map((r) => r.id)); return f; };
  const ring = (title, body, tag) => { beep(); toast('🔔 ' + title); showSysNotif(title, body, tag, './index.html#persetujuan'); };
  const u1 = db.watchQ('discountRequests', [['status', '==', 'menunggu']], (rows) => {
    st.d = rows; upd();
    const f = fresh('d', rows);
    if (f.length) ring(f.length > 1 ? `${f.length} permintaan diskon` : `Permintaan diskon dari ${showName(f[0].requestedNama)}`, `${f[0].itemNama}: − ${rp(f[0].nilai)} · ${f[0].label || f[0].orderNo} — "${f[0].alasan || ''}"`, 'diskon-' + f[0].id);
  }, () => {});
  const u2 = db.watchQ('corrections', [['status', '==', 'menunggu']], (rows) => {
    st.c = rows; upd();
    const f = fresh('c', rows);
    if (f.length) ring(f.length > 1 ? `${f.length} permintaan koreksi` : `Koreksi dari ${showName(f[0].byNama)}`, `${f[0].label} — ${f[0].jenisLabel}`, 'koreksi-' + f[0].id);
  }, () => {});
  const u3 = db.watchQ('cashSessions', [['status', '==', 'tutup']], (rows) => {
    st.k = rows; upd();
    const f = fresh('k', rows);
    if (f.length) ring(`Kas ditutup oleh ${showName(f[0].closedNama)}`, `Fisik ${rp(f[0].fisik)} · selisih ${rp(f[0].selisih)} · setor ${rp(f[0].setor)}`, 'kas-' + f[0].id);
  }, () => {});
  S.apprWatch = () => { u1?.(); u2?.(); u3?.(); };
}

async function pageApprovals() {
  if (!isAdmin()) { setTitle('Persetujuan'); view.innerHTML = empty('Halaman ini khusus Management.'); return; }
  setTitle('Persetujuan', '<span class="live"><i></i>Live</span>');
  let tab = 'menunggu', hist = [], histKey = '';
  const W = { d: [], c: [], k: [] };
  view.innerHTML = `<div class="tabs" id="tabs"></div><div id="per" hidden>${periodPicker('today')}</div><div id="list" class="appr-list"></div>`;
  const dCard = (r) => `<article class="card appr ${r.status}">
      <div class="appr-top"><div><span class="tag">Diskon</span> <b>${esc(r.itemNama)}</b><small>${esc(r.label || r.orderNo)} · ${r.jenisTransaksi === 'jual' ? 'Penjualan langsung' : 'Servis'}</small></div>
        <div class="appr-amt"><b>− ${rp(r.nilai)}</b><small>${num(r.persen)}% dari ${rp(r.dasar)}</small></div></div>
      <p class="appr-why">“${esc(r.alasan || '-')}”</p>
      <div class="muted small">Diajukan ${esc(showName(r.requestedNama))} · ${fmtDT(r.createdAt)} (${timeAgo(r.createdAt)})${r.keputusanAt ? ` · ${r.status} oleh ${esc(showName(r.keputusanOleh))} ${fmtDT(r.keputusanAt)}` : ''}</div>
      <div class="btn-row wrap">
        ${r.status === 'menunggu' ? `<button class="btn sm ok" data-ap="d:${r.id}">${icon('check')}Setujui</button><button class="btn sm ghost danger" data-rj="d:${r.id}">${icon('x')}Tolak</button>` : chip(r.status, COR_ST)}
        <a class="btn sm ghost" href="#order/${r.orderId}">Lihat transaksi</a></div></article>`;
  const cCard = (c) => `<article class="card appr ${c.status}">
      <div class="appr-top"><div><span class="tag part">Koreksi</span> <b>${esc(c.label)}</b><small>${esc(c.jenisLabel)}</small></div></div>
      ${corDetail(c) ? `<div class="small cor-diff">${corDetail(c)}</div>` : ''}
      <p class="appr-why">“${esc(c.alasan || '-')}”</p>
      <div class="muted small">Diajukan ${esc(showName(c.byNama))} · ${fmtDT(c.createdAt)} (${timeAgo(c.createdAt)})${c.keputusanAt ? ` · ${c.status} oleh ${esc(showName(c.keputusanOleh))}${c.hasil ? ' — ' + esc(c.hasil) : ''}` : ''}</div>
      <div class="btn-row wrap">
        ${c.status === 'menunggu' ? `<button class="btn sm ok" data-ap="c:${c.id}">${icon('check')}Setujui & terapkan</button><button class="btn sm ghost danger" data-rj="c:${c.id}">${icon('x')}Tolak</button>` : chip(c.status, COR_ST)}
        ${c.target === 'order' ? `<a class="btn sm ghost" href="#order/${c.targetId}">Lihat transaksi</a>` : c.target === 'kas' ? '<a class="btn sm ghost" href="#kas">Kas Harian</a>' : '<a class="btn sm ghost" href="#pengeluaran">Pengeluaran</a>'}</div></article>`;
  const kCard = (s) => `<article class="card appr menunggu">
      <div class="appr-top"><div><span class="tag">Tutup kas</span> <b>${fmtDate(kasDay(s))} · ${esc(showName(s.closedNama))}</b><small>Fisik ${rp(s.fisik)} · seharusnya ${rp(s.seharusnya)}</small></div>
        <div class="appr-amt"><b class="${!s.selisih ? '' : s.selisih > 0 ? 'pos' : 'neg'}">${s.selisih > 0 ? '+' : ''}${rp(s.selisih)}</b><small>setor ${rp(s.setor)}</small></div></div>
      ${s.catatanSelisih ? `<p class="appr-why">“${esc(s.catatanSelisih)}”</p>` : ''}
      <div class="muted small">Ditutup ${fmtDT(s.closedAt)} (${timeAgo(s.closedAt)})</div>
      <div class="btn-row wrap"><button class="btn sm ok" data-ap="k:${s.id}">${icon('check')}Verifikasi setoran</button><a class="btn sm ghost" href="#kas">Kas Harian</a></div></article>`;
  const draw = async () => {
    const n = W.d.length + W.c.length + W.k.length;
    $('#tabs').innerHTML = `<button data-tab="menunggu" class="${tab === 'menunggu' ? 'on' : ''}">Menunggu<span>${n}</span></button><button data-tab="riwayat" class="${tab === 'riwayat' ? 'on' : ''}">Riwayat</button>`;
    $('#per').hidden = tab !== 'riwayat';
    let html = '';
    if (tab === 'menunggu') {
      const all = [...W.k.map((x) => ['k', x, x.closedAt]), ...W.c.map((x) => ['c', x, x.createdAt]), ...W.d.map((x) => ['d', x, x.createdAt])].sort((a, b) => (b[2] || '').localeCompare(a[2] || ''));
      html = all.map(([t, x]) => (t === 'k' ? kCard(x) : t === 'c' ? cCard(x) : dCard(x))).join('') || empty('Tidak ada yang menunggu persetujuan.');
    } else {
      const from = $('#dFrom').value, to = $('#dTo').value;
      if (histKey !== from + to) {
        try {
          const [a0, a1] = rangeISO(from, to);
          const [d, c] = await Promise.all([db.find('discountRequests', [['createdAt', '>=', a0], ['createdAt', '<=', a1]]), db.find('corrections', [['createdAt', '>=', a0], ['createdAt', '<=', a1]])]);
          hist = [...d.map((x) => ['d', x]), ...c.map((x) => ['c', x])].filter(([, x]) => x.status !== 'menunggu').sort((a, b) => (b[1].createdAt || '').localeCompare(a[1].createdAt || ''));
          histKey = from + to;
        } catch (e) { $('#list').innerHTML = errHTML(e); return; }
      }
      html = hist.map(([t, x]) => (t === 'c' ? cCard(x) : dCard(x))).join('') || empty('Tidak ada riwayat pada periode ini.');
    }
    $('#list').innerHTML = html;
  };
  $('#tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; draw(); } };
  $('#list').onclick = async (e) => {
    const b = e.target.closest('[data-ap],[data-rj]'); if (!b) return;
    const [t, id] = (b.dataset.ap || b.dataset.rj).split(':');
    const r = W[t].find((x) => x.id === id); if (!r) return;
    if (t === 'k') return verifyKas(r);
    if (b.dataset.ap) {
      if (t === 'c' && !(await (r.jenis === 'hapus' ? confirmDelete(`Setujui penghapusan ${r.label}? Data langsung dihapus.`, 'Setujui & hapus') : confirmBox(`Setujui koreksi "${r.jenisLabel}" untuk ${r.label}? Perubahan langsung diterapkan.`, 'Setujui & terapkan')))) return;
      b.disabled = true;
      try {
        const stt = t === 'd' ? await decideDiscount(r, true) : await applyCorrection(r, true);
        toast(stt === 'disetujui' ? (t === 'd' ? 'Diskon disetujui' : 'Koreksi diterapkan') : 'Data sudah berubah — permintaan kedaluwarsa', stt === 'disetujui' ? 'ok' : 'err');
      } catch (err) { toast(err.message, 'err'); b.disabled = false; }
    } else {
      modal({
        title: t === 'd' ? 'Tolak Diskon' : 'Tolak Koreksi', submit: 'Tolak', danger: true,
        body: `<p>${esc(t === 'd' ? r.itemNama + ' · ' + rp(r.nilai) : r.label)}</p>${fieldsHTML([{ name: 'note', label: 'Alasan penolakan (dikirim ke kasir)', full: true }])}`,
        onSubmit: async (d) => { t === 'd' ? await decideDiscount(r, false, d.note) : await applyCorrection(r, false, d.note); toast('Ditolak'); },
      });
    }
  };
  bindPeriod(() => { histKey = ''; draw(); });
  const u1 = db.watchQ('discountRequests', [['status', '==', 'menunggu']], (rows) => { W.d = rows; draw(); }, (e) => { $('#list').innerHTML = errHTML(e); });
  const u2 = db.watchQ('corrections', [['status', '==', 'menunggu']], (rows) => { W.c = rows; draw(); }, () => {});
  const u3 = db.watchQ('cashSessions', [['status', '==', 'tutup']], (rows) => { W.k = rows; draw(); }, () => {});
  S.unsub = () => { u1?.(); u2?.(); u3?.(); };
}

/* =========================================================
   PENJUALAN LANGSUNG (sparepart tanpa servis)
   ========================================================= */
async function pageSaleNew() {
  setTitle('Jual Sparepart', `<a class="btn ghost" href="#servis">${icon('back')}<span>Kembali</span></a>`);
  view.innerHTML = `<form class="card form-page" id="fSale" novalidate>
      <h2>Penjualan Langsung</h2>
      <p class="muted small">Untuk pembeli sparepart tanpa servis. Data pembeli boleh dikosongkan; isi No. WhatsApp bila ingin mengirim kuitansi.</p>
      <div class="grid-form">
        <label class="field"><span>Nama pembeli</span><input name="nama" placeholder="Pembeli Umum"></label>
        <label class="field"><span>No. WhatsApp</span><input name="hp" type="tel" placeholder="08xxxxxxxxxx"></label>
      </div>
      <div class="form-actions"><a class="btn ghost" href="#servis">Batal</a><button class="btn primary" type="submit">${icon('cart')}Mulai transaksi</button></div>
    </form>`;
  $('#fSale').onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    try {
      const d = formData(e.target);
      const o = {
        unit: 'bengkel', jenis: 'jual', no: genNo('PJ'), status: 'draft', customerId: '', customerNama: d.nama || 'Pembeli Umum', hp: d.hp || '',
        vehicleId: '', nopol: '', kendaraan: '', items: [], diskon: 0, total: 0, stokDipotong: false, mechanicId: '', mechanicNama: '',
        dibuatOleh: S.staff?.nama || S.user.email, ...orderKeys({ status: 'draft', createdAt: nowISO() }),
      };
      const id = await db.add('orders', o);
      audit('Buat penjualan langsung', `${o.no}`, o.customerNama);
      location.hash = '#order/' + id;
    } catch (err) { toast(err.message, 'err'); btn.disabled = false; }
  };
}

/* =========================================================
   KASIR TERPADU — satu pembayaran untuk Doorsmeer, Bengkel & Coffee Shop
   Setiap unit tetap punya transaksinya sendiri (antrean, stok, komisi, laporan);
   kasir cukup memilih beberapa tagihan lalu membayar sekaligus. Tagihan yang dibayar
   bersama dicatat di koleksi "bills" dan mendapat SATU kuitansi gabungan.
   ========================================================= */
// Tagihan siap dibayar: cuci/servis sudah selesai, pesanan kopi terbuka, penjualan sparepart (draft)
function canPayO(o) {
  if (!(o.items || []).length) return false;
  if (o.status === 'selesai') return true;
  if (unitOf(o) === 'kopi') return ['antri', 'dikerjakan'].includes(o.status);
  return isJual(o) && o.status === 'draft';
}
const groupKey = (o) => (o.customerId ? 'c:' + o.customerId : normHp(o.hp).length >= 9 ? 'h:' + normHp(o.hp) : o.nopolKey ? 'v:' + o.nopolKey : 'o:' + o.id);
const orderDesc = (o) => {
  const u = unitOf(o);
  if (u === 'cuci') return `${o.nopol} · ${(o.items || []).map((i) => i.nama).join(', ')}`;
  if (u === 'kopi') return `${o.meja ? 'Meja ' + o.meja + ' · ' : ''}${(o.items || []).map((i) => `${i.nama} ×${i.qty}`).join(', ')}`;
  if (isJual(o)) return `Jual part · ${(o.items || []).map((i) => i.nama).join(', ')}`;
  return `${o.nopol} · ${o.kendaraan || ''} · ${(o.items || []).filter((i) => i.type === 'jasa').map((i) => i.nama).join(', ') || o.keluhan || ''}`;
};
const UNIT_ORDER = { cuci: 0, bengkel: 1, kopi: 2 };

async function payOrders(list, { after } = {}) {
  if (!kasReady()) return false;
  list = list.filter(Boolean);
  if (!list.length) { toast('Pilih tagihan yang akan dibayar', 'err'); return false; }
  const bad = list.find((o) => !canPayO(o));
  if (bad) { toast(`${bad.no}: ${(bad.items || []).length ? 'belum selesai dikerjakan' : 'belum ada item'} — belum bisa dibayar`, 'err'); return false; }
  list.sort((a, b) => UNIT_ORDER[unitOf(a)] - UNIT_ORDER[unitOf(b)] || (a.createdAt || '').localeCompare(b.createdAt || ''));
  // Permintaan diskon yang belum diputuskan
  let pend = 0;
  try { for (const o of list) pend += (await db.find('discountRequests', [['orderId', '==', o.id]])).filter((r) => r.status === 'menunggu').length; } catch {}
  if (pend && !(await confirmBox(`Masih ada ${pend} permintaan diskon yang belum diputuskan Management. Lanjut bayar tanpa diskon tersebut?`, 'Lanjut bayar'))) return false;
  // Stok penjualan sparepart langsung (dipotong saat bayar)
  if (list.some((o) => isJual(o) && !o.stokDipotong)) {
    const pm = Object.fromEntries((await db.list('parts')).map((x) => [x.id, x]));
    const kurang = list.filter((o) => isJual(o) && !o.stokDipotong).flatMap((o) => o.items).filter((i) => i.type === 'part' && pm[i.refId] && (Number(pm[i.refId].stok) || 0) < i.qty);
    if (kurang.length && !(await confirmBox(`Stok tidak mencukupi untuk: ${kurang.map((i) => i.nama).join(', ')}. Stok akan menjadi minus. Lanjutkan?`))) return false;
  }
  const total = sum(list, (o) => calcTotal(o));
  const multi = list.length > 1;
  const up = (n, st) => Math.ceil(n / st) * st;
  const quick = [...new Set([total, up(total, 10000), up(total, 50000), up(total, 100000)])].filter((v) => v > 0);
  const perUnit = UNIT_KEYS.map((u) => [u, list.filter((o) => unitOf(o) === u)]).filter(([, xs]) => xs.length);
  const firstHp = list.find((o) => o.hp)?.hp || '';
  // Pelanggan terdaftar → bisa tukar/dapat poin & bayar tempo (piutang)
  const custId = list.find((o) => o.customerId)?.customerId || '';
  const cust = custId ? await db.get('customers', custId).catch(() => null) : null;
  const saldoPoin = cust && progOn() ? Math.max(0, Number(cust.poin) || 0) : 0;
  const maxPoin = Math.min(saldoPoin, Math.floor(total / nilaiPoin()));
  const firstName = list.find((o) => o.customerId)?.customerNama || list.find((o) => o.customerNama && !/^(tamu|pelanggan|pembeli umum)$/i.test(o.customerNama))?.customerNama || list[0].customerNama || 'Pelanggan';
  return new Promise((resolve) => {
    let paid = false;
    modal({
      title: multi ? `Bayar ${list.length} Tagihan Sekaligus` : 'Terima Pembayaran', submit: 'Simpan — Lunas', wide: multi,
      body: `<div class="pay-total"><span>Total tagihan${multi ? ` · ${list.length} transaksi` : ''}</span><strong>${rp(total)}</strong></div>
        ${potTotal({ potonganKartu: sum(list, (o) => o.potonganKartu) }) ? `<div class="hint ok">${icon('drop')} Termasuk potongan kartu cuci gratis ${rp(sum(list, (o) => o.potonganKartu))}</div>` : ''}
        ${multi || unitOf(list[0]) !== 'bengkel' ? `<div class="pay-lines">${perUnit.map(([u, xs]) => `<div class="pl-unit"><div class="pl-row sub">${unitBadge(u)}<span>${rp(sum(xs, (o) => calcTotal(o)))}</span></div>
          ${xs.map((o) => `<div class="pl-row"><span>${esc(o.no)} · ${esc(orderDesc(o)).slice(0, 90)}</span><span>${rp(calcTotal(o))}</span></div>`).join('')}</div>`).join('')}</div>` : ''}
        <div class="grid-form">
          ${field({ name: 'metodeBayar', label: 'Metode pembayaran', type: 'select', options: ['Tunai', 'Transfer', 'QRIS', 'Debit', ...(cust ? [['Tempo', 'Tempo / bayar belakangan (piutang)']] : [])] })}
          ${field({ name: 'dibayar', label: 'Jumlah dibayar (Rp)', type: 'number', step: 500, required: true }, total)}
          ${maxPoin > 0 ? field({ name: 'poinPakai', label: `Tukar poin (saldo ${num(saldoPoin)} poin · 1 poin = ${rp(nilaiPoin())})`, type: 'number', min: 0, attrs: `max="${maxPoin}"`, help: `Maksimal ${num(maxPoin)} poin = potongan ${rp(maxPoin * nilaiPoin())}` }, 0) : ''}
          ${multi ? field({ name: 'nama', label: 'Atas nama (kuitansi)' }, firstName) + field({ name: 'hp', label: 'No. WhatsApp (kirim kuitansi)', type: 'tel' }, firstHp) : ''}
        </div>
        <div class="quick-cash">${quick.map((v) => `<button type="button" class="btn sm" data-cash="${v}">${rp(v)}</button>`).join('')}</div>
        ${cust && progOn() ? `<p class="muted small">${icon('tag')} ${esc(cust.nama)} akan mendapat <b id="poinDapat">${num(poinDari(total))}</b> poin dari transaksi ini.</p>` : ''}
        <div class="pay-change"><span id="kbLbl">Kembalian</span> <strong id="kembali">Rp 0</strong></div>`,
      onOpen(form) {
        const net = () => total - Math.min(maxPoin, Math.max(0, Number(form.poinPakai?.value) || 0)) * nilaiPoin();
        const upd = () => {
          const n = net(), tempo = form.metodeBayar.value === 'Tempo', bayar = Number(form.dibayar.value) || 0;
          $('.pay-total strong', form).textContent = rp(n);
          $('#kbLbl', form).textContent = tempo ? 'Sisa piutang (tempo)' : 'Kembalian';
          $('#kembali', form).textContent = rp(tempo ? Math.max(0, n - bayar) : Math.max(0, bayar - n));
          $('#poinDapat', form) && ($('#poinDapat', form).textContent = num(poinDari(n)));
        };
        form.poinPakai && (form.poinPakai.oninput = () => { if (form.metodeBayar.value !== 'Tunai' && form.metodeBayar.value !== 'Tempo') form.dibayar.value = net(); upd(); });
        form.dibayar.oninput = upd;
        $$('[data-cash]', form).forEach((b) => (b.onclick = () => { form.dibayar.value = b.dataset.cash; upd(); }));
        form.metodeBayar.onchange = () => { const m = form.metodeBayar.value; if (m === 'Tempo') form.dibayar.value = 0; else if (m !== 'Tunai') form.dibayar.value = net(); upd(); };
        upd();
      },
      onSubmit: async (d) => {
        const pakai = Math.min(maxPoin, Math.max(0, Math.floor(Number(d.poinPakai) || 0)));
        const potPoin = pakai * nilaiPoin(), net = total - potPoin, tempo = d.metodeBayar === 'Tempo';
        if (!tempo && d.dibayar < net) { toast('Jumlah dibayar kurang dari total tagihan', 'err'); return false; }
        if (tempo && d.dibayar > net) { toast('Uang muka melebihi total tagihan', 'err'); return false; }
        // Potongan poin dibagi ke tagihan berurutan; uang muka tempo juga dialokasikan berurutan
        let sisaPot = potPoin, sisaDp = tempo ? d.dibayar : 0;
        for (const o of list) { const cut = Math.min(sisaPot, calcTotal(o)); if (cut) { o.potonganPoin = (Number(o.potonganPoin) || 0) + cut; sisaPot -= cut; } }
        const dapat = cust ? poinDari(net) : 0;
        const mm = Object.fromEntries((await db.list('mechanics')).map((m) => [m.id, m]));
        const paidAt = nowISO(), kasir = S.staff?.nama || S.user.email;
        const billId = multi ? genToken(18) : '', billNo = multi ? genNo('TRX') : '';
        let cats = null;
        for (const o of list) {
          if (!o.stokDipotong) for (const it of o.items.filter((i) => i.type === 'part' && i.refId)) await db.adjustStock(it.refId, -it.qty);
          const t = calcTotal(o);
          const dp = tempo ? Math.min(sisaDp, t) : 0; sisaDp -= dp;
          const patch = { status: 'lunas', total: t, komisi: komisiSnapshot(o, mm[o.mechanicId]), metodeBayar: d.metodeBayar,
            dibayar: tempo ? dp : multi ? t : d.dibayar, kembali: tempo || multi ? 0 : d.dibayar - t,
            paidAt, kasir, stokDipotong: true, potonganPoin: Number(o.potonganPoin) || 0, ...(multi ? { billId, billNo } : {}),
            ...(tempo ? { piutangSisa: t - dp, piutangAwal: t - dp } : {}),
            ...(o === list[0] && cust ? { poinPakai: pakai, poinDapat: dapat, poinSaldo: saldoPoin - pakai + dapat, poinCustomerId: cust.id } : {}) };
          const bahan = await deductBahan(o);
          if (bahan.length) patch.bahanDipotong = bahan;
          const k = orderKeys({ ...o, ...patch }); patch.aktif = k.aktif; patch.bulanBayar = k.bulanBayar; if (!o.bulanMasuk) patch.bulanMasuk = k.bulanMasuk;
          await db.update('orders', o.id, patch);
          Object.assign(o, patch);
          syncTrack(o);
          if (unitOf(o) === 'bengkel' && !isJual(o) && o.vehicleId) db.update('vehicles', o.vehicleId, vehServisPatch(o)).catch(() => {});
          if (unitOf(o) !== 'kopi' && !isJual(o) && o.vehicleId) { cats ||= await partCats(); db.update('vehicles', o.vehicleId, vehVisitPatch(o, cats)).catch(() => {}); }
        }
        if (multi) {
          await db.set('bills', billId, { no: billNo, orderIds: list.map((o) => o.id), units: [...new Set(list.map(unitOf))], customerNama: d.nama || firstName, hp: d.hp || '',
            total: net, metodeBayar: d.metodeBayar, dibayar: d.dibayar, kembali: tempo ? 0 : d.dibayar - net, paidAt, kasir, kasirUid: S.user.uid,
            ...(tempo ? { piutangSisa: net - d.dibayar } : {}), ...(cust ? { poinPakai: pakai, poinDapat: dapat, poinSaldo: saldoPoin - pakai + dapat } : {}) });
        }
        if (cust && (pakai || dapat)) await db.adjust('customers', cust.id, 'poin', dapat - pakai).catch(() => {});
        if (tempo && d.dibayar > 0) await db.add('piutangBayar', { orderIds: list.map((o) => o.id), noTrx: billNo || list[0].no, customerId: custId, nama: cust?.nama || firstName, jumlah: d.dibayar, metode: 'Tunai', ket: 'Uang muka', at: paidAt, kasir, kasId: S.kas?.id || '', olehUid: S.user.uid });
        await ensureReceipt(list[0]).catch((e) => console.error(e));
        audit(multi ? 'Terima pembayaran gabungan' : 'Terima pembayaran', multi ? `${billNo} · ${list.length} tagihan` : orderLabel(list[0]),
          `${rp(net)} · ${d.metodeBayar} · dibayar ${rp(d.dibayar)}${pakai ? ` · tukar ${pakai} poin` : ''}${multi ? ' · ' + list.map((o) => o.no).join(', ') : ''}`);
        paid = true;
        toast(tempo ? `Tercatat sebagai TEMPO — sisa piutang ${rp(net - d.dibayar)}` : multi ? `${list.length} tagihan LUNAS — ${rp(net)}` : 'Pembayaran tersimpan — LUNAS');
        refreshBadges();
        after?.();
        setTimeout(() => receiptModal(list[0], true), 80);
      },
      onClose: () => resolve(paid),
    });
  });
}

// Batalkan pembayaran (Admin/Management). Bila tagihan dibayar bersama, seluruh transaksi kasir dibatalkan.
async function unpayOrder(o) {
  let list = [o], bill = null;
  if (o.billId) {
    bill = await db.get('bills', o.billId);
    const ids = bill?.orderIds || [o.id];
    list = (await Promise.all(ids.map((x) => (x === o.id ? o : db.get('orders', x))))).filter(Boolean);
  }
  const msg = list.length > 1
    ? `Tagihan ini dibayar bersama ${list.length - 1} tagihan lain dalam transaksi ${o.billNo} (${list.map((x) => x.no).join(', ')}). Seluruh pembayaran transaksi tersebut akan dibatalkan. Lanjutkan?`
    : 'Batalkan pembayaran? Status kembali seperti sebelum dibayar.';
  if (!(await confirmBox(msg, 'Batalkan pembayaran', true))) return false;
  const rid = bill?.receiptId || o.receiptId;
  if (rid) await db.remove('receipts', rid).catch(() => {});
  const px = list.find((x) => x.poinCustomerId);
  if (px) await db.adjust('customers', px.poinCustomerId, 'poin', (Number(px.poinPakai) || 0) - (Number(px.poinDapat) || 0)).catch(() => {});
  if (list.some((x) => x.metodeBayar === 'Tempo')) {
    for (const pb of await db.find('piutangBayar', [['orderIds', 'array-contains', o.id]]).catch(() => [])) await db.remove('piutangBayar', pb.id).catch(() => {});
  }
  for (const x of list) {
    for (const b of x.bahanDipotong || []) await db.adjust('materials', b.id, 'stok', b.qty).catch(() => {});
    const jual = isJual(x), kopi = unitOf(x) === 'kopi';
    if (jual && x.stokDipotong) for (const it of (x.items || []).filter((i) => i.type === 'part' && i.refId)) await db.adjustStock(it.refId, it.qty);
    const back = jual ? 'draft' : kopi ? 'antri' : 'selesai';
    const patch = { status: back, paidAt: '', dibayar: 0, kembali: 0, metodeBayar: '', kasir: '', receiptId: '', billId: '', billNo: '', potonganPoin: 0, poinPakai: 0, poinDapat: 0, poinCustomerId: '', piutangSisa: 0, piutangAwal: 0, bahanDipotong: [], ...(jual ? { stokDipotong: false } : {}) };
    const k = orderKeys({ ...x, ...patch }); patch.aktif = k.aktif; patch.bulanBayar = '';
    await db.update('orders', x.id, patch);
    Object.assign(x, patch);
    syncTrack(x);
  }
  if (bill) await db.remove('bills', o.billId || bill.id).catch(() => {});
  audit('Batalkan pembayaran', list.length > 1 ? `${o.billNo} · ${list.length} tagihan` : orderLabel(o), list.map((x) => `${x.no} ${rp(x.total)}`).join(', '));
  toast('Pembayaran dibatalkan'); refreshBadges();
  return true;
}

async function pageKasir(param) {
  setTitle('Kasir', `<a class="btn" href="#kopi">${icon('coffee')}<span>Pesan Kopi</span></a><a class="btn" href="#jual">${icon('cart')}<span>Jual Part</span></a><a class="btn" href="#cuci-baru">${icon('drop')}<span>Cuci Baru</span></a>`);
  const sel = new Set(String(param || '').split(',').filter(Boolean));
  let rows = [], uf = 'semua', first = true;
  view.innerHTML = `
    ${isKasir() && !S.kas ? `<div class="notif-ask">${icon('cash')}<div><b>Kas belum dibuka</b><small>Buka kas dulu agar bisa menerima pembayaran.</small></div><a class="btn sm primary" href="#kas">Buka kas</a></div>` : ''}
    <div class="kasir-grid">
      <div class="stack">
        <div class="toolbar wrap">
          <div class="seg" id="uf"><button data-u="semua" class="on">Semua</button>${UNIT_KEYS.map((u) => `<button data-u="${u}">${icon(UNITS[u].icon)}${UNITS[u].short}</button>`).join('')}</div>
          <div class="search">${icon('search')}<input id="q" type="search" placeholder="Cari nama, no. polisi, meja, no. transaksi…"></div>
        </div>
        <div id="groups"><div class="loading"><div class="spinner"></div></div></div>
        <section class="card flush" id="wip"></section>
      </div>
      <aside class="stack sticky"><section class="card kasir-pay" id="payBox"></section></aside>
    </div>
    <div class="kasir-bar" id="payBar" hidden></div>`;

  const ready = () => rows.filter(canPayO);
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase(), qp = normPlate(q);
    const list = ready().filter((o) => uf === 'semua' || unitOf(o) === uf)
      .filter((o) => !q || (qp.length >= 3 && normPlate(o.nopol).includes(qp)) || [o.customerNama, o.no, o.meja, o.hp, o.kendaraan].some((x) => String(x || '').toLowerCase().includes(q)));
    [...sel].forEach((id) => { if (!ready().some((o) => o.id === id)) sel.delete(id); });
    const groups = new Map();
    list.sort((a, b) => (a.selesaiAt || a.createdAt || '').localeCompare(b.selesaiAt || b.createdAt || '')).forEach((o) => { const k = groupKey(o); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); });
    $('#groups').innerHTML = groups.size ? [...groups.values()].map((xs) => {
      const o0 = xs.find((o) => o.customerId) || xs[0];
      const plates = [...new Set(xs.map((o) => o.nopol).filter(Boolean))];
      const allOn = xs.every((o) => sel.has(o.id));
      return `<section class="card kasir-group ${xs.some((o) => sel.has(o.id)) ? 'has-sel' : ''}">
        <div class="kg-head"><div><b>${esc(o0.customerNama || 'Tamu')}</b><small>${[o0.hp, ...plates].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</small></div>
          <div class="btn-row">${xs.length > 1 ? `<button class="btn sm ${allOn ? 'primary' : ''}" data-all="${xs.map((o) => o.id).join(',')}">${icon('check')}${allOn ? 'Terpilih semua' : `Pilih ${xs.length} tagihan`}</button>` : ''}
            <button class="btn sm ghost" data-addkopi="${esc(xs[0].id)}" title="Tambah pesanan kopi untuk pelanggan ini">${icon('coffee')}+ Kopi</button></div></div>
        ${xs.map((o) => `<label class="kg-row ${sel.has(o.id) ? 'on' : ''}"><input type="checkbox" data-sel="${o.id}" ${sel.has(o.id) ? 'checked' : ''}>
          <div class="kg-main">${unitBadge(unitOf(o))} <b>${esc(o.no)}</b> ${chipO(o)}<small>${esc(orderDesc(o))}</small></div>
          <div class="kg-amt"><b>${rp(o.total)}</b><a href="#order/${o.id}" class="small">detail</a></div></label>`).join('')}
      </section>`;
    }).join('') : `<section class="card">${empty(q ? 'Tidak ada tagihan yang cocok.' : 'Belum ada tagihan siap dibayar. Tagihan muncul otomatis saat cuci/servis selesai atau ada pesanan kopi.')}</section>`;
    // Sedang dikerjakan (belum bisa dibayar)
    const wip = rows.filter((o) => !canPayO(o) && o.status !== 'draft' && (uf === 'semua' || unitOf(o) === uf));
    $('#wip').innerHTML = wip.length ? `<div class="card-head pad"><h2>Masih dikerjakan</h2><span class="muted small">${wip.length} transaksi · bisa dibayar setelah selesai</span></div>
      <ul class="mini-list pad">${wip.map((o) => `<li><a href="#order/${o.id}">${unitBadge(unitOf(o))} <b>${esc(o.no)}</b> <small>${esc(o.customerNama || '')} · ${esc(orderDesc(o)).slice(0, 70)}</small></a>${chipO(o)}</li>`).join('')}</ul>` : '';
    // Ringkasan pembayaran
    const chosen = ready().filter((o) => sel.has(o.id));
    const tot = sum(chosen, (o) => o.total);
    const per = UNIT_KEYS.map((u) => [u, chosen.filter((o) => unitOf(o) === u)]).filter(([, xs]) => xs.length);
    $('#payBox').innerHTML = `<h2>Pembayaran</h2>
      ${chosen.length ? `<div class="pl">${per.map(([u, xs]) => `<div class="pl-row"><span>${unitBadge(u)} <small>${xs.length} tagihan</small></span><span>${rp(sum(xs, (o) => o.total))}</span></div>`).join('')}
        <div class="pl-row grand"><span>Total</span><span>${rp(tot)}</span></div></div>
        <button class="btn primary block lg" id="payGo">${icon('cash')}Bayar ${chosen.length > 1 ? chosen.length + ' tagihan' : ''} · ${rp(tot)}</button>
        <button class="btn ghost block sm" id="payClr">Kosongkan pilihan</button>`
        : `<p class="muted small">Pilih satu atau beberapa tagihan di kiri — mis. cuci mobil + servis motor + kopi milik pelanggan yang sama — lalu bayar sekaligus. Kuitansinya jadi satu.</p>`}
      <div class="kasir-stat"><span>${ready().length} tagihan siap bayar</span><b>${rp(sum(ready(), (o) => o.total))}</b></div>`;
    $('#payBar').hidden = !chosen.length;
    $('#payBar').innerHTML = chosen.length ? `<span><b>${chosen.length}</b> tagihan · <b>${rp(tot)}</b></span><button class="btn primary" id="payGo2">${icon('cash')}Bayar</button>` : '';
    const go = async () => { const ok = await payOrders(chosen, { after: () => sel.clear() }); if (ok) draw(); };
    $('#payGo') && ($('#payGo').onclick = go);
    $('#payGo2') && ($('#payGo2').onclick = go);
    $('#payClr') && ($('#payClr').onclick = () => { sel.clear(); draw(); });
  };
  $('#uf').onclick = (e) => { const b = e.target.closest('[data-u]'); if (!b) return; uf = b.dataset.u; $$('#uf button').forEach((x) => x.classList.toggle('on', x === b)); draw(); };
  $('#q').oninput = draw;
  $('#groups').onchange = (e) => { const c = e.target.closest('[data-sel]'); if (!c) return; c.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); draw(); };
  $('#groups').onclick = (e) => {
    const all = e.target.closest('[data-all]');
    if (all) { e.preventDefault(); const ids = all.dataset.all.split(','); const on = ids.every((x) => sel.has(x)); ids.forEach((x) => (on ? sel.delete(x) : sel.add(x))); draw(); return; }
    const k = e.target.closest('[data-addkopi]');
    if (k) { e.preventDefault(); const o = rows.find((x) => x.id === k.dataset.addkopi); S.prefill = { customerId: o?.customerId || '', nama: o?.customerNama || '', hp: o?.hp || '' }; location.hash = '#kopi'; }
  };
  // Realtime: tagihan baru (cuci selesai, pesanan kopi) langsung muncul di kasir
  S.unsub = db.watchQ('orders', [['status', 'in', [...ACTIVE, 'draft']]], (r) => {
    rows = r; badgeFromActive(r);
    if (first) { first = false; }
    if (!$('.modal-wrap')) draw();
  }, (e) => { $('#groups').innerHTML = errHTML(e); });
}

/* ---------- Kuitansi digital ---------- */
// Sumber kuitansi: satu transaksi, atau semua transaksi yang dibayar bersama di kasir (bill)
async function receiptSource(o) {
  if (!o.billId) return { orders: [o], bill: null };
  const bill = await db.get('bills', o.billId).catch(() => null);
  if (!bill) return { orders: [o], bill: null };
  const orders = (await Promise.all((bill.orderIds || [o.id]).map((x) => (x === o.id ? o : db.get('orders', x))))).filter(Boolean);
  orders.sort((a, b) => UNIT_ORDER[unitOf(a)] - UNIT_ORDER[unitOf(b)]);
  return { orders, bill: { ...bill, id: o.billId } };
}
async function ensureReceipt(o) {
  const { orders, bill } = await receiptSource(o);
  const data = buildReceipt(orders, bill, S.settings, S.staff?.nama);
  const rid = bill?.receiptId || o.receiptId || genToken();
  await db.set('receipts', rid, data);
  for (const x of orders) if (x.receiptId !== rid) { await db.update('orders', x.id, { receiptId: rid }).catch(() => {}); x.receiptId = rid; }
  if (bill && bill.receiptId !== rid) await db.update('bills', bill.id, { receiptId: rid }).catch(() => {});
  o.receiptId = rid;
  return { rid, data, orders, bill };
}

function receiptWaText(r, url) {
  const multi = (r.unitTotals || []).length > 1;
  return [`Halo ${r.customerNama}, terima kasih telah berkunjung ke ${S.settings.nama}.`, '',
    '*KUITANSI PEMBAYARAN*', `No: ${r.receiptNo}`, `Untuk: ${r.untuk}`,
    ...(multi ? r.unitTotals.map((u) => `• ${u.label}: ${rp(u.total)}`) : []),
    `Total: *${rp(r.total)}* — LUNAS (${r.metodeBayar || '-'})`, '', 'Lihat & unduh kuitansi PDF:', url, '', 'Sampai jumpa kembali!'].join('\n');
}

async function receiptModal(o, justPaid = false) {
  let blob = null, rec = null, url = '';
  o.id ||= (location.hash.split('/')[1] || '');
  const src = await receiptSource(o);
  const bill = src.bill;
  const who = bill ? { nama: bill.customerNama, hp: bill.hp, total: bill.total, metode: bill.metodeBayar } : { nama: o.customerNama, hp: o.hp, total: o.total, metode: o.metodeBayar };
  const prep = (async () => {
    const r = await ensureReceipt(o);
    url = receiptUrl(r.rid);
    rec = r.data;
    await loadLibs();
    blob = await receiptPDF(rec, url);
    return blob;
  })();
  const canShareFile = !!navigator.canShare && navigator.canShare({ files: [new File([''], 'x.pdf', { type: 'application/pdf' })] });
  modal({
    title: justPaid ? 'Pembayaran Lunas' : 'Kuitansi Digital', hideSubmit: true,
    body: `${justPaid ? `<div class="pay-total"><span>LUNAS · ${esc(who.metode || '')}${bill ? ` · ${src.orders.length} tagihan` : ''}</span><strong>${rp(who.total)}</strong></div>` : ''}
      ${bill ? `<div class="hint ok">Kuitansi gabungan <b>${esc(bill.no)}</b>: ${src.orders.map((x) => `${UNITS[unitOf(x)].label} ${esc(x.no)}`).join(' + ')}</div>` : ''}
      ${justPaid && bill && bill.kembali ? `<div class="pay-change">Kembalian <strong>${rp(bill.kembali)}</strong></div>` : justPaid && !bill && o.kembali ? `<div class="pay-change">Kembalian <strong>${rp(o.kembali)}</strong></div>` : ''}
      <div class="kw-prep" id="kwPrep"><div class="spinner"></div><span>Menyiapkan kuitansi PDF…</span></div>
      <div class="kw-opts">
        <button type="button" class="kw-opt wa" data-k="wa" ${who.hp ? '' : 'disabled'}>${icon('chat')}<b>Kirim ke WhatsApp ${esc(who.nama || '')}</b><small>${who.hp ? `Langsung ke ${esc(who.hp)} — berisi link kuitansi PDF` : 'Nomor HP pelanggan belum diisi'}</small></button>
        ${canShareFile ? `<button type="button" class="kw-opt" data-k="share">${icon('share')}<b>Bagikan file PDF</b><small>Pilih WhatsApp lalu kontak pelanggan</small></button>` : ''}
        <button type="button" class="kw-opt" data-k="dl">${icon('download')}<b>Unduh PDF</b><small>Simpan kuitansi ke perangkat</small></button>
        <button type="button" class="kw-opt" data-k="view">${icon('receipt')}<b>Lihat kuitansi online</b><small>Halaman verifikasi + QR code</small></button>
        <button type="button" class="kw-opt" data-k="printkw">${icon('printer')}<b>Cetak kuitansi</b><small>½ A4 — 1 lembar atau 2 rangkap${bill ? ' · berisi rincian semua unit' : ''}</small></button>
        ${bill ? '' : `<button type="button" class="kw-opt" data-k="print">${icon('printer')}<b>Cetak nota rincian</b><small>½ A4 — 1 lembar atau 2 rangkap</small></button>`}
      </div>`,
    onOpen(form) {
      prep.then(() => { $('#kwPrep', form).innerHTML = `${icon('check')}<span>Kuitansi siap · ${esc(receiptFileName(rec))}</span>`; $('#kwPrep', form).classList.add('ok'); })
        .catch((e) => { $('#kwPrep', form).innerHTML = `<span>Gagal membuat PDF: ${esc(e.message)}</span>`; $('#kwPrep', form).classList.add('err'); });
      $$('[data-k]', form).forEach((b) => (b.onclick = async () => {
        const k = b.dataset.k;
        if (k === 'wa') {
          const w = window.open('', '_blank');
          await prep.catch(() => {});
          const link = waLink(who.hp, rec ? receiptWaText(rec, url) : `Kuitansi: ${url}`);
          if (w) w.location.href = link; else location.href = link;
        } else if (k === 'share') {
          await prep;
          const file = new File([blob], receiptFileName(rec), { type: 'application/pdf' });
          navigator.share({ files: [file], title: 'Kuitansi ' + rec.receiptNo, text: receiptWaText(rec, url) }).catch(() => {});
        } else if (k === 'dl') {
          await prep;
          download(receiptFileName(rec), blob, 'application/pdf', false);
        } else if (k === 'view') {
          await prep.catch(() => {});
          window.open(url, '_blank', 'noopener');
        } else if (k === 'printkw') { await prep; printKuitansi(rec, url); }
        else if (k === 'print') printNota(o);
      }));
    },
  });
}

function waMessage(o) {
  const st = S.settings;
  if (isJual(o)) return `Halo ${o.customerNama}, terima kasih telah berbelanja di ${st.nama}. Total: ${rp(o.total)}.`;
  const rincian = (o.items || []).map((i) => `- ${i.nama} x${i.qty}: ${rp(i.qty * i.harga)}`).join('\n');
  const kend = o.jenisKendaraan === 'mobil' ? 'mobil' : 'motor';
  if (unitOf(o) === 'kopi') return `Halo ${o.customerNama}, pesanan Anda di ${st.nama}:\n${rincian}\nTotal: ${rp(o.total)}${o.status === 'lunas' ? ' — LUNAS' : ''}. Terima kasih!`;
  if (unitOf(o) === 'cuci') {
    if (o.status === 'lunas') return `Halo ${o.customerNama}, terima kasih telah mencuci ${kend} di ${st.nama}.\n\nNo: ${o.no}\nKendaraan: ${o.nopol}\nTotal: ${rp(o.total)} — LUNAS\n\nSampai jumpa lagi!`;
    return `Halo ${o.customerNama}, ${kend} ${o.nopol}${o.kendaraan ? ` (${o.kendaraan})` : ''} sudah SELESAI dicuci dan siap diambil di ${st.nama}.\n\nRincian:\n${rincian}${o.diskon ? `\n- Diskon: -${rp(o.diskon)}` : ''}\nTotal: ${rp(o.total)}\n\nSambil menunggu, mampir ke coffee shop kami ya. Terima kasih!`;
  }
  if (o.status === 'lunas')
    return `Halo ${o.customerNama}, terima kasih telah servis di ${st.nama}.\n\nNo. nota: ${o.no}\nKendaraan: ${o.nopol} (${o.kendaraan})\nTotal: ${rp(o.total)} — LUNAS\n\nSemoga ${kend}nya nyaman dipakai. Sampai jumpa di servis berikutnya!`;
  return `Halo ${o.customerNama}, ${kend} ${o.nopol} (${o.kendaraan}) sudah SELESAI diservis di ${st.nama}.\n\nRincian:\n${rincian}${o.diskon ? `\n- Diskon: -${rp(o.diskon)}` : ''}\nTotal: ${rp(o.total)}\n\nSilakan diambil${st.jamBuka ? ` (jam buka ${st.jamBuka})` : ''}. Terima kasih.`;
}

/* =========================================================
   CETAK ½ A4 (210 × 148 mm, mendatar) — nota & kuitansi
   Kertas A4 tegak dibagi 2: 1 lembar (bagian atas) atau 2 rangkap
   (atas = pelanggan, bawah = arsip bengkel) lalu digunting di garis putus-putus.
   ========================================================= */
const HALF_MAX_ITEMS = 9;
function printSheets(halves, auto = false) {
  $('#print-area').innerHTML = halves.map((h, i) => `<div class="half ${auto ? 'auto' : ''}">${i ? '<span class="cut">✂ - - - gunting di sini - - -</span>' : ''}${h}</div>`).join('');
  const imgs = $$('#print-area img');
  let left = imgs.length;
  const go = () => setTimeout(() => window.print(), 120);
  if (!left) return go();
  imgs.forEach((im) => { if (im.complete) { if (!--left) go(); } else im.onload = im.onerror = () => { if (!--left) go(); }; });
}
function choosePrint(title, build, nItems = 0) {
  if (nItems > HALF_MAX_ITEMS) {
    toast(`Item banyak (${nItems}) — dicetak 1 lembar ukuran penuh`);
    return printSheets([build('')], true);
  }
  const pref = (() => { try { return localStorage.getItem('am_print') || '2'; } catch { return '2'; } })();
  modal({
    title, submit: 'Cetak',
    body: `<div class="print-pick">
      <label class="${pref === '1' ? 'on' : ''}"><input type="radio" name="rangkap" value="1" ${pref === '1' ? 'checked' : ''}><span class="pp-ic one"><i></i></span><b>1 lembar</b><small>½ A4 bagian atas — sisa kertas bisa dipakai lagi</small></label>
      <label class="${pref === '2' ? 'on' : ''}"><input type="radio" name="rangkap" value="2" ${pref === '2' ? 'checked' : ''}><span class="pp-ic two"><i></i><i></i></span><b>2 rangkap</b><small>Atas: lembar pelanggan · bawah: arsip bengkel</small></label>
    </div>
    <p class="muted small">Atur printer: kertas <b>A4</b>, orientasi <b>Portrait / Tegak</b>, skala <b>100% / Actual size</b>, margin <b>None</b>. Gunting di garis putus-putus.</p>`,
    onOpen(form) { form.addEventListener('change', () => $$('.print-pick label', form).forEach((l) => l.classList.toggle('on', l.querySelector('input').checked))); },
    onSubmit: (_, form) => {
      const v = form.querySelector('[name=rangkap]:checked')?.value || '2';
      try { localStorage.setItem('am_print', v); } catch {}
      setTimeout(() => printSheets(v === '2' ? [build('Lembar Pelanggan'), build('Arsip Bengkel')] : [build('')]), 60);
    },
  });
}
const halfHead = (st, title, no, tgl, label) => `
  <div class="nh-top"><img src="logo-doc.png" alt="">
    <div class="nh-shop"><b>${esc(st.nama)}</b><br>${esc(st.alamat || '')}${st.hp ? '<br>Telp/WA ' + esc(st.hp) : ''}</div></div>
  <div class="nh-title"><b>${title}</b><span>No. ${esc(no)} · ${esc(tgl)}</span>${label ? `<em>${label}</em>` : ''}</div>`;

function printNota(o) {
  const st = S.settings, items = o.items || [], jual = isJual(o), u = unitOf(o);
  const sub = sum(items, (i) => i.qty * i.harga), dItem = sum(items, (i) => itemDisc(o, i)), total = calcTotal(o);
  const jenis = jual ? 'PENJUALAN' : u === 'cuci' ? 'CUCI' : u === 'kopi' ? 'COFFEE SHOP' : 'SERVIS';
  const judul = o.status === 'lunas' ? `NOTA ${jenis}` : o.status === 'selesai' ? `TAGIHAN ${jenis}` : `ESTIMASI BIAYA ${jenis}`;
  const meta = jual
    ? [['Pembeli', esc(o.customerNama || 'Umum')], ['Jenis', 'Penjualan sparepart']]
    : u === 'kopi' ? [['Pemesan', esc(o.customerNama || 'Tamu')], ['Meja', esc(o.meja || '-')]]
    : u === 'cuci' ? [['Pelanggan', esc(o.customerNama || '-')], ['No. Polisi', `<b>${esc(o.nopol)}</b>`], ['Kendaraan', esc(o.kendaraan || jenisLabel(o.jenisKendaraan) || '-')], ['Pencuci', esc(o.mechanicNama || '-')], ['Permintaan', esc(o.keluhan || '-'), 3]]
    : [['Pelanggan', esc(o.customerNama)], ['No. Polisi', `<b>${esc(o.nopol)}</b>`], ['Kendaraan', esc(o.kendaraan || '-')], ['No. Mesin', esc(o.noMesin || '-')],
       ['Kilometer', o.km ? num(o.km) + ' km' : '-'], ['Mekanik', esc(o.mechanicNama || '-')], ['Keluhan', esc(o.keluhan || '-'), 3]];
  const build = (label) => `<div class="nota nota-h">
    ${halfHead(st, judul, o.no, fmtDT(o.paidAt || o.createdAt), label)}
    <div class="nh-body">
      <div class="nh-left">
        <table class="nh-meta"><tr>${meta.map(([k, v, span], i) => `<td>${k}</td><td ${span ? `colspan="${span}"` : ''}>${v}</td>${(i % 2 || span) && i < meta.length - 1 ? '</tr><tr>' : ''}`).join('')}</tr></table>
        <table class="nota-items"><thead><tr><th>Uraian</th><th>Qty</th><th>Harga</th><th>Jumlah</th></tr></thead>
          <tbody>${items.map((i) => { const d = itemDisc(o, i); return `<tr><td>${esc(i.nama)}${d ? ` <small>(diskon − ${rp(d)})</small>` : ''}</td><td>${num(i.qty)}</td><td>${rp(i.harga)}</td><td>${rp(lineNet(o, i))}</td></tr>`; }).join('') || '<tr><td colspan="4">-</td></tr>'}</tbody></table>
        ${o.catatan ? `<p class="nota-note"><b>Catatan:</b> ${esc(o.catatan)}</p>` : ''}
      </div>
      <div class="nh-right">
        <table class="nota-tot"><tr><td>Subtotal</td><td>${rp(sub)}</td></tr>
          ${dItem ? `<tr><td>Diskon item</td><td>− ${rp(dItem)}</td></tr>` : ''}
          ${o.diskon ? `<tr><td>Diskon nota</td><td>− ${rp(o.diskon)}</td></tr>` : ''}
          <tr class="grand"><td>TOTAL</td><td>${rp(total)}</td></tr>
          ${o.status === 'lunas' ? `<tr><td>Dibayar (${esc(o.metodeBayar)})</td><td>${rp(o.dibayar)}</td></tr><tr><td>Kembali</td><td>${rp(o.kembali)}</td></tr>` : ''}</table>
        ${st.catatanNota ? `<p class="nota-note">${esc(st.catatanNota)}</p>` : ''}
        <div class="nota-sign"><div>${jual ? 'Pembeli' : u === 'kopi' ? 'Pemesan' : 'Pelanggan'}<br><br><br>( ${esc(o.customerNama || '')} )</div><div>Hormat kami<br><br><br>( ${esc(showName(o.kasir || S.staff?.nama || ''))} )</div></div>
      </div>
    </div>
    <div class="nota-foot">Copyright © SRISP 2026 · ${esc(st.nama)}</div>
  </div>`;
  choosePrint(o.status === 'lunas' ? 'Cetak Nota (½ A4)' : 'Cetak Estimasi (½ A4)', build, items.length);
}

async function printKuitansi(r, url) {
  await loadLibs();
  const st = S.settings, jual = r.jenis === 'jual';
  const multi = (r.units || []).length > 1;
  const qr = window.qrcode(0, 'M'); qr.addData(url); qr.make();
  const bar = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  window.JsBarcode(bar, r.receiptNo, { format: 'CODE128', displayValue: false, margin: 0, height: 34, width: 1.4 });
  const meta = r.meta ? r.meta.map(([k, v]) => [esc(k), k === 'No. Polisi' ? `<b>${esc(v)}</b>` : esc(v)])
    : jual ? [['Jenis', 'Penjualan sparepart'], ['Metode', esc(r.metodeBayar || '-')]]
    : [['No. Polisi', `<b>${esc(r.nopol)}</b>`], ['Kendaraan', esc(r.kendaraan || '-')], ['No. Mesin', esc(r.noMesin || '-')], ['Kilometer', r.km ? num(r.km) + ' km' : '-'], ['Mekanik', esc(r.mechanicNama || '-')], ['Kasir', esc(showName(r.kasir) || '-')]];
  const UL = { cuci: 'Doorsmeer', bengkel: 'Bengkel', kopi: 'Coffee Shop' };
  const itemRows = (r.items || []).map((i, n, arr) => `${multi && (n === 0 || arr[n - 1].unit !== i.unit) ? `<tr class="grp"><td colspan="4">${esc(UL[i.unit] || '')}</td></tr>` : ''}<tr><td>${esc(i.nama)}${i.diskon ? ` <small>(diskon − ${rp(i.diskon)})</small>` : ''}</td><td>${num(i.qty)}</td><td>${rp(i.harga)}</td><td>${rp(i.qty * i.harga - (i.diskon || 0))}</td></tr>`).join('');
  const build = (label) => `<div class="nota nota-h kw-h">
    ${halfHead(st, 'KUITANSI PEMBAYARAN', r.receiptNo, fmtDT(r.tanggal), label)}
    <div class="nh-body">
      <div class="nh-left">
        <table class="nh-kw"><tr><td>Telah terima dari</td><td><b>${esc(r.customerNama)}</b></td></tr>
          <tr><td>Uang sejumlah</td><td><b><i>${esc(terbilang(r.total))}</i></b></td></tr>
          <tr><td>Untuk pembayaran</td><td>${r.untuk ? esc(r.untuk) : jual ? `Pembelian sparepart, No. ${esc(r.orderNo)}` : `Servis ${esc(r.nopol)} (${esc(r.kendaraan || '-')}), No. ${esc(r.orderNo)}`}</td></tr></table>
        <table class="nh-meta"><tr>${meta.map(([k, v], i) => `<td>${k}</td><td>${v}</td>${i % 2 && i < meta.length - 1 ? '</tr><tr>' : ''}`).join('')}</tr></table>
        <table class="nota-items"><thead><tr><th>Uraian</th><th>Qty</th><th>Harga</th><th>Jumlah</th></tr></thead>
          <tbody>${itemRows || '<tr><td colspan="4">-</td></tr>'}</tbody></table>
      </div>
      <div class="nh-right">
        <table class="nota-tot">${multi ? (r.unitTotals || []).map((x) => `<tr><td>${esc(x.label)}</td><td>${rp(x.total)}</td></tr>`).join('') : ''}<tr><td>Subtotal</td><td>${rp(r.subtotal)}</td></tr>
          ${r.diskonItem ? `<tr><td>Diskon item</td><td>− ${rp(r.diskonItem)}</td></tr>` : ''}
          ${r.diskon ? `<tr><td>Diskon nota</td><td>− ${rp(r.diskon)}</td></tr>` : ''}
          ${r.potonganKartu ? `<tr><td>Kartu cuci gratis</td><td>− ${rp(r.potonganKartu)}</td></tr>` : ''}${r.potonganPoin ? `<tr><td>Tukar ${r.poinPakai} poin</td><td>− ${rp(r.potonganPoin)}</td></tr>` : ''}
          <tr class="grand"><td>TOTAL</td><td>${rp(r.total)}</td></tr>
          <tr><td>${r.tempo ? 'Uang muka (Tempo)' : `Dibayar (${esc(r.metodeBayar || '-')})`}</td><td>${rp(r.dibayar)}</td></tr><tr><td>${r.tempo ? 'Sisa piutang' : 'Kembali'}</td><td>${rp(r.tempo ? r.sisa : r.kembali)}</td></tr>
          ${r.poinSaldo !== null && r.poinSaldo !== undefined ? `<tr><td>Poin member</td><td>+${r.poinDapat} · saldo ${r.poinSaldo}</td></tr>` : ''}${r.garansiSampai ? `<tr><td>Garansi s/d</td><td>${fmtDate(r.garansiSampai)}</td></tr>` : ''}</table>
        <div class="kw-stamp">${r.tempo && r.sisa > 0 ? 'TEMPO' : 'LUNAS'}</div>
        ${r.catatan || st.catatanNota ? `<div class="kw-notes">${r.catatan ? `<p><b>Catatan:</b> ${esc(r.catatan)}</p>` : ''}${st.catatanNota ? `<p>${esc(st.catatanNota)}</p>` : ''}</div>` : ''}
        <div class="kw-bottom"><div class="kw-qr">${qr.createSvgTag(2, 0)}</div>
          <div class="kw-sig"><span>Hormat kami,</span><b>${esc(showName(r.kasir) || st.nama)}</b><div class="kw-bar">${bar.outerHTML}</div><code>${esc(r.receiptNo)}</code></div></div>
      </div>
    </div>
    <div class="nota-foot">Kuitansi sah · pindai QR untuk verifikasi · Copyright © SRISP 2026</div>
  </div>`;
  choosePrint('Cetak Kuitansi (½ A4)', build, (r.items || []).length);
}

/* =========================================================
   BOOKING ONLINE
   ========================================================= */
async function pageBookings() {
  const url = new URL('booking.html', location.href).href;
  setTitle('Booking', `<button class="btn" id="cpLink">${icon('chat')}<span>Salin link booking</span></button>`);
  $('#cpLink').onclick = () => { navigator.clipboard?.writeText(url); toast('Link booking disalin: ' + url); };
  // "Perlu tindakan" dibaca berdasarkan status (selalu sedikit); riwayat dibaca per periode tanggal booking
  let tab = 'aktif', list = [], hist = null, histKey = '';
  const act = await db.find('bookings', [['status', 'in', ['baru', 'dikonfirmasi']]]);
  list = act.sort((a, b) => (a.tanggal + a.jam).localeCompare(b.tanggal + b.jam));
  view.innerHTML = `<div class="tabs" id="tabs"></div><div id="per" hidden>${periodPicker('today')}</div><div id="list" class="book-grid"></div>`;

  const card = (b) => `
      <article class="card book ${b.tanggal === today() ? 'is-today' : ''}">
        <div class="book-top"><div class="book-date"><b>${new Date(b.tanggal + 'T00:00:00').getDate() || '-'}</b><span>${b.tanggal ? new Date(b.tanggal + 'T00:00:00').toLocaleDateString('id-ID', { month: 'short', year: '2-digit' }) : ''}</span><small>${esc(b.jam || '')}</small></div>
          <div class="book-who">${unitBadge(b.layanan === 'cuci' ? 'cuci' : 'bengkel')}<b>${esc(b.nama)}</b><small>${esc(b.hp)}</small>${plate(b.nopol)} <small>${esc(b.kendaraan || '')}</small></div>${chip(b.status, BOOK_STATUS)}</div>
        <p class="book-kel">${esc(b.keluhan || '-')}</p>
        <div class="muted small">Masuk ${timeAgo(b.createdAt)}${b.tanggal === today() ? ' · <b class="low">Jadwal hari ini</b>' : ''}</div>
        <div class="btn-row wrap">
          ${['baru', 'dikonfirmasi'].includes(b.status) ? (b.layanan === 'cuci' ? `<button class="btn sm primary" data-a="wo" data-id="${b.id}">${icon('drop')}Masukkan Antrean Cuci</button>` : `<button class="btn sm primary" data-a="wo" data-id="${b.id}">${icon('wrench')}Buat Work Order</button>`) : ''}
          ${b.status === 'baru' ? `<button class="btn sm" data-a="ok" data-id="${b.id}">${icon('check')}Konfirmasi</button>` : ''}
          <a class="btn sm wa" href="${waLink(b.hp, `Halo ${b.nama}, booking ${b.layanan === 'cuci' ? 'cuci kendaraan' : 'servis'} Anda di ${S.settings.nama} untuk ${b.nopol} pada ${fmtDate(b.tanggal)} pukul ${b.jam} sudah kami terima dan DIKONFIRMASI. Sampai jumpa!`)}" target="_blank" rel="noopener">${icon('chat')}WA</a>
          ${b.status === 'baru' ? `<button class="btn sm ghost danger" data-a="no" data-id="${b.id}">Tolak</button>` : ''}
          ${b.orderId ? `<a class="btn sm ghost" href="#order/${b.orderId}">Lihat transaksi</a>` : ''}
          ${isAdmin() ? `<button class="icon-btn" data-a="del" data-id="${b.id}" title="Hapus">${icon('trash')}</button>` : ''}
        </div>
      </article>`;
  const draw = async () => {
    $('#tabs').innerHTML = `<button data-tab="aktif" class="${tab === 'aktif' ? 'on' : ''}">Perlu tindakan<span>${list.length}</span></button><button data-tab="riwayat" class="${tab === 'riwayat' ? 'on' : ''}">Riwayat</button>`;
    $('#per').hidden = tab !== 'riwayat';
    let rows = list;
    if (tab === 'riwayat') {
      const from = $('#dFrom').value, to = $('#dTo').value, key = from + to;
      if (key !== histKey) {
        $('#list').innerHTML = '<div class="loading"><div class="spinner"></div></div>';
        try { hist = await db.find('bookings', [['tanggal', '>=', from], ['tanggal', '<=', to]]); histKey = key; }
        catch (e) { $('#list').innerHTML = errHTML(e); return; }
      }
      rows = [...hist].sort((a, b) => (b.tanggal + b.jam).localeCompare(a.tanggal + a.jam));
    }
    $('#list').innerHTML = rows.length ? rows.map(card).join('') : empty(tab === 'aktif' ? 'Tidak ada booking yang perlu ditindaklanjuti.' : 'Tidak ada booking pada periode ini.');
  };
  $('#tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; draw(); } };
  $('#list').onclick = async (e) => {
    const btn = e.target.closest('button[data-a]');
    if (!btn) return;
    const b = list.find((x) => x.id === btn.dataset.id) || hist?.find((x) => x.id === btn.dataset.id);
    try {
      if (btn.dataset.a === 'wo') { S.prefill = { ...b, bookingId: b.id }; location.hash = b.layanan === 'cuci' ? '#cuci-baru' : '#servis-baru'; return; }
      if (btn.dataset.a === 'ok') { await db.update('bookings', b.id, { status: 'dikonfirmasi' }); b.status = 'dikonfirmasi'; audit('Konfirmasi booking', `${b.nama} · ${b.nopol}`, `${b.tanggal} ${b.jam}`); toast('Booking dikonfirmasi'); }
      if (btn.dataset.a === 'no') {
        if (!(await confirmBox('Tolak booking ini?', 'Tolak', true))) return;
        await db.update('bookings', b.id, { status: 'ditolak' }); b.status = 'ditolak'; list = list.filter((x) => x !== b);
        audit('Tolak booking', `${b.nama} · ${b.nopol}`, `${b.tanggal} ${b.jam}`);
      }
      if (btn.dataset.a === 'del') {
        if (!(await confirmDelete('Hapus booking ini?'))) return;
        await db.remove('bookings', b.id); list = list.filter((x) => x !== b); if (hist) hist = hist.filter((x) => x !== b);
        audit('Hapus booking', `${b.nama} · ${b.nopol}`, `${b.tanggal} ${b.jam}`);
      }
      setBadge('booking', list.filter((x) => x.status === 'baru').length);
      draw();
    } catch (err) { toast(err.message, 'err'); }
  };
  bindPeriod(() => { histKey = ''; draw(); });
  draw();
}

/* =========================================================
   PELANGGAN & KENDARAAN
   ========================================================= */
const CUSTOMER_FIELDS = [
  { name: 'nama', label: 'Nama', required: true, full: true },
  { name: 'hp', label: 'No. HP / WhatsApp', type: 'tel', full: true, placeholder: '08xxxxxxxxxx' },
  { name: 'alamat', label: 'Alamat', type: 'textarea', rows: 2, full: true },
];
const VEHICLE_FIELDS = [
  { name: 'nopol', label: 'No. Polisi', required: true, attrs: 'class="upper"' },
  { name: 'jenis', label: 'Jenis', type: 'select', options: JENIS_KEND },
  { name: 'merk', label: 'Merk', placeholder: 'Honda' },
  { name: 'tipe', label: 'Tipe / Model', placeholder: 'Vario 125' },
  { name: 'tahun', label: 'Tahun', type: 'number', min: 1970 },
  { name: 'warna', label: 'Warna' },
  { name: 'noMesin', label: 'No. Mesin (wajib untuk servis bengkel)', attrs: 'class="upper"', placeholder: 'JM31E-1234567' },
  { name: 'noRangka', label: 'No. Rangka (opsional)', attrs: 'class="upper"' },
];

// Pencarian pelanggan tanpa membaca seluruh data: no. polisi, no. HP, atau awalan nama
async function searchCustomers(q) {
  q = q.trim();
  const found = new Map();
  const add = (arr) => arr.forEach((c) => found.set(c.id, c));
  const jobs = [];
  if (normPlate(q).length >= 4) jobs.push(findVehicle(q).then(async (v) => { if (v?.customerId) { const c = await db.get('customers', v.customerId); if (c) add([c]); } }));
  if (normHp(q).length >= 9) jobs.push(findCustomerByHp(q).then((c) => c && add([c])));
  if (/[a-z]/i.test(q)) {
    const lo = q.toLowerCase(), title = lo.replace(/\b\w/g, (x) => x.toUpperCase());
    jobs.push(db.find('customers', [['namaKey', '>=', lo], ['namaKey', '<=', lo + '']], { limit: 30 }).then(add));
    jobs.push(db.find('customers', [['nama', '>=', title], ['nama', '<=', title + '']], { limit: 30 }).then(add));
  }
  await Promise.all(jobs);
  return [...found.values()];
}
async function vehiclesOf(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 30) { const ch = ids.slice(i, i + 30); if (ch.length) out.push(...(await db.find('vehicles', [['customerId', 'in', ch]]))); }
  return out;
}

async function pageCustomers(id) {
  if (id) return pageCustomer(id);
  setTitle('Pelanggan', `<button class="btn primary" id="btnAdd">${icon('plus')}<span>Pelanggan</span></button>`);
  view.innerHTML = `<form class="toolbar" id="fq"><div class="search">${icon('search')}<input id="q" type="search" placeholder="Cari nama, no. HP, atau no. polisi…" enterkeyhint="search"></div>
    <button class="btn" type="submit">Cari</button><span class="muted small" id="info"></span></form><div class="card flush" id="list"><div class="loading"><div class="spinner"></div></div></div>`;
  const render = async (rows, info) => {
    const vs = await vehiclesOf(rows.map((c) => c.id));
    $('#info').textContent = info;
    $('#list').innerHTML = rows.length ? table([
      { label: 'Nama', render: (c) => `<b>${esc(c.nama)}</b><div class="muted small">${esc(c.hp || '-')}</div>` },
      { label: 'Kendaraan', render: (c) => vs.filter((v) => v.customerId === c.id).map((v) => plate(v.nopol)).join(' ') || '<span class="muted">-</span>' },
      { label: 'Terdaftar', render: (c) => fmtDate(c.createdAt) },
    ], rows, { rowHref: (c) => `#pelanggan/${c.id}` }) : empty('Pelanggan tidak ditemukan. Coba no. polisi lengkap atau no. HP.');
  };
  const recent = async () => render(await db.find('customers', [], { orderBy: 'createdAt', desc: true, limit: 50 }), '50 pelanggan terbaru');
  $('#fq').onsubmit = async (e) => {
    e.preventDefault();
    const q = $('#q').value.trim();
    $('#list').innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    try { if (!q) return await recent(); const r = await searchCustomers(q); await render(r, `${r.length} hasil untuk "${q}"`); }
    catch (err) { $('#list').innerHTML = errHTML(err); }
  };
  $('#q').addEventListener('search', () => { if (!$('#q').value) recent(); });
  $('#btnAdd').onclick = () => modal({
    title: 'Tambah Pelanggan', body: fieldsHTML(CUSTOMER_FIELDS),
    onSubmit: async (d) => { const nid = await db.add('customers', { ...d, ...custKeys(d) }); audit('Tambah pelanggan', d.nama, d.hp); toast('Pelanggan ditambahkan'); location.hash = '#pelanggan/' + nid; },
  });
  try { await recent(); } catch (e) { $('#list').innerHTML = errHTML(e); }
}

async function pageCustomer(id) {
  const [c, vv, oRaw] = await Promise.all([db.get('customers', id), db.find('vehicles', [['customerId', '==', id]]), db.find('orders', [['customerId', '==', id]])]);
  if (!c) { setTitle('Pelanggan'); view.innerHTML = empty('Pelanggan tidak ditemukan.'); return; }
  setTitle(c.nama, `<a class="btn ghost" href="#pelanggan">${icon('back')}<span>Kembali</span></a>`);
  const oo = oRaw.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  view.innerHTML = `
  <div class="cols">
    <div class="stack">
      <section class="card">
        <div class="card-head"><h2>Data Pelanggan</h2><div class="btn-row">
          <button class="btn sm" id="edC">${icon('edit')}Ubah</button>
          ${c.hp ? `<a class="btn sm wa" href="${waLink(c.hp)}" target="_blank" rel="noopener">${icon('chat')}WA</a>` : ''}
          ${isAdmin() ? `<button class="icon-btn" id="delC" title="Hapus">${icon('trash')}</button>` : ''}</div></div>
        <dl class="info-list"><dt>Nama</dt><dd>${esc(c.nama)}</dd><dt>No. HP</dt><dd>${esc(c.hp || '-')}</dd><dt>Alamat</dt><dd>${esc(c.alamat || '-')}</dd>
          <dt>Kunjungan</dt><dd>${UNIT_KEYS.map((u) => `${oo.filter((o) => unitOf(o) === u && o.status !== 'batal').length}× ${UNITS[u].short.toLowerCase()}`).join(' · ')}</dd>
          <dt>Total belanja</dt><dd>${rp(sum(oo.filter((o) => o.status === 'lunas'), (o) => o.total))}</dd>
          ${progOn() ? `<dt>Poin member</dt><dd><b class="poin">${icon('star')}${num(c.poin || 0)} poin</b> <span class="muted small">= ${rp((Number(c.poin) || 0) * nilaiPoin())}</span></dd>` : ''}
          ${sum(oo, (o) => Number(o.piutangSisa) || 0) ? `<dt>Piutang</dt><dd><b class="neg">${rp(sum(oo, (o) => Number(o.piutangSisa) || 0))}</b> <a href="#piutang">Kelola →</a></dd>` : ''}</dl>
      </section>
      <section class="card flush"><div class="card-head pad"><h2>Riwayat Transaksi</h2></div>
        ${oo.length ? table([
          { label: 'Tanggal', render: (o) => `${fmtDate(o.createdAt)}<div class="muted small">${esc(o.no)}</div>` },
          { label: 'Unit', render: (o) => unitBadge(unitOf(o)) + (o.nopol ? `<div>${plate(o.nopol)}</div>` : '') },
          { label: 'Rincian', render: (o) => `<span class="small">${esc((o.items || []).map((i) => i.nama).join(', ') || o.keluhan || '-')}</span>` },
          { label: 'Status', render: (o) => chipO(o) },
          { label: 'Total', cls: 'r', render: (o) => rp(o.total) },
        ], oo, { rowHref: (o) => `#order/${o.id}` }) : empty('Belum ada riwayat transaksi.')}
      </section>
    </div>
    <section class="card">
      <div class="card-head"><h2>Kendaraan</h2><button class="btn sm" id="addV">${icon('plus')}Kendaraan</button></div>
      ${vv.length ? `<div class="veh-list">${vv.map((v) => `<div class="veh">${plate(v.nopol)}<div><b>${esc(`${v.merk || ''} ${v.tipe || ''}`.trim() || '-')}</b><small>${[v.tahun, v.warna, v.kmTerakhir ? num(v.kmTerakhir) + ' km' : ''].filter(Boolean).map(esc).join(' · ')}</small>
        <small>${esc(jenisLabel(v.jenis) || '')}${v.jenis ? ' · ' : ''}${v.noMesin ? 'No. mesin ' + esc(v.noMesin) : 'No. mesin belum diisi'}${v.nopolLama?.length ? ' · pelat lama ' + v.nopolLama.map(esc).join(', ') : ''}</small></div>
        <div class="btn-row"><a class="btn sm" href="#kendaraan/${v.id}">${icon('history')}Riwayat</a><button class="icon-btn" data-ev="${v.id}" title="Ubah">${icon('edit')}</button>${isAdmin() ? `<button class="icon-btn" data-dv="${v.id}" title="Hapus">${icon('trash')}</button>` : ''}</div></div>`).join('')}</div>` : '<p class="muted small">Belum ada kendaraan.</p>'}
    </section>
  </div>`;

  $('#edC').onclick = () => modal({
    title: 'Ubah Pelanggan', body: fieldsHTML(CUSTOMER_FIELDS, c),
    onSubmit: async (d) => {
      await db.update('customers', id, { ...d, ...custKeys(d) });
      audit('Ubah pelanggan', c.nama, diffText(c, d, ['nama', 'hp', 'alamat'], { nama: 'Nama', hp: 'HP', alamat: 'Alamat' }));
      toast('Tersimpan'); pageCustomer(id);
    },
  });
  $('#delC') && ($('#delC').onclick = async () => {
    if (oo.length && !isSuper()) return toast('Pelanggan memiliki riwayat transaksi. Hanya Management yang dapat menghapusnya.', 'err');
    if (!(await confirmDelete(`Hapus pelanggan ${c.nama} beserta kendaraannya?${oo.length ? ' Riwayat transaksi tetap tersimpan.' : ''}`))) return;
    for (const v of vv) await db.remove('vehicles', v.id);
    await db.remove('customers', id);
    audit('Hapus pelanggan', c.nama, `${c.hp || ''} · ${vv.map((v) => v.nopol).join(', ')} · ${oo.length} riwayat servis`);
    toast('Pelanggan dihapus'); location.hash = '#pelanggan';
  });
  const vForm = (v) => modal({
    title: v ? 'Ubah Kendaraan' : 'Tambah Kendaraan', body: fieldsHTML(VEHICLE_FIELDS, v || {}),
    onSubmit: async (d) => {
      d.nopol = plateCanon(d.nopol); d.nopolKey = normPlate(d.nopol);
      d.noMesin = d.noMesin.toUpperCase(); d.noMesinKey = normMesin(d.noMesin); d.noRangka = (d.noRangka || '').toUpperCase();
      if (d.noMesinKey && d.noMesinKey.length < 5) { toast('No. mesin minimal 5 karakter (atau kosongkan)', 'err'); return false; }
      const dup = await findVehicle(d.nopol);
      if (dup && dup.id !== v?.id) { toast('No. polisi sudah terdaftar', 'err'); return false; }
      const dupM = d.noMesinKey ? await findByMesin(d.noMesinKey) : null;
      if (dupM && dupM.id !== v?.id) { toast(`No. mesin sudah terdaftar untuk ${dupM.nopol}`, 'err'); return false; }
      if (v) { await db.update('vehicles', v.id, d); audit('Ubah kendaraan', d.nopol, diffText(v, d, ['nopol', 'merk', 'tipe', 'tahun', 'warna', 'noMesin', 'noRangka'])); }
      else { await db.add('vehicles', { ...d, customerId: id }); audit('Tambah kendaraan', d.nopol, c.nama); }
      toast('Tersimpan'); pageCustomer(id);
    },
  });
  $('#addV').onclick = () => vForm();
  $$('[data-ev]').forEach((b) => (b.onclick = () => vForm(vv.find((v) => v.id === b.dataset.ev))));
  $$('[data-dv]').forEach((b) => (b.onclick = async () => {
    const v = vv.find((x) => x.id === b.dataset.dv);
    if (!(await confirmDelete(`Hapus kendaraan ${v.nopol}?`))) return;
    await db.remove('vehicles', v.id); audit('Hapus kendaraan', v.nopol, c.nama); pageCustomer(id);
  }));
}

/* =========================================================
   CRUD GENERIK (Sparepart, Jasa, Mekanik)
   ========================================================= */
async function crudPage(cfg) {
  const { col, title, newLabel, fields, searchKeys, sortKey = 'nama', tools = '', filter } = cfg;
  const canEdit = cfg.canEdit ?? isAdmin();
  const actions = canEdit ? (cfg.actions || []) : [];
  const columns = cfg.columns.filter((c) => !c.adminOnly || isAdmin());
  setTitle(title, canEdit ? `<button class="btn primary" id="btnAdd">${icon('plus')}<span>${newLabel}</span></button>` : '<span class="ro-badge">Hanya lihat</span>');
  const rows = cfg.load ? await cfg.load() : await db.list(col);
  view.innerHTML = `${cfg.header || ''}<div class="toolbar"><div class="search">${icon('search')}<input id="q" type="search" placeholder="Cari…"></div>${tools}</div><div class="card flush" id="list"></div><div class="pager" id="pager"></div>`;

  const per = cfg.pageSize || 0;
  let page = 1;
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase();
    const all = rows.filter((r) => !q || searchKeys.some((k) => String(r[k] ?? '').toLowerCase().includes(q)))
      .filter(filter || (() => true))
      .sort((a, b) => String(a[sortKey] ?? '').localeCompare(String(b[sortKey] ?? '')));
    const pages = per ? Math.max(1, Math.ceil(all.length / per)) : 1;
    page = Math.min(Math.max(1, page), pages);
    const start = per ? (page - 1) * per : 0;
    const f = per ? all.slice(start, start + per) : all;
    const numCol = cfg.numbered ? [{ label: 'No.', cls: 'r num-col', render: (r) => `<span class="muted">${start + f.indexOf(r) + 1}</span>` }] : [];
    const cols = !canEdit ? [...numCol, ...columns] : [...numCol, ...columns, {
      label: '', cls: 'r nowrap', render: (r) => actions.map((a) => `<button class="btn sm" data-act="${a.key}" data-id="${r.id}">${icon(a.icon)}${a.label}</button>`).join(' ')
        + ` <button class="icon-btn" data-edit="${r.id}" title="Ubah">${icon('edit')}</button><button class="icon-btn" data-del="${r.id}" title="Hapus">${icon('trash')}</button>`,
    }];
    $('#list').innerHTML = f.length ? table(cols, f) : empty(q ? 'Tidak ditemukan.' : 'Belum ada data.');
    const pg = $('#pager');
    if (pg) {
      if (!per || pages <= 1) { pg.innerHTML = all.length ? `<span class="muted small">${num(all.length)} data</span>` : ''; return; }
      const nums = []; for (let i = 1; i <= pages; i++) if (i === 1 || i === pages || Math.abs(i - page) <= 1) nums.push(i); else if (nums[nums.length - 1] !== '…') nums.push('…');
      pg.innerHTML = `<span class="muted small">No. ${start + 1}–${start + f.length} dari ${num(all.length)}</span>
        <div class="pager-btns"><button class="btn sm" data-pg="${page - 1}" ${page === 1 ? 'disabled' : ''}>‹ Sebelumnya</button>
        ${nums.map((n) => (n === '…' ? '<span class="pg-gap">…</span>' : `<button class="btn sm ${n === page ? 'primary' : 'ghost'}" data-pg="${n}">${n}</button>`)).join('')}
        <button class="btn sm" data-pg="${page + 1}" ${page === pages ? 'disabled' : ''}>Berikutnya ›</button></div>`;
    }
  };
  const openForm = (row) => modal({
    title: (row ? 'Ubah ' : 'Tambah ') + newLabel, body: fieldsHTML(fields, row || {}),
    onSubmit: async (d) => {
      const before = row ? { ...row } : null;
      if (cfg.beforeSave) d = cfg.beforeSave(d, row);
      if (cfg.save) { const id = await cfg.save(d, row); if (row) Object.assign(row, d); else rows.push({ id, ...d }); }
      else if (row) { await db.update(col, row.id, d); Object.assign(row, d); }
      else { const id = await db.add(col, d); rows.push({ id, ...d }); }
      audit((row ? 'Ubah ' : 'Tambah ') + newLabel.toLowerCase(), d.nama || d.kode || '', row ? diffText(before, d, fields.map((f) => f.name), Object.fromEntries(fields.map((f) => [f.name, f.label]))) : '');
      draw(); toast('Tersimpan');
    },
  });
  $('#btnAdd') && ($('#btnAdd').onclick = () => openForm());
  $('#q').oninput = () => { page = 1; draw(); };
  $$('.toolbar [data-redraw]').forEach((el) => (el.onchange = () => { page = 1; draw(); }));
  $('#pager').onclick = (e) => { const b = e.target.closest('[data-pg]'); if (!b || b.disabled) return; page = +b.dataset.pg; draw(); $('#list').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  $('#list').onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const row = rows.find((r) => r.id === (b.dataset.edit || b.dataset.del || b.dataset.id));
    if (!row) return;
    if (b.dataset.edit) openForm(row);
    else if (b.dataset.del) {
      if (!(await confirmDelete(`Hapus "${row.nama}"?`))) return;
      await db.remove(col, row.id); if (cfg.afterRemove) await cfg.afterRemove(row); rows.splice(rows.indexOf(row), 1); audit('Hapus ' + newLabel.toLowerCase(), row.nama || ''); draw(); toast('Dihapus');
    } else actions.find((a) => a.key === b.dataset.act)?.run(row, draw);
  };
  draw();
}

const isLow = (p) => (Number(p.stok) || 0) <= (Number(p.stokMin) || 0);

// Harga modal disimpan di koleksi partCosts (hanya Admin/Management yang bisa membaca)
async function loadCosts() {
  if (!isAdmin()) return {};
  const list = await db.list('partCosts').catch(() => []);
  return Object.fromEntries(list.map((c) => [c.id, Number(c.hargaBeli) || 0]));
}
function pageParts() {
  return crudPage({
    col: 'parts', title: 'Sparepart', newLabel: 'Sparepart', numbered: true, pageSize: 30,
    load: async () => {
      const [rows, costs] = await Promise.all([db.list('parts'), loadCosts()]);
      if (isAdmin()) {
        // migrasi data lama: pindahkan hargaBeli dari dokumen parts ke partCosts
        for (const p of rows.filter((x) => x.hargaBeli !== undefined)) {
          if (costs[p.id] === undefined) { await db.set('partCosts', p.id, { hargaBeli: Number(p.hargaBeli) || 0 }); costs[p.id] = Number(p.hargaBeli) || 0; }
          await db.unset('parts', p.id, ['hargaBeli']).catch(() => {});
        }
        rows.forEach((p) => (p.hargaBeli = costs[p.id] ?? 0));
      } else rows.forEach((p) => delete p.hargaBeli);
      return rows;
    },
    save: async (d, row) => {
      const { hargaBeli, ...rest } = d;
      let id = row?.id;
      if (row) await db.update('parts', id, rest); else id = await db.add('parts', rest);
      await db.set('partCosts', id, { hargaBeli: Number(hargaBeli) || 0 });
      return id;
    },
    afterRemove: (row) => db.remove('partCosts', row.id).catch(() => {}),
    searchKeys: ['nama', 'kode', 'kategori'],
    tools: `<label class="check"><input type="checkbox" id="lowOnly" data-redraw> Stok menipis saja</label>`,
    filter: (p) => !$('#lowOnly')?.checked || isLow(p),
    fields: [
      { name: 'kode', label: 'Kode / SKU', placeholder: 'OLI-MPX2' },
      { name: 'kategori', label: 'Kategori', type: 'select', options: ['Oli', 'Busi', 'Rem', 'CVT', 'Ban', 'Filter', 'Kelistrikan', 'Mesin', 'Body', 'Aksesoris', 'Lainnya'] },
      { name: 'nama', label: 'Nama sparepart', required: true, full: true },
      { name: 'hargaBeli', label: 'Harga beli / modal (Rp)', type: 'number', step: 500 },
      { name: 'hargaJual', label: 'Harga jual (Rp)', type: 'number', step: 500, required: true },
      { name: 'stok', label: 'Stok saat ini', type: 'number', min: -9999 },
      { name: 'stokMin', label: 'Stok minimum (peringatan)', type: 'number', default: 2 },
      { name: 'satuan', label: 'Satuan', default: 'pcs', placeholder: 'pcs / btl / set' },
      { name: 'lokasi', label: 'Lokasi rak', placeholder: 'Rak A-2' },
    ],
    columns: [
      { label: 'Sparepart', render: (p) => `<b>${esc(p.nama)}</b><div class="muted small">${esc(p.kode || '')}${p.lokasi ? ' · ' + esc(p.lokasi) : ''}</div>` },
      { label: 'Kategori', render: (p) => `<span class="tag">${esc(p.kategori || '-')}</span>` },
      { label: 'Stok', cls: 'r', render: (p) => `<span class="${isLow(p) ? 'low' : ''}">${num(p.stok)} ${esc(p.satuan || '')}</span>${isLow(p) ? `<div class="small low">min ${num(p.stokMin)}</div>` : ''}` },
      { label: 'Modal', cls: 'r', adminOnly: true, render: (p) => rp(p.hargaBeli) },
      { label: 'Harga jual', cls: 'r', render: (p) => `<b>${rp(p.hargaJual)}</b>` },
    ],
    actions: [{ key: 'restock', label: 'Stok', icon: 'plus', run: (p, draw) => restockModal({ col: 'parts', row: p, unitLabel: 'bengkel', onDone: draw }) }],
  });
}

function pageJasa() {
  return crudPage({
    col: 'services', title: 'Daftar Jasa', newLabel: 'Jasa',
    searchKeys: ['nama', 'kategori'],
    fields: [
      { name: 'nama', label: 'Nama jasa', required: true, full: true },
      { name: 'kategori', label: 'Kategori', type: 'select', options: ['Servis Berkala', 'Mesin', 'CVT', 'Rem', 'Kelistrikan', 'Ban', 'Body', 'Lainnya'] },
      { name: 'harga', label: 'Harga (Rp)', type: 'number', step: 500, required: true },
      { name: 'estimasiMenit', label: 'Estimasi waktu (menit)', type: 'number', step: 5 },
    ],
    columns: [
      { label: 'Jasa', render: (j) => `<b>${esc(j.nama)}</b>` },
      { label: 'Kategori', render: (j) => `<span class="tag">${esc(j.kategori || '-')}</span>` },
      { label: 'Estimasi', render: (j) => (j.estimasiMenit ? `${j.estimasiMenit} menit` : '-') },
      { label: 'Harga', cls: 'r', render: (j) => `<b>${rp(j.harga)}</b>` },
    ],
  });
}

function pageMechanics() {
  return crudPage({
    col: 'mechanics', title: 'Tim Lapangan', newLabel: 'Anggota Tim',
    header: `<p class="muted small">Mekanik (bengkel), pencuci (doorsmeer), dan barista (coffee shop). Komisi layanan dihitung dari jasa servis / paket cuci / menu yang ditangani.</p>`,
    tools: `<select id="bf" data-redraw class="inline-select"><option value="">Semua bagian</option>${UNIT_KEYS.map((u) => `<option value="${u}">${UNITS[u].staff} · ${UNITS[u].label}</option>`).join('')}</select>`,
    filter: (m) => !$('#bf')?.value || bagianOf(m) === $('#bf').value,
    load: async () => {
      const [rows, pay] = await Promise.all([db.list('mechanics'), loadPayroll()]);
      rows.forEach((m) => { if (isAdmin()) m.gajiPokok = pay[payKeyMek(m.id)] ?? Number(m.gajiPokok) ?? 0; else delete m.gajiPokok; });
      return rows;
    },
    save: async (d, row) => {
      const { gajiPokok, ...rest } = d;
      let id = row?.id;
      if (row) await db.update('mechanics', id, rest); else id = await db.add('mechanics', rest);
      await db.set('payroll', payKeyMek(id), { gajiPokok: Number(gajiPokok) || 0, nama: d.nama, peran: UNITS[d.bagian]?.staff || 'Mekanik' });
      return id;
    },
    searchKeys: ['nama', 'spesialis', 'hp'],
    fields: [
      { name: 'nama', label: 'Nama', required: true, full: true },
      { name: 'bagian', label: 'Bagian', type: 'select', options: UNIT_KEYS.map((u) => [u, `${UNITS[u].staff} — ${UNITS[u].label}`]) },
      { name: 'hp', label: 'No. HP', type: 'tel' },
      { name: 'spesialis', label: 'Keahlian', placeholder: 'Mesin / cuci mobil / barista…' },
      { name: 'komisiJasa', label: 'Komisi layanan (%)', type: 'number', step: 0.5, default: 30, attrs: 'max="100"', help: 'Dari nilai jasa servis / paket cuci / menu yang ditangani' },
      { name: 'komisiPart', label: 'Komisi dari sparepart (%)', type: 'number', step: 0.5, default: 0, attrs: 'max="100"', help: 'Isi 0 jika tidak ada' },
      { name: 'gajiPokok', label: 'Gaji pokok per bulan (Rp)', type: 'number', step: 50000, default: 0 },
      { name: 'aktif', label: 'Aktif (bisa dipilih di transaksi)', type: 'checkbox', default: true, full: true },
    ],
    actions: [{
      key: 'login', label: 'Login', icon: 'shield',
      run: (m, draw) => {
        if (m.loginUid) {
          return modal({
            title: 'Login — ' + m.nama, submit: 'Cabut akses login', danger: true,
            body: `<p>Akun <b>${esc(m.loginEmail || '')}</b> aktif. ${esc(UNITS[bagianOf(m)].staff)} dapat melihat pekerjaan, performa, gaji & komisinya sendiri.</p><p class="muted small">Mencabut akses langsung memblokir akun ini membaca data. Untuk mengganti kata sandi, gunakan "Lupa kata sandi" di halaman login.</p>`,
            onSubmit: async () => {
              await db.remove('staff', m.loginUid).catch(() => {});
              await db.update('mechanics', m.id, { loginUid: '', loginEmail: '' });
              audit('Cabut login mekanik', m.nama, m.loginEmail || '');
              m.loginUid = ''; m.loginEmail = ''; draw(); toast('Akses login dicabut');
            },
          });
        }
        modal({
          title: 'Buat Login — ' + m.nama, submit: 'Buat login',
          body: `<p class="muted small">${esc(UNITS[bagianOf(m)].staff)} masuk lewat halaman depan memakai email & kata sandi ini, lalu hanya melihat pekerjaan & penghasilannya sendiri.</p>` + fieldsHTML([
            { name: 'email', label: 'Email login', type: 'email', required: true, full: true },
            { name: 'password', label: 'Kata sandi awal (min. 6 karakter)', required: true, full: true, attrs: 'minlength="6" autocomplete="new-password"' },
          ]),
          onSubmit: async (d) => {
            try {
              const uid = await db.createUser(d.email, d.password);
              await db.set('staff', uid, { nama: m.nama, email: d.email, role: 'mekanik', mechanicId: m.id, bagian: bagianOf(m) });
              await db.update('mechanics', m.id, { loginUid: uid, loginEmail: d.email });
              m.loginUid = uid; m.loginEmail = d.email; draw();
              audit('Buat login mekanik', m.nama, d.email);
              toast('Login mekanik dibuat: ' + d.email);
            } catch (err) {
              if (/email-already-in-use/.test(err.code || err.message)) { toast('Email sudah dipakai akun lain.', 'err'); return false; }
              throw err;
            }
          },
        });
      },
    }],
    columns: [
      { label: 'Nama', render: (m) => `<b>${esc(m.nama)}</b>` },
      { label: 'Bagian', render: (m) => unitBadge(bagianOf(m)) + `<div class="muted small">${esc(UNITS[bagianOf(m)].staff)}</div>` },
      { label: 'Keahlian', render: (m) => esc(m.spesialis || '-') },
      { label: 'No. HP', render: (m) => esc(m.hp || '-') },
      { label: 'Komisi', adminOnly: true, render: (m) => `<b>${num(m.komisiJasa)}%</b> layanan${Number(m.komisiPart) ? ` · <b>${num(m.komisiPart)}%</b> part` : ''}` },
      { label: 'Gaji pokok', adminOnly: true, cls: 'r', render: (m) => rp(m.gajiPokok) },
      { label: 'Login', adminOnly: true, render: (m) => (m.loginUid ? `<span class="chip s-selesai">Aktif</span><div class="muted small">${esc(m.loginEmail || '')}</div>` : '<span class="muted small">Belum ada</span>') },
      { label: 'Status', render: (m) => (m.aktif !== false ? '<span class="chip s-selesai">Aktif</span>' : '<span class="chip s-lunas">Nonaktif</span>') },
    ],
  });
}


/* =========================================================
   COFFEE SHOP — layar pesan cepat (POS) & papan barista
   Pesanan kopi = transaksi unit "kopi". Status bayar: antri (belum bayar) → lunas.
   Status barista terpisah (saji): baru → dibuat → disajikan, jadi pelanggan
   boleh bayar di depan atau belakangan (digabung dengan tagihan cuci/servis).
   ========================================================= */
async function pageKopi() {
  setTitle('Pesan Kopi', `<button class="btn" id="avBtn">${icon('check')}<span>Ketersediaan</span></button><a class="btn" href="#kopi-pesanan">${icon('receipt')}<span>Daftar Pesanan</span></a><a class="btn" href="#barista">${icon('clock')}<span>Barista</span></a>`);
  const [menus, open] = await Promise.all([db.list('menu'), db.find('orders', [['status', 'in', ['antri']]])]);
  const pre = S.prefill || {}; S.prefill = null;
  const list = menus.sort((a, b) => String(a.kategori).localeCompare(String(b.kategori)) || a.nama.localeCompare(b.nama));
  const openKopi = open.filter((o) => unitOf(o) === 'kopi').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const cats = [...new Set(list.map((m) => m.kategori || 'Lainnya'))];
  const cart = new Map(); // kunci (menu + opsi) → { m, qty, note, opt, add }
  const qtyOf = (mid) => sum([...cart.values()].filter((l) => l.m.id === mid), (l) => l.qty);
  let cat = 'semua';
  view.innerHTML = `
  <div class="pos">
    <div class="pos-menu">
      <div class="toolbar wrap"><div class="seg" id="cats"><button data-c="semua" class="on">Semua</button>${cats.map((c) => `<button data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>
        <div class="search">${icon('search')}<input id="mq" type="search" placeholder="Cari menu…"></div></div>
      <div class="menu-grid" id="grid"></div>
      ${!list.length ? `<div class="card">${empty('Belum ada menu.')}${isAdmin() ? '<div class="btn-row"><a class="btn primary" href="#menu">Tambah menu</a></div>' : ''}</div>` : ''}
    </div>
    <aside class="pos-cart card" id="cartBox">
      <h2>Pesanan</h2>
      <div class="grid-form">
        <label class="field full"><span>Masukkan ke</span><select id="target"><option value="">Pesanan baru</option>
          ${openKopi.map((o) => `<option value="${o.id}">${esc(o.no)} · ${esc(o.customerNama || 'Tamu')}${o.meja ? ' · meja ' + esc(o.meja) : ''} (${rp(o.total)})</option>`).join('')}</select></label>
        <label class="field"><span>Nama pemesan</span><input id="cNama" placeholder="Tamu" value="${esc(pre.nama || '')}"></label>
        <label class="field"><span>Meja / lokasi</span><input id="cMeja" placeholder="4 / Ruang tunggu"></label>
        <label class="field full"><span>Tipe pesanan</span><select id="cTipe"><option>Dine-in</option><option>Take away</option><option>Ojek online</option></select></label>
        <label class="field full"><span>No. WhatsApp (opsional)</span><input id="cHp" type="tel" placeholder="08xxxxxxxxxx" value="${esc(pre.hp || '')}"></label>
      </div>
      ${pre.nama ? `<div class="hint ok">Untuk pelanggan <b>${esc(pre.nama)}</b> — tagihan bisa digabung di Kasir.</div>` : ''}
      <div id="lines"></div>
      <div class="pay-total"><span id="cCount">0 item</span><strong id="cTot">Rp 0</strong></div>
      <div class="btn-col">
        <button class="btn primary block lg" id="kSend">${icon('clock')}Kirim ke barista (bayar nanti)</button>
        <button class="btn block" id="kPay">${icon('cash')}Kirim & bayar sekarang</button>
      </div>
      <p class="muted small">"Bayar nanti" cocok untuk pelanggan yang menunggu cuci/servis — tagihannya digabung di menu <a href="#kasir">Kasir</a>.</p>
    </aside>
  </div>
  <div class="kasir-bar" id="posBar" hidden></div>`;

  const drawGrid = () => {
    const q = $('#mq').value.trim().toLowerCase();
    const xs = list.filter((m) => (cat === 'semua' || (m.kategori || 'Lainnya') === cat) && (!q || m.nama.toLowerCase().includes(q)));
    $('#grid').innerHTML = xs.map((m) => `<button type="button" class="menu-card ${m.aktif === false ? 'off' : ''} ${qtyOf(m.id) ? 'in' : ''}" data-m="${m.id}" ${m.aktif === false ? 'disabled' : ''}>
      <span class="mc-cat">${esc(m.kategori || '')}${m.opsi ? ' · varian' : ''}</span><b>${esc(m.nama)}</b><span class="mc-price">${m.aktif === false ? 'Habis' : rp(m.harga)}</span>${qtyOf(m.id) ? `<i class="mc-qty">${qtyOf(m.id)}</i>` : ''}</button>`).join('') || (list.length ? '<p class="muted small">Menu tidak ditemukan.</p>' : '');
  };
  const drawCart = () => {
    const lines = [...cart.values()];
    $('#lines').innerHTML = lines.length ? `<ul class="cart-lines">${lines.map((l) => `<li><div><b>${esc(l.m.nama)}</b>${l.opt ? `<small class="opt">${esc(l.opt)}</small>` : ''}<input class="inp-note" data-note="${esc(l.key)}" value="${esc(l.note)}" placeholder="catatan (less sugar…)"></div>
      <div class="qty"><button type="button" class="icon-btn" data-dec="${esc(l.key)}">−</button><span>${l.qty}</span><button type="button" class="icon-btn" data-inc="${esc(l.key)}">+</button></div><b class="r">${rp(l.qty * (l.m.harga + l.add))}</b></li>`).join('')}</ul>`
      : '<p class="muted small">Ketuk menu di kiri untuk menambahkan.</p>';
    const n = sum(lines, (l) => l.qty), tot = sum(lines, (l) => l.qty * (l.m.harga + l.add));
    $('#cCount').textContent = `${n} item`; $('#cTot').textContent = rp(tot);
    $('#posBar').hidden = !n;
    $('#posBar').innerHTML = n ? `<span><b>${n}</b> item · <b>${rp(tot)}</b></span><button class="btn primary" id="toCart">Lihat pesanan</button>` : '';
    $('#toCart') && ($('#toCart').onclick = () => $('#cartBox').scrollIntoView({ behavior: 'smooth' }));
    drawGrid();
  };
  $('#cats').onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; cat = b.dataset.c; $$('#cats button').forEach((x) => x.classList.toggle('on', x === b)); drawGrid(); };
  $('#mq').oninput = drawGrid;
  $('#grid').onclick = async (e) => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    const m = list.find((x) => x.id === b.dataset.m);
    const op = m.opsi ? await pickOpsi(m) : { label: '', add: 0 };
    if (!op) return;
    const key = m.id + '|' + op.label;
    const l = cart.get(key) || { key, m, qty: 0, note: '', opt: op.label, add: op.add }; l.qty++; cart.set(key, l); drawCart();
  };
  $('#avBtn').onclick = () => menuAvailability(() => pageKopi());
  $('#lines').onclick = (e) => {
    const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]');
    if (inc) cart.get(inc.dataset.inc).qty++;
    if (dec) { const l = cart.get(dec.dataset.dec); if (--l.qty <= 0) cart.delete(dec.dataset.dec); }
    if (inc || dec) drawCart();
  };
  $('#lines').oninput = (e) => { const i = e.target.closest('[data-note]'); if (i) cart.get(i.dataset.note).note = i.value; };
  $('#target').onchange = () => {
    const o = openKopi.find((x) => x.id === $('#target').value);
    $('#cNama').disabled = $('#cMeja').disabled = $('#cHp').disabled = !!o;
    if (o) { $('#cNama').value = o.customerNama || ''; $('#cMeja').value = o.meja || ''; $('#cHp').value = o.hp || ''; }
  };
  const submit = async (payNow, btn) => {
    if (!cart.size) { toast('Pilih menu dulu', 'err'); return; }
    if (payNow && !kasReady()) return;
    btn.disabled = true;
    try {
      const items = [...cart.values()].map((l) => ({ uid: newUid(), type: 'menu', refId: l.m.id, nama: l.m.nama + ([l.opt, l.note.trim()].filter(Boolean).length ? ` (${[l.opt, l.note.trim()].filter(Boolean).join('; ')})` : ''), qty: l.qty, harga: (Number(l.m.harga) || 0) + (l.add || 0) }));
      let o, id = $('#target').value;
      if (id) {
        o = await db.get('orders', id); o.id = id;
        o.items = [...(o.items || []), ...items];
        o.total = calcTotal(o);
        await db.update('orders', id, { items: o.items, total: o.total, saji: 'baru' });
        o.saji = 'baru';
        syncTrack(o);
        audit('Tambah pesanan kopi', orderLabel(o), items.map((i) => `${i.nama} x${i.qty}`).join(', '));
      } else {
        const hp = $('#cHp').value.trim();
        const cust = pre.customerId ? { id: pre.customerId } : hp ? await findCustomerByHp(hp).catch(() => null) : null;
        o = {
          unit: 'kopi', no: genNo('KP'), status: 'antri', customerId: cust?.id || '', customerNama: $('#cNama').value.trim() || cust?.nama || 'Tamu', hp,
          meja: $('#cMeja').value.trim(), tipe: $('#cTipe').value, trackId: genToken(14), vehicleId: '', nopol: '', kendaraan: '', items, diskon: 0, total: sum(items, (i) => i.qty * i.harga), stokDipotong: false,
          mechanicId: '', mechanicNama: '', saji: 'baru', sajiUids: [], dibuatOleh: S.staff?.nama || S.user.email, ...orderKeys({ status: 'antri', createdAt: nowISO() }),
        };
        const bar = (await db.list('mechanics')).filter((m) => bagianOf(m) === 'kopi' && m.aktif !== false);
        if (bar.length === 1) { o.mechanicId = bar[0].id; o.mechanicNama = bar[0].nama; }
        o.id = await db.add('orders', o);
        o.createdAt = nowISO();
        syncTrack(o);
        audit('Pesanan kopi baru', orderLabel(o), items.map((i) => `${i.nama} x${i.qty}`).join(', '));
      }
      cart.clear(); refreshBadges();
      if (payNow) { await payOrders([o], { after: () => {} }); pageKopi(); }
      else { toast(`Pesanan ${o.no} dikirim ke barista`); pageKopi(); }
    } catch (e) { toast(e.message, 'err'); btn.disabled = false; }
  };
  $('#kSend').onclick = (e) => submit(false, e.currentTarget);
  $('#kPay').onclick = (e) => submit(true, e.currentTarget);
  drawCart();
}

async function pageBarista() {
  setTitle('Papan Barista', `<span class="live"><i></i>Live</span><a class="btn" href="#kopi">${icon('plus')}<span>Pesan</span></a>`);
  view.innerHTML = `<div class="barista" id="board"><div class="loading"><div class="spinner"></div></div></div>`;
  let known = null;
  const card = (o) => {
    const done = new Set(o.sajiUids || []);
    return `<article class="card bar-card ${o.saji}">
      <div class="bc-head"><b>${esc(o.meja ? 'Meja ' + o.meja : o.customerNama || 'Tamu')}</b><span>${timeAgo(o.updatedAt || o.createdAt)}</span></div>
      <div class="muted small">${esc(o.no)} · ${esc(o.customerNama || 'Tamu')} · <b>${esc(o.tipe || 'Dine-in')}</b> · ${o.status === 'lunas' ? 'sudah bayar' : 'belum bayar'}</div>
      <ul class="bc-items">${(o.items || []).map((i) => `<li class="${done.has(i.uid) ? 'done' : 'new'}"><b>${num(i.qty)}×</b> ${esc(i.nama)}${done.size && !done.has(i.uid) ? ' <em>tambahan</em>' : ''}</li>`).join('')}</ul>
      ${o.catatan ? `<p class="small pre">${esc(o.catatan)}</p>` : ''}
      <div class="btn-row">${o.saji === 'baru' ? `<button class="btn primary" data-b="dibuat" data-id="${o.id}">${icon('play')}Mulai buat</button>` : `<button class="btn ok" data-b="disajikan" data-id="${o.id}">${icon('check')}Sajikan</button>`}
        <button class="btn ghost sm" data-tk="${o.id}">${icon('printer')}Tiket</button><a class="btn ghost sm" href="#order/${o.id}">Detail</a></div>
    </article>`;
  };
  S.unsub = db.watchQ('orders', [['saji', 'in', ['baru', 'dibuat']]], (rows) => {
    rows = rows.filter((o) => o.status !== 'batal').sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
    if (known && rows.some((o) => !known.has(o.id + o.saji) && o.saji === 'baru')) { beep(); toast('☕ Pesanan baru masuk'); }
    known = new Set(rows.map((o) => o.id + o.saji));
    setBadge('barista', rows.length);
    const col = (k, title) => { const xs = rows.filter((o) => o.saji === k); return `<section class="bar-col"><h3>${title} <span>${xs.length}</span></h3>${xs.map(card).join('') || '<p class="muted small">Kosong.</p>'}</section>`; };
    $('#board') && ($('#board').innerHTML = col('baru', 'Pesanan baru') + col('dibuat', 'Sedang dibuat'));
  }, (e) => { $('#board').innerHTML = errHTML(e); });
  $('#board').onclick = async (e) => {
    const tk = e.target.closest('[data-tk]');
    if (tk) { const o = await db.get('orders', tk.dataset.tk); if (o) printTicket({ ...o, id: tk.dataset.tk }); return; }
    const b = e.target.closest('[data-b]'); if (!b) return;
    b.disabled = true;
    try {
      const o = await db.get('orders', b.dataset.id);
      const patch = b.dataset.b === 'disajikan' ? { saji: 'disajikan', sajiUids: (o.items || []).map((i) => i.uid), disajikanAt: nowISO() } : { saji: 'dibuat' };
      await db.update('orders', b.dataset.id, patch);
      syncTrack({ ...o, ...patch, id: b.dataset.id });
      if (b.dataset.b === 'disajikan') audit('Pesanan disajikan', `${o.no}${o.meja ? ' · meja ' + o.meja : ''}`);
    } catch (err) { toast(err.message, 'err'); b.disabled = false; }
  };
}

/* =========================================================
   RIWAYAT KENDARAAN — tracking cuci, ganti oli & servis per no. polisi
   Ringkasan terakhir disimpan di dokumen kendaraan (cuciTerakhir, oliTerakhir,
   oliKm, kunjunganTerakhir) agar daftar kendaraan cepat dibuka; riwayat
   lengkap diambil dari transaksi (orders) kendaraan tersebut.
   ========================================================= */
const OLI_RE = /\boli\b|\boil\b|yamalube|helix|castrol|motul|enduro|fastron|mpx|pelumas/i;
const isOli = (i, cat = {}) => (i.type === 'jasa' || i.type === 'part') && (OLI_RE.test(i.nama || '') || cat[i.refId] === 'Oli');
const visitAt = (o) => o.paidAt || o.selesaiAt || o.createdAt || '';
const daysSince = (iso) => (iso ? Math.floor((Date.now() - new Date(iso)) / 864e5) : null);
const agoTxt = (iso) => { const d = daysSince(iso); return d === null ? '' : d <= 0 ? 'hari ini' : d === 1 ? 'kemarin' : d < 31 ? `${d} hari lalu` : d < 365 ? `${Math.round(d / 30)} bulan lalu` : `${(d / 365).toFixed(1).replace('.', ',')} tahun lalu`; };
// Data ringkas yang disimpan ke kendaraan saat transaksi lunas
function vehVisitPatch(o, cat = {}) {
  const at = o.paidAt || nowISO(), u = unitOf(o), p = { kunjunganTerakhir: at };
  if (u === 'cuci') Object.assign(p, { cuciTerakhir: at, cuciKet: (o.items || []).map((i) => i.nama).join(', ').slice(0, 120) });
  const oli = (o.items || []).filter((i) => isOli(i, cat));
  if (u === 'bengkel' && oli.length) Object.assign(p, { oliTerakhir: at, oliKm: Number(o.km) || 0, oliKet: oli.map((i) => i.nama).join(', ').slice(0, 120) });
  if (Number(o.km)) p.kmTerakhir = Number(o.km);
  return p;
}
async function partCats() {
  try { return Object.fromEntries((await db.list('parts')).map((x) => [x.id, x.kategori || ''])); } catch { return {}; }
}
// Semua transaksi cuci & bengkel milik kendaraan (berdasarkan ID kendaraan + no. polisi, termasuk pelat lama)
async function loadVehHistory(v) {
  const plates = [v.nopol, ...(v.nopolLama || [])].filter(Boolean);
  const [a, cat, ...bs] = await Promise.all([db.find('orders', [['vehicleId', '==', v.id]]), partCats(), ...plates.map((x) => findOrdersByPlate(x).catch(() => []))]);
  const m = new Map([...a, ...bs.flat()].map((o) => [o.id, o]));
  const orders = [...m.values()].filter((o) => unitOf(o) !== 'kopi' && !isJual(o) && o.status !== 'batal').sort((x, y) => visitAt(y).localeCompare(visitAt(x)));
  return { orders, cat };
}
function vehStats(orders, cat) {
  const lunas = orders.filter((o) => o.status === 'lunas');
  const cuci = lunas.filter((o) => unitOf(o) === 'cuci'), servis = lunas.filter((o) => unitOf(o) === 'bengkel');
  const oli = servis.filter((o) => (o.items || []).some((i) => isOli(i, cat)));
  const span = cuci.length >= 2 ? (new Date(visitAt(cuci[0])) - new Date(visitAt(cuci[cuci.length - 1]))) / 864e5 / (cuci.length - 1) : 0;
  const kmMax = Math.max(0, ...orders.map((o) => Number(o.km) || 0));
  return { lunas, cuci, servis, oli, lastCuci: cuci[0], lastServis: servis[0], lastOli: oli[0], avgCuci: Math.round(span), kmMax, total: sum(lunas, (o) => o.total) };
}
function vehTimelineHTML(orders, cat, { limit = 0, skip = '' } = {}) {
  const xs = orders.filter((o) => o.id !== skip);
  const list = limit ? xs.slice(0, limit) : xs;
  if (!list.length) return '<p class="muted small">Belum ada riwayat cuci atau servis.</p>';
  return `<ol class="vh-tl">${list.map((o) => {
    const u = unitOf(o), oliIt = (o.items || []).filter((i) => isOli(i, cat));
    return `<li class="vh-it u-${u}">
      <a href="#order/${o.id}" class="vh-card">
        <div class="vh-top"><b>${fmtDate(visitAt(o))}</b><span class="muted small">${agoTxt(visitAt(o))}</span>${unitBadge(u)}${oliIt.length ? '<span class="oli-tag">GANTI OLI</span>' : ''}${o.status !== 'lunas' ? chipO(o) : ''}</div>
        <div class="vh-items">${(o.items || []).map((i) => `<span class="${isOli(i, cat) ? 'oli' : ''}">${esc(i.nama)}${i.qty > 1 ? ' ×' + num(i.qty) : ''}</span>`).join('') || `<span>${esc(o.keluhan || '-')}</span>`}</div>
        <div class="vh-meta muted small">${esc(o.no)}${u === 'bengkel' && o.km ? ` · <b>${num(o.km)} km</b>` : ''}${o.mechanicNama ? ` · ${esc(o.mechanicNama)}` : ''}${o.keluhan && u === 'bengkel' ? ` · ${esc(o.keluhan)}` : ''}<span class="vh-amt">${rp(o.total)}</span></div>
      </a></li>`;
  }).join('')}</ol>${limit && xs.length > limit ? `<p class="muted small">+${xs.length - limit} kunjungan lainnya</p>` : ''}`;
}
// Ringkasan singkat untuk form Cuci Baru / Servis Baru
function vehHistBrief(v, st) {
  const parts = [`${st.cuci.length}× cuci`, `${st.servis.length}× servis`];
  const l = [];
  if (st.lastCuci) l.push(`Cuci terakhir <b>${fmtDate(visitAt(st.lastCuci))}</b> (${agoTxt(visitAt(st.lastCuci))}) — ${esc((st.lastCuci.items || []).map((i) => i.nama).join(', '))}`);
  if (st.lastOli) l.push(`Ganti oli terakhir <b>${fmtDate(visitAt(st.lastOli))}</b>${st.lastOli.km ? ` di <b>${num(st.lastOli.km)} km</b>` : ''} (${agoTxt(visitAt(st.lastOli))})`);
  else if (st.servis.length) l.push('Belum ada catatan ganti oli');
  if (st.lastServis && st.lastServis !== st.lastOli) l.push(`Servis terakhir ${fmtDate(visitAt(st.lastServis))} — ${esc(st.lastServis.keluhan || '')}`);
  return `${parts.join(' · ')}${l.length ? '<br>' + l.join('<br>') : ''}<br><button type="button" class="btn sm" data-vhist="${v.id}">${icon('history')}Lihat riwayat lengkap</button>`;
}
async function vehHistModal(vid) {
  const v = await db.get('vehicles', vid); if (!v) return toast('Kendaraan tidak ditemukan', 'err');
  v.id = vid;
  const { orders, cat } = await loadVehHistory(v);
  const st = vehStats(orders, cat);
  modal({
    title: `Riwayat ${v.nopol}`, hideSubmit: true, wide: true,
    body: `<div class="vh-sum">${vehSumCards(st)}</div>${vehTimelineHTML(orders, cat)}<div class="btn-row"><a class="btn sm" href="#kendaraan/${vid}" target="_blank" rel="noopener">${icon('car')}Buka halaman kendaraan</a></div>`,
  });
}
function vehSumCards(st) {
  const c = (t, v, sub) => `<div class="vh-box"><span>${t}</span><b>${v}</b><small>${sub || '&nbsp;'}</small></div>`;
  return c('Cuci', `${st.cuci.length}×`, st.lastCuci ? `terakhir ${agoTxt(visitAt(st.lastCuci))}${st.avgCuci ? ` · tiap ±${st.avgCuci} hari` : ''}` : 'belum pernah')
    + c('Ganti oli terakhir', st.lastOli ? fmtDate(visitAt(st.lastOli)) : '—', st.lastOli ? `${st.lastOli.km ? num(st.lastOli.km) + ' km · ' : ''}${agoTxt(visitAt(st.lastOli))}` : 'belum ada catatan')
    + c('Servis', `${st.servis.length}×`, st.lastServis ? `terakhir ${agoTxt(visitAt(st.lastServis))}` : 'belum pernah')
    + c('Km terakhir', st.kmMax ? num(st.kmMax) : '—', `total belanja ${rp(st.total)}`);
}
// Klik tombol "Lihat riwayat lengkap" di mana saja
document.addEventListener('click', (e) => { const b = e.target.closest('[data-vhist]'); if (b) { e.preventDefault(); vehHistModal(b.dataset.vhist); } });

async function pageVehicles() {
  setTitle('Riwayat Kendaraan', `<a class="btn" href="#cuci-baru">${icon('drop')}<span>Cuci Baru</span></a><a class="btn" href="#servis-baru">${icon('wrench')}<span>Servis Baru</span></a>`);
  const [vs, cs] = await Promise.all([db.list('vehicles'), db.list('customers')]);
  const cm = Object.fromEntries(cs.map((c) => [c.id, c]));
  let jf = '', sort = 'baru';
  view.innerHTML = `
    <div class="toolbar wrap">
      <div class="search">${icon('search')}<input id="q" type="search" placeholder="Cari no. polisi, pemilik, merk…" value="${esc(S.vehQ || '')}"></div>
      <div class="seg" id="jf"><button data-j="" class="on">Semua</button>${JENIS_KEND.map(([v, l]) => `<button data-j="${v}">${l}</button>`).join('')}</div>
      <select id="sort" class="inline-select"><option value="baru">Kunjungan terbaru</option><option value="oli">Ganti oli paling lama</option><option value="cuci">Cuci paling lama</option><option value="nopol">No. polisi A–Z</option></select>
    </div>
    <p class="muted small">Ketuk kendaraan untuk melihat seluruh riwayat cuci, ganti oli, dan servisnya.</p>
    <div class="card flush" id="list"></div>`;
  const far = '9999';
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase(), qp = normPlate(q);
    S.vehQ = $('#q').value;
    const rows = vs.filter((v) => !jf || (v.jenis || 'motor') === jf)
      .filter((v) => !q || (qp.length >= 2 && [v.nopol, ...(v.nopolLama || [])].some((x) => normPlate(x).includes(qp))) || [v.merk, v.tipe, cm[v.customerId]?.nama, cm[v.customerId]?.hp].some((x) => String(x || '').toLowerCase().includes(q)))
      .sort((a, b) => sort === 'nopol' ? String(a.nopol).localeCompare(String(b.nopol))
        : sort === 'oli' ? (a.oliTerakhir || (a.jenis === 'mobil' || a.servisTerakhir ? '' : far)).localeCompare(b.oliTerakhir || (b.jenis === 'mobil' || b.servisTerakhir ? '' : far))
        : sort === 'cuci' ? (a.cuciTerakhir || far).localeCompare(b.cuciTerakhir || far)
        : (b.kunjunganTerakhir || b.servisTerakhir || b.cuciTerakhir || '').localeCompare(a.kunjunganTerakhir || a.servisTerakhir || a.cuciTerakhir || ''));
    $('#list').innerHTML = rows.length ? table([
      { label: 'Kendaraan', render: (v) => `${plate(v.nopol)}<div class="small">${esc([jenisLabel(v.jenis || 'motor'), `${v.merk || ''} ${v.tipe || ''}`.trim(), v.warna].filter(Boolean).join(' · '))}</div>` },
      { label: 'Pemilik', render: (v) => (cm[v.customerId] ? `<b>${esc(cm[v.customerId].nama)}</b><div class="muted small">${esc(cm[v.customerId].hp || '')}</div>` : '<span class="muted">-</span>') },
      { label: 'Cuci terakhir', render: (v) => (v.cuciTerakhir ? `${fmtDate(v.cuciTerakhir)}<div class="muted small">${agoTxt(v.cuciTerakhir)}</div>` : '<span class="muted">—</span>') },
      { label: 'Ganti oli terakhir', render: (v) => (v.oliTerakhir ? `${fmtDate(v.oliTerakhir)}<div class="small ${daysSince(v.oliTerakhir) > ingatHari() ? 'neg' : 'muted'}">${v.oliKm ? num(v.oliKm) + ' km · ' : ''}${agoTxt(v.oliTerakhir)}</div>` : '<span class="muted">—</span>') },
      { label: 'Kunjungan terakhir', render: (v) => { const t = v.kunjunganTerakhir || v.servisTerakhir || v.cuciTerakhir; return t ? `${fmtDate(t)}<div class="muted small">${agoTxt(t)}</div>` : '<span class="muted">—</span>'; } },
    ], rows, { rowHref: (v) => `#kendaraan/${v.id}` }) : empty(q ? 'Kendaraan tidak ditemukan.' : 'Belum ada kendaraan terdaftar.');
  };
  $('#q').oninput = draw;
  $('#jf').onclick = (e) => { const b = e.target.closest('[data-j]'); if (!b) return; jf = b.dataset.j; $$('#jf button').forEach((x) => x.classList.toggle('on', x === b)); draw(); };
  $('#sort').onchange = (e) => { sort = e.target.value; draw(); };
  draw();
}

async function pageVehicle(id) {
  setTitle('Riwayat Kendaraan', `<a class="btn ghost" href="#kendaraan">${icon('back')}<span>Kembali</span></a>`);
  markNav('kendaraan');
  const v = await db.get('vehicles', id);
  if (!v) { view.innerHTML = empty('Kendaraan tidak ditemukan.'); return; }
  v.id = id;
  const [c, { orders, cat }] = await Promise.all([v.customerId ? db.get('customers', v.customerId).catch(() => null) : null, loadVehHistory(v)]);
  const st = vehStats(orders, cat);
  setTitle(v.nopol, `<a class="btn ghost" href="#kendaraan">${icon('back')}<span>Kembali</span></a><button class="btn" data-new="cuci">${icon('drop')}<span>Cuci</span></button><button class="btn primary" data-new="servis">${icon('wrench')}<span>Servis</span></button>`);
  let tf = 'semua';
  const oliDue = st.lastOli && daysSince(visitAt(st.lastOli)) > ingatHari();
  view.innerHTML = `
    <section class="card">
      <div class="wo-head"><div class="wo-id">${plate(v.nopol)}<div><div class="big">${esc(`${v.merk || ''} ${v.tipe || ''}`.trim() || jenisLabel(v.jenis) || '-')}</div>
        <div class="muted small">${esc([jenisLabel(v.jenis || 'motor'), v.tahun, v.warna, v.noMesin ? 'No. mesin ' + v.noMesin : ''].filter(Boolean).join(' · '))}${v.nopolLama?.length ? ' · pelat lama ' + v.nopolLama.map(esc).join(', ') : ''}</div></div></div>
        ${c ? `<div class="vh-owner"><a href="#pelanggan/${c.id}"><b>${esc(c.nama)}</b></a>${c.hp ? `<a class="btn sm wa" target="_blank" rel="noopener" href="${waLink(c.hp)}">${icon('chat')}${esc(c.hp)}</a>` : ''}</div>` : ''}</div>
      <div class="vh-sum">${vehSumCards(st)}</div>
      ${oliDue ? `<div class="hint warn">${icon('bell')} Ganti oli terakhir sudah ${agoTxt(visitAt(st.lastOli))} — sudah waktunya ganti oli lagi.</div>` : ''}
      ${c?.hp ? `<div class="btn-row wrap"><button class="btn sm" id="waHist">${icon('chat')}Kirim ringkasan riwayat ke WhatsApp</button></div>` : ''}
    </section>
    <section class="card">
      <div class="card-head"><h2>Riwayat Kunjungan</h2><div class="seg" id="tf">${[['semua', 'Semua'], ['cuci', 'Cuci'], ['servis', 'Servis'], ['oli', 'Ganti oli']].map(([k, l], i) => `<button data-t="${k}" class="${i ? '' : 'on'}">${l}</button>`).join('')}</div></div>
      <div id="tl"></div>
    </section>`;
  const draw = () => {
    const xs = orders.filter((o) => tf === 'semua' || (tf === 'cuci' ? unitOf(o) === 'cuci' : tf === 'servis' ? unitOf(o) === 'bengkel' : (o.items || []).some((i) => isOli(i, cat))));
    $('#tl').innerHTML = vehTimelineHTML(xs, cat);
  };
  $('#tf').onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; tf = b.dataset.t; $$('#tf button').forEach((x) => x.classList.toggle('on', x === b)); draw(); };
  $$('[data-new]').forEach((b) => (b.onclick = () => {
    S.prefill = { nopol: v.nopol, nama: c?.nama || '', hp: c?.hp || '', kendaraan: `${v.merk || ''} ${v.tipe || ''}`.trim() };
    location.hash = b.dataset.new === 'cuci' ? '#cuci-baru' : '#servis-baru';
  }));
  $('#waHist') && ($('#waHist').onclick = () => {
    const ln = orders.filter((o) => o.status === 'lunas').slice(0, 6).map((o) => `• ${fmtDate(visitAt(o))} — ${UNITS[unitOf(o)].short}: ${(o.items || []).map((i) => i.nama).join(', ')}${o.km ? ` (${num(o.km)} km)` : ''}`);
    const msg = [`Halo ${c.nama}, berikut riwayat kendaraan ${v.nopol} di ${S.settings.nama}:`, '', ...ln, '',
      st.lastOli ? `Ganti oli terakhir: ${fmtDate(visitAt(st.lastOli))}${st.lastOli.km ? ` di ${num(st.lastOli.km)} km` : ''}.` : '',
      oliDue ? 'Sudah waktunya ganti oli lagi — silakan mampir, sambil ngopi ☕' : 'Terima kasih sudah mempercayakan kendaraan Anda kepada kami.'].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');
    window.open(waLink(c.hp, msg), '_blank', 'noopener');
  });
  draw();
}

/* =========================================================
   PROGRAM PELANGGAN — poin belanja (semua unit) & kartu cuci
   ========================================================= */
const progOn = () => S.settings.poinAktif !== false;
const poinDari = (n) => (progOn() ? Math.floor((Number(n) || 0) / Math.max(1000, Number(S.settings.poinPer) || 10000)) : 0);
const nilaiPoin = () => Math.max(1, Number(S.settings.nilaiPoin) || 200);
const kartuN = () => Math.max(2, Number(S.settings.kartuCuciN) || 10);
const garansiHari = () => Math.max(0, Number(S.settings.garansiHari) || 0);
// Kartu cuci: setiap (N-1) cuci berbayar → cuci ke-N gratis (paket utama termahal)
function kartuCuci(orders, skipId = '') {
  const xs = orders.filter((o) => unitOf(o) === 'cuci' && o.status === 'lunas' && o.id !== skipId).sort((a, b) => visitAt(a).localeCompare(visitAt(b)));
  let n = 0; for (const o of xs) n = Number(o.potonganKartu) > 0 ? 0 : n + 1;
  const need = kartuN() - 1;
  return { n: Math.min(n, need), need, gratis: n >= need };
}
const kartuHTML = (k) => `<div class="stamp-card"><div class="stamps">${Array.from({ length: k.need }, (_, i) => `<i class="${i < k.n ? 'on' : ''}">${icon('drop')}</i>`).join('')}<i class="free ${k.gratis ? 'on' : ''}">GRATIS</i></div>
  <small>${k.gratis ? '<b>Cuci kali ini GRATIS</b> (kartu cuci penuh)' : `${k.n}/${k.need} cuci — ${k.need - k.n} lagi dapat cuci gratis`}</small></div>`;
const garansiSampai = (o) => (garansiHari() && o.paidAt && unitOf(o) === 'bengkel' && !isJual(o) ? new Date(new Date(o.paidAt).getTime() + garansiHari() * 864e5).toISOString() : '');

/* =========================================================
   PELACAKAN STATUS ONLINE & LAYAR ANTREAN TV
   tracks/{token}  : status satu transaksi (dibuka pelanggan lewat link acak)
   board/live      : ringkasan antrean untuk layar TV (no. polisi disamarkan)
   ========================================================= */
const trackUrl = (t) => new URL('status.html?t=' + t, location.href).href;
const maskPlate = (p) => { const s = String(p || '').trim().split(/\s+/); return s.length >= 3 ? `${s[0]} ${s[1].slice(0, 2)}${'•'.repeat(Math.max(0, s[1].length - 2))} ${s.slice(2).join(' ')}` : String(p || ''); };
async function syncTrack(o) {
  if (!o?.trackId || isMekanik()) return;
  try {
    const u = unitOf(o);
    await db.set('tracks', o.trackId, {
      unit: u, no: o.no || '', nopol: o.nopol || '', kendaraan: o.kendaraan || '', nama: String(o.customerNama || '').split(' ')[0], meja: o.meja || '', tipe: o.tipe || '',
      status: o.status, statusLabel: stLabel(o), saji: o.saji || '', items: (o.items || []).map((i) => `${i.nama}${i.qty > 1 ? ' ×' + i.qty : ''}`),
      staff: String(o.mechanicNama || '').split(' ')[0], total: calcTotal(o), sisa: Number(o.piutangSisa) || 0,
      usaha: { nama: S.settings.nama || '', hp: S.settings.hp || '', alamat: S.settings.alamat || '', jamBuka: S.settings.jamBuka || '' },
      createdAt: o.createdAt || nowISO(), mulaiAt: o.mulaiAt || '', selesaiAt: o.selesaiAt || '', paidAt: o.paidAt || '', garansiSampai: garansiSampai(o),
    });
  } catch (e) { console.warn('track', e); }
  scheduleBoard();
}
async function shareTrack(o) {
  await syncTrack(o);
  const url = trackUrl(o.trackId);
  const u = unitOf(o);
  const msg = `Halo ${o.customerNama || ''}, ${u === 'kopi' ? 'pesanan Anda' : `kendaraan ${o.nopol}`} sedang kami proses di ${S.settings.nama}.\nPantau statusnya secara langsung di sini:\n${url}\n\nTerima kasih!`;
  modal({
    title: 'Link Status untuk Pelanggan', hideSubmit: true,
    body: `<p class="muted small">Pelanggan bisa memantau status ${u === 'cuci' ? 'cuci' : u === 'kopi' ? 'pesanan' : 'servis'} secara langsung tanpa login.</p>
      <div class="copy-row"><input readonly value="${esc(url)}" id="trUrl"><button type="button" class="btn sm" id="trCopy">${icon('copy')}Salin</button></div>
      <div class="btn-row wrap">${o.hp ? `<a class="btn wa" target="_blank" rel="noopener" href="${waLink(o.hp, msg)}">${icon('chat')}Kirim ke WhatsApp ${esc(o.hp)}</a>` : '<span class="muted small">No. WA pelanggan belum diisi — salin link lalu kirim manual.</span>'}
      <a class="btn ghost" target="_blank" rel="noopener" href="${esc(url)}">${icon('receipt')}Buka halaman</a></div>`,
    onOpen(f) { $('#trCopy', f).onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Link disalin'); } catch { $('#trUrl', f).select(); } }; },
  });
}
let boardT = 0;
function scheduleBoard() { if (isMekanik()) return; clearTimeout(boardT); boardT = setTimeout(syncBoard, 1500); }
async function syncBoard() {
  try {
    const [act, saji] = await Promise.all([db.find('orders', [['status', 'in', ACTIVE]]), db.find('orders', [['saji', 'in', ['baru', 'dibuat']]])]);
    const asc = (a, b) => (a.createdAt || '').localeCompare(b.createdAt || '');
    const row = (o) => ({ no: o.no, plat: maskPlate(o.nopol), kendaraan: o.kendaraan || jenisLabel(o.jenisKendaraan) || '', status: o.status, label: stLabel(o), at: o.createdAt || '' });
    await db.set('board', 'live', {
      cuci: act.filter((o) => unitOf(o) === 'cuci').sort(asc).map(row),
      bengkel: act.filter((o) => unitOf(o) === 'bengkel' && !isJual(o)).sort(asc).map(row),
      kopi: saji.filter((o) => o.status !== 'batal').sort(asc).map((o) => ({ no: o.no, nama: String(o.customerNama || 'Tamu').split(' ')[0], meja: o.meja || '', tipe: o.tipe || '', saji: o.saji })),
      usaha: S.settings.nama || '', updatedAt: nowISO(),
    });
  } catch (e) { console.warn('board', e); }
}

/* =========================================================
   STOK BAHAN & RESEP (Coffee Shop & Doorsmeer)
   materials: { nama, unit: kopi|cuci, satuan, stok, stokMin, hargaBeli }
   menu.resep / washPackages.resep: [{ id, qty }] → dipotong saat lunas
   ========================================================= */
async function deductBahan(o) {
  const u = unitOf(o);
  if (u === 'bengkel' || (o.bahanDipotong || []).length) return o.bahanDipotong || [];
  const col = u === 'kopi' ? 'menu' : 'washPackages', ty = u === 'kopi' ? 'menu' : 'cuci';
  const refs = [...new Set((o.items || []).filter((i) => i.type === ty && i.refId).map((i) => i.refId))];
  if (!refs.length) return [];
  const acc = {};
  for (const rid of refs) {
    const m = await db.get(col, rid).catch(() => null);
    const qty = sum((o.items || []).filter((i) => i.refId === rid), (i) => i.qty);
    for (const r of m?.resep || []) acc[r.id] = (acc[r.id] || 0) + (Number(r.qty) || 0) * qty;
  }
  const out = Object.entries(acc).filter(([, q]) => q).map(([id, qty]) => ({ id, qty: Math.round(qty * 1000) / 1000 }));
  for (const b of out) await db.adjust('materials', b.id, 'stok', -b.qty).catch(() => {});
  return out;
}
const isLowM = (m) => (Number(m.stok) || 0) <= (Number(m.stokMin) || 0);
async function editResep(row, col, draw) {
  const mats = (await db.list('materials')).filter((m) => m.unit === (col === 'menu' ? 'kopi' : 'cuci')).sort((a, b) => a.nama.localeCompare(b.nama));
  let res = [...(row.resep || [])];
  const hpp = () => sum(res, (r) => (Number(mats.find((m) => m.id === r.id)?.hargaBeli) || 0) * (Number(r.qty) || 0));
  const html = () => `${res.length ? `<table class="tbl resep"><tbody>${res.map((r, i) => { const m = mats.find((x) => x.id === r.id); return `<tr><td>${esc(m?.nama || '(bahan dihapus)')}</td><td class="r"><input type="number" step="any" min="0" data-rq="${i}" value="${r.qty}" class="inp-sm r"> ${esc(m?.satuan || '')}</td><td class="r muted small">${isAdmin() ? rp((Number(m?.hargaBeli) || 0) * r.qty) : ''}</td><td><button type="button" class="icon-btn" data-rx="${i}">${icon('trash')}</button></td></tr>`; }).join('')}</tbody></table>` : '<p class="muted small">Belum ada bahan.</p>'}
    <div class="grid-form"><label class="field"><span>Tambah bahan</span><select id="rsAdd"><option value="">— pilih bahan —</option>${mats.map((m) => `<option value="${m.id}">${esc(m.nama)} (${esc(m.satuan || '')})</option>`).join('')}</select></label></div>
    ${isAdmin() ? `<div class="pay-change"><span>HPP dari resep</span><strong>${rp(hpp())}</strong></div>` : ''}`;
  modal({
    title: 'Resep Bahan — ' + row.nama, submit: 'Simpan resep',
    body: `<p class="muted small">Jumlah bahan yang terpakai untuk <b>1 ${col === 'menu' ? 'porsi' : 'kali cuci'}</b>. Stok bahan otomatis berkurang saat transaksi lunas.${mats.length ? '' : ' <b>Belum ada bahan — tambahkan dulu di menu Stok Bahan.</b>'}</p><div id="rsBox">${html()}</div>
      ${col === 'menu' && isAdmin() ? '<label class="check"><input type="checkbox" name="pakaiHpp"> Pakai HPP dari resep sebagai HPP menu</label>' : ''}`,
    onOpen(form) {
      const box = $('#rsBox', form);
      box.onchange = (e) => { if (e.target.id === 'rsAdd' && e.target.value) { res.push({ id: e.target.value, qty: 1 }); box.innerHTML = html(); } };
      box.oninput = (e) => { const i = e.target.dataset.rq; if (i !== undefined) { res[i].qty = Number(e.target.value) || 0; } };
      box.onclick = (e) => { const b = e.target.closest('[data-rx]'); if (b) { res.splice(+b.dataset.rx, 1); box.innerHTML = html(); } };
    },
    onSubmit: async (d) => {
      res = res.filter((r) => r.id && r.qty > 0);
      await db.update(col, row.id, { resep: res });
      row.resep = res;
      if (d.pakaiHpp) { await db.set('menuCosts', row.id, { hpp: Math.round(hpp()) }); row.hpp = Math.round(hpp()); }
      audit('Ubah resep', row.nama, res.map((r) => `${mats.find((m) => m.id === r.id)?.nama} ${r.qty}`).join(', '));
      draw(); toast('Resep disimpan');
    },
  });
}
async function restockModal({ col, row, title, unitLabel, onDone }) {
  const sups = await db.list('suppliers').catch(() => []);
  modal({
    title: 'Tambah Stok — ' + row.nama, submit: 'Tambah stok',
    body: `<p class="muted small">Stok saat ini: <b>${num(row.stok)} ${esc(row.satuan || '')}</b>${isAdmin() ? ` · harga beli sekarang ${rp(row.hargaBeli)}` : ''}</p>${fieldsHTML([
      { name: 'qty', label: `Jumlah masuk (${row.satuan || 'satuan'})`, type: 'number', step: 'any', min: 0, required: true },
      { name: 'hargaBeli', label: 'Harga beli per satuan (Rp)', type: 'number', step: 1, help: 'Kosongkan bila sama' },
      { name: 'supplierId', label: 'Supplier', type: 'select', options: [['', '— tanpa supplier —'], ...sups.map((x) => [x.id, x.nama])] },
      { name: 'bayar', label: 'Pembayaran', type: 'select', options: [['Tunai', 'Tunai (dicatat sebagai pengeluaran)'], ['Transfer', 'Transfer (dicatat sebagai pengeluaran)'], ['Tempo', 'Tempo / hutang ke supplier'], ['', 'Tidak dicatat (stok opname / koreksi)']] },
      { name: 'jatuhTempo', label: 'Jatuh tempo (bila hutang)', type: 'date' },
      ...(S.kas ? [{ name: 'sumber', label: 'Uang belanja diambil dari', type: 'select', options: [['mgmt', 'Dana Management / rekening'], ['laci', 'Laci kas kasir']] }] : []),
    ])}`,
    onSubmit: async (d) => {
      if (!(d.qty > 0)) { toast('Isi jumlah masuk', 'err'); return false; }
      const harga = d.hargaBeli || Number(row.hargaBeli) || 0, biaya = Math.round(d.qty * harga);
      const sup = sups.find((x) => x.id === d.supplierId);
      await (col === 'parts' ? db.adjustStock(row.id, d.qty) : db.adjust(col, row.id, 'stok', d.qty));
      if (d.hargaBeli > 0) { if (col === 'parts') await db.set('partCosts', row.id, { hargaBeli: d.hargaBeli }); else await db.update(col, row.id, { hargaBeli: d.hargaBeli }); row.hargaBeli = d.hargaBeli; }
      await db.add(col === 'parts' ? 'stockLogs' : 'materialLogs', { [col === 'parts' ? 'partId' : 'materialId']: row.id, nama: row.nama, qty: d.qty, hargaBeli: harga, supplier: sup?.nama || '', supplierId: d.supplierId || '', bayar: d.bayar, oleh: S.staff?.nama || '' });
      const kat = col === 'parts' ? 'Pembelian Sparepart' : unitLabel === 'kopi' ? 'Bahan Kopi & Dapur' : 'Bahan Cuci';
      const ket = `Stok ${row.nama} +${d.qty} ${row.satuan || ''}${sup ? ' — ' + sup.nama : ''}`;
      if (biaya > 0 && (d.bayar === 'Tunai' || d.bayar === 'Transfer'))
        await db.add('expenses', { olehUid: S.user.uid, tanggal: today(), kategori: kat, jumlah: biaya, metode: d.bayar, keterangan: ket, unit: col === 'parts' ? 'bengkel' : unitLabel, oleh: S.staff?.nama || '', ...(d.sumber === 'laci' && S.kas && d.bayar === 'Tunai' ? { dariKas: true, kasId: S.kas.id } : {}) });
      if (biaya > 0 && d.bayar === 'Tempo')
        await db.add('hutang', { supplierId: d.supplierId || '', supplier: sup?.nama || 'Tanpa supplier', jumlah: biaya, sisa: biaya, keterangan: ket, kategori: kat, unit: col === 'parts' ? 'bengkel' : unitLabel, tanggal: today(), jatuhTempo: d.jatuhTempo || '', oleh: S.staff?.nama || '' });
      audit('Tambah stok', row.nama, `+${d.qty} ${row.satuan || ''} · ${d.bayar || 'tidak dicatat'}${sup ? ' · ' + sup.nama : ''}`);
      row.stok = (Number(row.stok) || 0) + d.qty;
      onDone?.(); toast(`Stok ${row.nama} +${num(d.qty)}${biaya && d.bayar ? (d.bayar === 'Tempo' ? ' · hutang ' : ' · pengeluaran ') + rp(biaya) : ''}`);
    },
  });
}
function pageBahan() {
  return crudPage({
    col: 'materials', title: 'Stok Bahan', newLabel: 'Bahan',
    header: `<p class="muted small">Bahan baku Coffee Shop (biji kopi, susu, gula, cup…) dan Doorsmeer (sabun, semir, wax, parfum…). Atur <b>resep</b> di menu Menu / Paket Cuci — stok berkurang otomatis setiap transaksi lunas.</p>`,
    searchKeys: ['nama', 'satuan'], sortKey: 'nama',
    tools: `<select id="uf" data-redraw class="inline-select"><option value="">Semua unit</option><option value="kopi">Coffee Shop</option><option value="cuci">Doorsmeer</option></select><label class="check"><input type="checkbox" id="lowOnly" data-redraw> Menipis saja</label>`,
    filter: (m) => (!$('#uf')?.value || m.unit === $('#uf').value) && (!$('#lowOnly')?.checked || isLowM(m)),
    fields: [
      { name: 'nama', label: 'Nama bahan', required: true, full: true, placeholder: 'Biji kopi arabika / Sabun salju' },
      { name: 'unit', label: 'Dipakai oleh', type: 'select', options: [['kopi', 'Coffee Shop'], ['cuci', 'Doorsmeer']] },
      { name: 'satuan', label: 'Satuan', placeholder: 'gram / ml / pcs / liter', default: 'gram' },
      { name: 'stok', label: 'Stok saat ini', type: 'number', step: 'any' },
      { name: 'stokMin', label: 'Stok minimum (peringatan)', type: 'number', step: 'any' },
      { name: 'hargaBeli', label: 'Harga beli per satuan (Rp)', type: 'number', step: 'any', help: 'Untuk menghitung HPP dari resep' },
    ],
    columns: [
      { label: 'Bahan', render: (m) => `<b>${esc(m.nama)}</b>` },
      { label: 'Unit', render: (m) => unitBadge(m.unit === 'cuci' ? 'cuci' : 'kopi') },
      { label: 'Stok', cls: 'r', render: (m) => `<span class="${isLowM(m) ? 'low' : ''}">${num(m.stok)} ${esc(m.satuan || '')}</span>${isLowM(m) ? `<div class="small low">min ${num(m.stokMin)}</div>` : ''}` },
      { label: 'Harga/satuan', cls: 'r', adminOnly: true, render: (m) => rp(m.hargaBeli) },
    ],
    actions: [{ key: 'restock', label: 'Stok', icon: 'plus', run: (m, draw) => restockModal({ col: 'materials', row: m, unitLabel: m.unit, onDone: draw }) }],
  });
}

/* =========================================================
   SUPPLIER, HUTANG (ke supplier) & PIUTANG (pelanggan bayar tempo)
   ========================================================= */
function pageSupplier() {
  return crudPage({
    col: 'suppliers', title: 'Supplier', newLabel: 'Supplier', searchKeys: ['nama', 'hp', 'barang'],
    fields: [
      { name: 'nama', label: 'Nama supplier', required: true, full: true },
      { name: 'hp', label: 'No. HP / WA', type: 'tel' },
      { name: 'barang', label: 'Barang yang dipasok', placeholder: 'Oli & sparepart / biji kopi / sabun' },
      { name: 'alamat', label: 'Alamat', type: 'textarea', rows: 2, full: true },
      { name: 'rekening', label: 'Rekening bank', full: true, placeholder: 'BCA 123… a.n. …' },
    ],
    columns: [
      { label: 'Supplier', render: (x) => `<b>${esc(x.nama)}</b><div class="muted small">${esc(x.barang || '')}</div>` },
      { label: 'Kontak', render: (x) => (x.hp ? `<a href="${waLink(x.hp)}" target="_blank" rel="noopener">${esc(x.hp)}</a>` : '-') },
      { label: 'Rekening', render: (x) => `<span class="small">${esc(x.rekening || '-')}</span>` },
    ],
  });
}
async function pagePiutang() {
  setTitle('Piutang & Hutang', isAdmin() ? `<a class="btn" href="#supplier">${icon('users')}<span>Supplier</span></a>` : '');
  let tab = S.piutangTab || 'piutang';
  view.innerHTML = `<div class="tabs" id="pt"><button data-t="piutang">Piutang pelanggan</button>${isAdmin() ? '<button data-t="hutang">Hutang ke supplier</button>' : ''}</div><div id="pv"><div class="loading"><div class="spinner"></div></div></div>`;
  const draw = async () => {
    S.piutangTab = tab;
    $$('#pt button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
    const pv = $('#pv');
    if (tab === 'piutang') {
      const os = (await db.find('orders', [['metodeBayar', '==', 'Tempo']])).filter((o) => o.status === 'lunas');
      const groups = new Map();
      os.forEach((o) => { const k = o.billNo || o.no; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); });
      const rows = [...groups.entries()].map(([k, xs]) => ({ k, xs, nama: xs[0].customerNama, hp: xs[0].hp, customerId: xs.find((x) => x.customerId)?.customerId, at: xs[0].paidAt, total: sum(xs, (x) => x.total), sisa: sum(xs, (x) => x.piutangSisa) }))
        .sort((a, b) => (b.sisa > 0) - (a.sisa > 0) || (a.at || '').localeCompare(b.at || ''));
      const open = rows.filter((r) => r.sisa > 0);
      pv.innerHTML = `<div class="kpis">${kpi('Total piutang', rp(sum(open, (r) => r.sisa)), 'receipt', `${open.length} transaksi belum lunas`, true)}${kpi('Lewat 30 hari', rp(sum(open.filter((r) => daysSince(r.at) > 30), (r) => r.sisa)), 'clock', 'perlu ditagih')}</div>
        <section class="card flush">${rows.length ? table([
          { label: 'Transaksi', render: (r) => `<b>${esc(r.k)}</b><div class="muted small">${fmtDT(r.at)} · ${r.xs.map((x) => UNITS[unitOf(x)].short).join(' + ')}</div>` },
          { label: 'Pelanggan', render: (r) => `<b>${esc(r.nama || '-')}</b><div class="muted small">${esc(r.hp || '')}</div>` },
          { label: 'Umur', render: (r) => (r.sisa > 0 ? `<span class="${daysSince(r.at) > 30 ? 'neg' : ''}">${daysSince(r.at)} hari</span>` : '<span class="chip s-selesai">Lunas</span>') },
          { label: 'Total', cls: 'r', render: (r) => rp(r.total) },
          { label: 'Sisa', cls: 'r', render: (r) => `<b class="${r.sisa > 0 ? 'neg' : ''}">${rp(r.sisa)}</b>` },
          { label: '', cls: 'r nowrap', render: (r) => (r.sisa > 0 ? `<button class="btn sm primary" data-pay="${esc(r.k)}">${icon('cash')}Terima</button>${r.hp ? ` <a class="btn sm wa" target="_blank" rel="noopener" href="${waLink(r.hp, `Halo ${r.nama}, kami mengingatkan tagihan ${r.k} di ${S.settings.nama} sebesar ${rp(r.sisa)} belum dilunasi. Terima kasih.`)}">${icon('chat')}</a>` : ''}` : '') },
        ], rows) : empty('Belum ada transaksi tempo. Piutang muncul bila kasir memilih metode "Tempo" saat pembayaran (khusus pelanggan terdaftar).')}</section>`;
      pv.onclick = async (e) => {
        const b = e.target.closest('[data-pay]'); if (!b) return;
        if (!kasReady()) return;
        const r = rows.find((x) => x.k === b.dataset.pay);
        modal({
          title: 'Terima Pelunasan — ' + r.k, submit: 'Simpan pembayaran',
          body: `<div class="pay-total"><span>Sisa piutang ${esc(r.nama || '')}</span><strong>${rp(r.sisa)}</strong></div>${fieldsHTML([
            { name: 'jumlah', label: 'Jumlah diterima (Rp)', type: 'number', step: 500, required: true },
            { name: 'metode', label: 'Metode', type: 'select', options: ['Tunai', 'Transfer', 'QRIS', 'Debit'] },
            { name: 'ket', label: 'Keterangan', full: true },
          ], { jumlah: r.sisa })}`,
          onSubmit: async (d) => {
            const j = Math.min(r.sisa, Number(d.jumlah) || 0);
            if (j <= 0) { toast('Isi jumlah', 'err'); return false; }
            let rest = j;
            for (const o of r.xs) { const c = Math.min(rest, Number(o.piutangSisa) || 0); if (!c) continue; rest -= c; o.piutangSisa -= c; await db.update('orders', o.id, { piutangSisa: o.piutangSisa, ...(o.piutangSisa <= 0 ? { piutangLunasAt: nowISO() } : {}) }); syncTrack(o); }
            await db.add('piutangBayar', { orderIds: r.xs.map((o) => o.id), noTrx: r.k, customerId: r.customerId || '', nama: r.nama || '', jumlah: j, metode: d.metode, ket: d.ket || 'Pelunasan', at: nowISO(), kasir: S.staff?.nama || '', kasId: S.kas?.id || '', olehUid: S.user.uid });
            audit('Terima pelunasan piutang', r.k, `${rp(j)} · ${d.metode} · sisa ${rp(r.sisa - j)}`);
            toast(r.sisa - j > 0 ? `Diterima ${rp(j)} — sisa ${rp(r.sisa - j)}` : 'Piutang LUNAS'); draw();
          },
        });
      };
    } else {
      const hs = (await db.list('hutang')).sort((a, b) => (b.sisa > 0) - (a.sisa > 0) || String(a.jatuhTempo || a.tanggal).localeCompare(String(b.jatuhTempo || b.tanggal)));
      const open = hs.filter((h) => h.sisa > 0);
      pv.innerHTML = `<div class="kpis">${kpi('Total hutang', rp(sum(open, (h) => h.sisa)), 'wallet', `${open.length} tagihan supplier`, true)}${kpi('Jatuh tempo lewat', rp(sum(open.filter((h) => h.jatuhTempo && h.jatuhTempo < today()), (h) => h.sisa)), 'alert', 'segera dibayar')}</div>
        <section class="card flush">${hs.length ? table([
          { label: 'Tanggal', render: (h) => `${fmtDate(h.tanggal)}${h.jatuhTempo ? `<div class="small ${h.sisa > 0 && h.jatuhTempo < today() ? 'neg' : 'muted'}">jatuh tempo ${fmtDate(h.jatuhTempo)}</div>` : ''}` },
          { label: 'Supplier', render: (h) => `<b>${esc(h.supplier)}</b><div class="muted small">${esc(h.keterangan || '')}</div>` },
          { label: 'Jumlah', cls: 'r', render: (h) => rp(h.jumlah) },
          { label: 'Sisa', cls: 'r', render: (h) => (h.sisa > 0 ? `<b class="neg">${rp(h.sisa)}</b>` : '<span class="chip s-selesai">Lunas</span>') },
          { label: '', cls: 'r', render: (h) => (h.sisa > 0 ? `<button class="btn sm primary" data-hp="${h.id}">${icon('cash')}Bayar</button>` : '') },
        ], hs) : empty('Belum ada hutang. Hutang tercatat saat menambah stok sparepart/bahan dengan pembayaran "Tempo".')}</section>`;
      pv.onclick = (e) => {
        const b = e.target.closest('[data-hp]'); if (!b) return;
        const h = hs.find((x) => x.id === b.dataset.hp);
        modal({
          title: 'Bayar Hutang — ' + h.supplier, submit: 'Simpan pembayaran',
          body: `<div class="pay-total"><span>Sisa hutang</span><strong>${rp(h.sisa)}</strong></div>${fieldsHTML([
            { name: 'jumlah', label: 'Jumlah dibayar (Rp)', type: 'number', step: 500, required: true },
            { name: 'metode', label: 'Metode', type: 'select', options: ['Transfer', 'Tunai'] },
            ...(S.kas ? [{ name: 'sumber', label: 'Uang diambil dari', type: 'select', options: [['mgmt', 'Dana Management / rekening'], ['laci', 'Laci kas kasir']] }] : []),
          ], { jumlah: h.sisa })}`,
          onSubmit: async (d) => {
            const j = Math.min(h.sisa, Number(d.jumlah) || 0); if (j <= 0) return false;
            await db.update('hutang', h.id, { sisa: h.sisa - j, ...(h.sisa - j <= 0 ? { lunasAt: nowISO() } : {}) });
            await db.add('expenses', { olehUid: S.user.uid, tanggal: today(), kategori: h.kategori || 'Lain-lain', jumlah: j, metode: d.metode, keterangan: `Bayar hutang ${h.supplier}: ${h.keterangan || ''}`, unit: h.unit || '', hutangId: h.id, oleh: S.staff?.nama || '', ...(d.sumber === 'laci' && S.kas && d.metode === 'Tunai' ? { dariKas: true, kasId: S.kas.id } : {}) });
            audit('Bayar hutang supplier', h.supplier, `${rp(j)} · sisa ${rp(h.sisa - j)}`);
            toast('Pembayaran hutang dicatat sebagai pengeluaran'); draw();
          },
        });
      };
    }
  };
  $('#pt').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) { tab = b.dataset.t; draw(); } };
  draw();
}

/* =========================================================
   CEK KONDISI (Doorsmeer) & INSPEKSI (Bengkel) + FOTO
   ========================================================= */
const CEK_CUCI = ['Baret / lecet', 'Penyok', 'Kaca retak', 'Lampu pecah', 'Spion rusak', 'Barang berharga di dalam', 'Aksesoris terpasang', 'Dokumen (STNK) di kendaraan'];
const CEK_BENGKEL = ['Oli mesin', 'Rem depan', 'Rem belakang', 'Ban depan', 'Ban belakang', 'Lampu & sein', 'Aki', 'Rantai / V-belt', 'Filter udara', 'Busi', 'Klakson', 'Kaki-kaki / suspensi'];
const INSP = ['', 'Baik', 'Perlu perhatian', 'Harus ganti'];
async function compressImage(file, max = 900, q = 0.62) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const sc = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  } finally { URL.revokeObjectURL(url); }
}
function kondisiCard(o) {
  const u = unitOf(o), k = o.kondisi || {}, cek = k.cek || {};
  const list = u === 'cuci' ? CEK_CUCI : CEK_BENGKEL;
  const locked = o.status === 'batal';
  return `<section class="card" id="kondisiBox"><div class="card-head"><h2>${u === 'cuci' ? 'Cek Kondisi Kendaraan' : 'Inspeksi Kendaraan'}</h2><span class="muted small">${k.oleh ? `${esc(showName(k.oleh))} · ${fmtDT(k.at)}` : 'belum diisi'}</span></div>
    <p class="muted small">${u === 'cuci' ? 'Tandai temuan sebelum dicuci (bukti bila ada komplain).' : 'Hasil pemeriksaan — ketuk untuk mengganti status.'}</p>
    <div class="cek-grid">${list.map((x) => u === 'cuci'
      ? `<button type="button" class="cek ${cek[x] ? 'on' : ''}" data-cek="${esc(x)}" ${locked ? 'disabled' : ''}>${esc(x)}</button>`
      : `<button type="button" class="cek st${INSP.indexOf(cek[x] || '')}" data-cek="${esc(x)}" ${locked ? 'disabled' : ''}>${esc(x)}<small>${esc(cek[x] || '—')}</small></button>`).join('')}</div>
    <label class="field full"><span>Catatan kondisi</span><textarea id="kdCat" rows="2" placeholder="${u === 'cuci' ? 'mis. baret halus pintu kiri belakang' : 'mis. kampas rem depan sisa 20%, sarankan ganti bulan depan'}" ${locked ? 'disabled' : ''}>${esc(k.catatan || '')}</textarea></label>
    <div class="photo-row" id="phRow"><div class="loading"><div class="spinner"></div></div></div>
    <div class="btn-row wrap">${locked ? '' : `<label class="btn sm">${icon('plus')}Foto<input type="file" accept="image/*" capture="environment" id="phIn" hidden multiple></label><button class="btn sm primary" id="kdSave">${icon('check')}Simpan</button>`}
      ${o.hp && (k.catatan || Object.values(cek).some(Boolean)) ? `<a class="btn sm wa" target="_blank" rel="noopener" href="${waLink(o.hp, kondisiText(o))}">${icon('chat')}Kirim hasil ke WA</a>` : ''}</div>
  </section>`;
}
function kondisiText(o) {
  const u = unitOf(o), cek = o.kondisi?.cek || {};
  const ln = Object.entries(cek).filter(([, v]) => v).map(([k, v]) => `• ${k}${v === true ? '' : ': ' + v}`);
  return `Halo ${o.customerNama}, hasil ${u === 'cuci' ? 'cek kondisi' : 'inspeksi'} ${o.nopol} di ${S.settings.nama}:\n${ln.join('\n') || '• Tidak ada temuan'}${o.kondisi?.catatan ? `\n\nCatatan: ${o.kondisi.catatan}` : ''}\n\nTerima kasih.`;
}
async function bindKondisi(o, redraw) {
  const box = $('#kondisiBox'); if (!box) return;
  const u = unitOf(o);
  o.kondisi ||= {}; o.kondisi.cek ||= {};
  const loadPh = async () => {
    const ph = await db.find('photos', [['orderId', '==', o.id]]).catch(() => []);
    $('#phRow') && ($('#phRow').innerHTML = ph.length ? ph.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '')).map((p) => `<button type="button" class="ph" data-ph="${p.id}"><img src="${p.data}" alt="foto kondisi"></button>`).join('') : '<span class="muted small">Belum ada foto.</span>');
    $('#phRow') && ($('#phRow').onclick = (e) => { const b = e.target.closest('[data-ph]'); if (!b) return; const p = ph.find((x) => x.id === b.dataset.ph);
      modal({ title: 'Foto kondisi', hideSubmit: true, wide: true, body: `<img src="${p.data}" class="ph-big"><p class="muted small">${fmtDT(p.createdAt)} · ${esc(showName(p.oleh))}</p>${isAdmin() ? `<button type="button" class="btn sm ghost danger" id="phDel">${icon('trash')}Hapus foto</button>` : ''}`,
        onOpen(f, close) { $('#phDel', f) && ($('#phDel', f).onclick = async () => { await db.remove('photos', p.id); close?.(); $$('.modal-wrap').forEach((m) => m.remove()); loadPh(); }); } }); });
  };
  loadPh();
  box.querySelector('.cek-grid').onclick = (e) => {
    const b = e.target.closest('[data-cek]'); if (!b || b.disabled) return;
    const k = b.dataset.cek, c = o.kondisi.cek;
    if (u === 'cuci') { c[k] = !c[k]; b.classList.toggle('on', !!c[k]); }
    else { const i = (INSP.indexOf(c[k] || '') + 1) % INSP.length; c[k] = INSP[i]; b.className = 'cek st' + i; b.querySelector('small').textContent = INSP[i] || '—'; }
  };
  $('#kdSave') && ($('#kdSave').onclick = async () => {
    o.kondisi = { cek: Object.fromEntries(Object.entries(o.kondisi.cek).filter(([, v]) => v)), catatan: $('#kdCat').value.trim(), oleh: S.staff?.nama || '', at: nowISO() };
    try { await db.update('orders', o.id, { kondisi: o.kondisi }); audit(u === 'cuci' ? 'Cek kondisi kendaraan' : 'Inspeksi kendaraan', orderLabel(o), Object.entries(o.kondisi.cek).map(([k, v]) => k + (v === true ? '' : ': ' + v)).join(', ') || 'tanpa temuan'); toast('Tersimpan'); redraw(); }
    catch (e) { toast(e.message, 'err'); }
  });
  $('#phIn') && ($('#phIn').onchange = async (e) => {
    const files = [...e.target.files].slice(0, 6);
    for (const f of files) {
      try { const data = await compressImage(f); await db.add('photos', { orderId: o.id, nopol: o.nopol || '', data, oleh: S.staff?.nama || '' }); }
      catch (err) { toast('Gagal menyimpan foto: ' + cleanMsg(err), 'err'); }
    }
    toast(`${files.length} foto disimpan`); loadPh();
  });
}

/* =========================================================
   COFFEE SHOP — varian/opsi menu, ketersediaan, tiket barista, pisah tagihan
   Format opsi (satu baris per grup):  Ukuran: Regular, Large +5000
                                       Tambahan*: Extra shot +5000, Oat milk +6000   (* = boleh lebih dari satu)
   ========================================================= */
function parseOpsi(txt) {
  return String(txt || '').split('\n').map((l) => l.trim()).filter((l) => l.includes(':')).map((l) => {
    const [g, rest] = [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1)];
    const multi = g.trim().endsWith('*');
    const choices = rest.split(',').map((c) => c.trim()).filter(Boolean).map((c) => { const m = c.match(/^(.*?)\s*\+\s*([\d.]+)\s*$/); return m ? { l: m[1].trim(), add: Number(m[2].replace(/\./g, '')) || 0 } : { l: c, add: 0 }; });
    return { grup: g.replace('*', '').trim(), multi, choices };
  }).filter((g) => g.choices.length);
}
function pickOpsi(m) {
  const groups = parseOpsi(m.opsi);
  if (!groups.length) return Promise.resolve({ label: '', add: 0 });
  return new Promise((resolve) => {
    let done = false;
    modal({
      title: m.nama, submit: 'Tambahkan',
      body: groups.map((g, gi) => `<fieldset class="opsi"><legend>${esc(g.grup)}${g.multi ? ' <small>(boleh lebih dari satu)</small>' : ''}</legend>
        ${g.choices.map((c, ci) => `<label class="opsi-c"><input type="${g.multi ? 'checkbox' : 'radio'}" name="g${gi}" value="${ci}" ${!g.multi && ci === 0 ? 'checked' : ''}><span>${esc(c.l)}</span>${c.add ? `<b>+${rp(c.add)}</b>` : ''}</label>`).join('')}</fieldset>`).join('')
        + `<div class="pay-change"><span>Harga</span><strong id="opHarga">${rp(m.harga)}</strong></div>`,
      onOpen(f) {
        const calc = () => { let a = 0; groups.forEach((g, gi) => $$(`[name=g${gi}]:checked`, f).forEach((i) => (a += g.choices[+i.value].add))); $('#opHarga', f).textContent = rp((Number(m.harga) || 0) + a); };
        f.onchange = calc; calc();
      },
      onSubmit: (d, f) => {
        const form = f || $('.modal form');
        const parts = []; let add = 0;
        groups.forEach((g, gi) => $$(`[name=g${gi}]:checked`, form).forEach((i) => { const c = g.choices[+i.value]; parts.push(c.l); add += c.add; }));
        done = true; resolve({ label: parts.join(', '), add });
      },
      onClose: () => { if (!done) resolve(null); },
    });
  });
}
async function menuAvailability(onDone) {
  const ms = (await db.list('menu')).sort((a, b) => String(a.kategori).localeCompare(String(b.kategori)) || a.nama.localeCompare(b.nama));
  modal({
    title: 'Ketersediaan Menu', submit: 'Simpan',
    body: `<p class="muted small">Hilangkan centang untuk menandai menu <b>Habis</b> hari ini.</p><div class="avail">${ms.map((m) => `<label class="check"><input type="checkbox" data-av="${m.id}" ${m.aktif !== false ? 'checked' : ''}> ${esc(m.nama)} <small class="muted">${esc(m.kategori || '')}</small></label>`).join('')}</div>`,
    onSubmit: async (d, f) => {
      const form = f || $('.modal form');
      for (const m of ms) { const on = $(`[data-av="${m.id}"]`, form).checked; if (on !== (m.aktif !== false)) await db.update('menu', m.id, { aktif: on }); }
      audit('Ubah ketersediaan menu', `${ms.filter((m) => !$(`[data-av="${m.id}"]`, form).checked).length} menu habis`);
      toast('Ketersediaan menu disimpan'); onDone?.();
    },
  });
}
function printTicket(o) {
  const w = window.open('', '_blank', 'width=360,height=600');
  if (!w) { toast('Izinkan pop-up untuk mencetak tiket', 'err'); return; }
  const done = new Set(o.sajiUids || []);
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Tiket ${esc(o.no)}</title><style>
    @page { size: 58mm auto; margin: 2mm; } body { font: 12px/1.35 'Courier New', monospace; width: 54mm; margin: 0 auto; color: #000; }
    h1 { font-size: 18px; margin: 0; text-align: center; } .c { text-align: center; } hr { border: 0; border-top: 1px dashed #000; }
    li { margin: 3px 0; font-size: 14px; } li.done { text-decoration: line-through; color: #777; } ul { padding-left: 16px; }</style></head><body>
    <div class="c"><b>${esc(S.settings.nama)}</b><br>TIKET BARISTA</div><hr>
    <h1>${esc(o.meja ? 'MEJA ' + o.meja : (o.customerNama || 'TAMU').toUpperCase())}</h1>
    <div class="c">${esc(o.tipe || 'Dine-in')} · ${esc(o.no)}<br>${new Date().toLocaleString('id-ID')}</div><hr>
    <ul>${(o.items || []).map((i) => `<li class="${done.has(i.uid) ? 'done' : ''}"><b>${num(i.qty)}×</b> ${esc(i.nama)}</li>`).join('')}</ul>
    ${o.catatan ? `<hr>${esc(o.catatan)}` : ''}<hr><div class="c">${esc(o.customerNama || '')}</div>
    <script>window.onload=()=>{window.print();setTimeout(()=>window.close(),400)}<\/script></body></html>`);
  w.document.close();
}
async function splitBill(o, after) {
  if ((o.items || []).length < 2) { toast('Minimal 2 item untuk dipisah', 'err'); return; }
  modal({
    title: 'Pisah Tagihan — ' + o.no, submit: 'Pisahkan',
    body: `<p class="muted small">Pilih item yang dipindah ke tagihan baru (mis. dibayar orang lain).</p>
      <div class="avail">${o.items.map((i, n) => `<label class="check"><input type="checkbox" data-sp="${n}"> ${esc(i.nama)} ×${num(i.qty)} <b>${rp(i.qty * i.harga)}</b></label>`).join('')}</div>
      ${fieldsHTML([{ name: 'nama', label: 'Atas nama tagihan baru', full: true }], { nama: o.customerNama })}`,
    onSubmit: async (d, f) => {
      const form = f || $('.modal form');
      const pick = o.items.filter((_, n) => $(`[data-sp="${n}"]`, form).checked);
      if (!pick.length || pick.length === o.items.length) { toast('Pilih sebagian item saja', 'err'); return false; }
      const keep = o.items.filter((i) => !pick.includes(i));
      const no2 = { ...o }; delete no2.id;
      Object.assign(no2, { no: genNo('KP'), customerNama: d.nama || o.customerNama, items: pick, diskon: 0, diskonItem: {}, potonganKartu: 0, potonganPoin: 0, total: sum(pick, (i) => i.qty * i.harga), trackId: genToken(14), sajiUids: (o.sajiUids || []).filter((u) => pick.some((i) => i.uid === u)), splitDari: o.no, ...orderKeys({ status: 'antri', createdAt: nowISO() }) });
      delete no2.createdAt; delete no2.updatedAt; delete no2.receiptId;
      const nid = await db.add('orders', no2);
      o.items = keep; o.total = calcTotal(o);
      await db.update('orders', o.id, { items: keep, total: o.total });
      syncTrack(o); syncTrack({ ...no2, id: nid, createdAt: nowISO() });
      audit('Pisah tagihan kopi', orderLabel(o), `${pick.length} item → ${no2.no}`);
      toast(`Dipisah ke ${no2.no}`); refreshBadges(); after?.();
    },
  });
}

/* ---------- Data master: Paket Cuci & Menu ---------- */
function pagePaket() {
  return crudPage({
    col: 'washPackages', title: 'Paket Cuci', newLabel: 'Paket Cuci',
    searchKeys: ['nama', 'kategori'], sortKey: 'kategori',
    tools: `<select id="jf" data-redraw class="inline-select"><option value="">Motor & mobil</option><option value="motor">Motor</option><option value="mobil">Mobil</option></select>`,
    filter: (p) => !$('#jf')?.value || p.jenis === $('#jf').value || p.jenis === 'semua',
    fields: [
      { name: 'nama', label: 'Nama paket / layanan', required: true, full: true, placeholder: 'Cuci Mobil Salju + Vakum' },
      { name: 'jenis', label: 'Untuk kendaraan', type: 'select', options: [['motor', 'Motor'], ['mobil', 'Mobil'], ['semua', 'Motor & Mobil']] },
      { name: 'kategori', label: 'Kategori', type: 'select', options: ['Cuci Motor', 'Cuci Mobil', 'Detailing', 'Tambahan'] },
      { name: 'harga', label: 'Harga (Rp)', type: 'number', step: 500, required: true },
      { name: 'estimasiMenit', label: 'Estimasi waktu (menit)', type: 'number', step: 5 },
      { name: 'aktif', label: 'Aktif (bisa dipilih saat cuci baru)', type: 'checkbox', default: true, full: true },
    ],
    columns: [
      { label: 'Paket', render: (p) => `<b>${esc(p.nama)}</b>` },
      { label: 'Kendaraan', render: (p) => `<span class="tag cuci">${esc(jenisLabel(p.jenis) || '-')}</span>` },
      { label: 'Kategori', render: (p) => `<span class="tag">${esc(p.kategori || '-')}</span>` },
      { label: 'Estimasi', render: (p) => (p.estimasiMenit ? `${p.estimasiMenit} menit` : '-') },
      { label: 'Harga', cls: 'r', render: (p) => `<b>${rp(p.harga)}</b>` },
      { label: 'Status', render: (p) => (p.aktif !== false ? '<span class="chip s-selesai">Aktif</span>' : '<span class="chip s-lunas">Nonaktif</span>') + ((p.resep || []).length ? `<div class="muted small">resep ${p.resep.length} bahan</div>` : '') },
    ],
    actions: [{ key: 'resep', label: 'Bahan', icon: 'box', run: (p, draw) => editResep(p, 'washPackages', draw) }],
  });
}

// HPP (modal) menu disimpan di koleksi menuCosts — hanya Admin/Management yang bisa membaca
async function loadMenuCosts() {
  if (!isAdmin()) return {};
  const list = await db.list('menuCosts').catch(() => []);
  return Object.fromEntries(list.map((c) => [c.id, Number(c.hpp) || 0]));
}
function pageMenu() {
  return crudPage({
    col: 'menu', title: 'Menu Coffee Shop', newLabel: 'Menu',
    searchKeys: ['nama', 'kategori'], sortKey: 'kategori',
    load: async () => { const [rows, costs] = await Promise.all([db.list('menu'), loadMenuCosts()]); rows.forEach((m) => { if (isAdmin()) m.hpp = costs[m.id] ?? 0; }); return rows; },
    save: async (d, row) => {
      const { hpp, ...rest } = d;
      let id = row?.id;
      if (row) await db.update('menu', id, rest); else id = await db.add('menu', rest);
      await db.set('menuCosts', id, { hpp: Number(hpp) || 0 });
      return id;
    },
    afterRemove: (row) => db.remove('menuCosts', row.id).catch(() => {}),
    fields: [
      { name: 'nama', label: 'Nama menu', required: true, full: true },
      { name: 'kategori', label: 'Kategori', type: 'select', options: ['Kopi', 'Non-Kopi', 'Makanan', 'Camilan', 'Lainnya'] },
      { name: 'harga', label: 'Harga jual (Rp)', type: 'number', step: 500, required: true },
      { name: 'hpp', label: 'HPP / modal per porsi (Rp)', type: 'number', step: 100, help: 'Untuk laporan laba Coffee Shop (bisa dihitung dari resep)' },
      { name: 'opsi', label: 'Varian / pilihan (opsional)', type: 'textarea', rows: 3, full: true, placeholder: 'Ukuran: Regular, Large +5000\nSuhu: Hot, Ice\nTambahan*: Extra shot +5000, Oat milk +6000', help: 'Satu baris per grup. Tanda * = boleh pilih lebih dari satu. +angka = tambahan harga.' },
      { name: 'aktif', label: 'Tersedia (tampil di layar pesan)', type: 'checkbox', default: true, full: true },
    ],
    columns: [
      { label: 'Menu', render: (m) => `<b>${esc(m.nama)}</b>${m.opsi ? `<div class="muted small">${parseOpsi(m.opsi).map((g) => g.grup).join(' · ')}</div>` : ''}${(m.resep || []).length ? `<div class="muted small">${icon('box')} resep ${m.resep.length} bahan</div>` : ''}` },
      { label: 'Kategori', render: (m) => `<span class="tag menu">${esc(m.kategori || '-')}</span>` },
      { label: 'HPP', cls: 'r', adminOnly: true, render: (m) => rp(m.hpp) + (m.harga && m.hpp ? `<div class="muted small">margin ${Math.round((1 - m.hpp / m.harga) * 100)}%</div>` : '') },
      { label: 'Harga', cls: 'r', render: (m) => `<b>${rp(m.harga)}</b>` },
      { label: 'Status', render: (m) => (m.aktif !== false ? '<span class="chip s-selesai">Tersedia</span>' : '<span class="chip s-batal">Habis</span>') },
    ],
    actions: [{ key: 'resep', label: 'Resep', icon: 'box', run: (m, draw) => editResep(m, 'menu', draw) }],
  });
}

/* =========================================================
   KOMISI — helper
   ========================================================= */
function komisiSnapshot(o, m) {
  const it = o.items || [];
  // dasar komisi = nilai setelah diskon per item
  const jasa = sum(it.filter((i) => JASA_TYPES.includes(i.type)), (i) => lineNet(o, i));
  const part = sum(it.filter((i) => i.type === 'part'), (i) => lineNet(o, i));
  const jasaPct = Number(m?.komisiJasa) || 0, partPct = Number(m?.komisiPart) || 0;
  return { mechanicId: m?.id || o.mechanicId || '', jasa, part, jasaPct, partPct, nilai: Math.round((jasa * jasaPct + part * partPct) / 100) };
}
// Pakai snapshot saat pembayaran (agar riwayat tidak berubah jika persentase diganti); jika belum ada, hitung dari persentase sekarang
const komisiOf = (o, mechMap) => (o.komisi && o.komisi.mechanicId === o.mechanicId ? o.komisi : komisiSnapshot(o, mechMap[o.mechanicId]));

// Pemilih periode. Data hanya dibaca dari server untuk periode yang dipilih (hemat kuota).
function periodPicker(def = 'today') {
  const t = today();
  const d = new Date();
  const ranges = {
    today: [t, t], '7': [addDays(t, -6), t], month: [t.slice(0, 8) + '01', t],
    last: [dayKey(new Date(d.getFullYear(), d.getMonth() - 1, 1).toISOString()), dayKey(new Date(d.getFullYear(), d.getMonth(), 0).toISOString())],
  };
  const [f0, t0] = ranges[def] || ranges.today;
  const btn = (k, l) => `<button type="button" data-q="${k}" class="${k === def ? 'on' : ''}">${l}</button>`;
  return `<div class="toolbar wrap period">
      <div class="seg" id="quick">${btn('today', 'Hari ini')}${btn('7', '7 hari')}${btn('month', 'Bulan ini')}${btn('last', 'Bulan lalu')}</div>
      <label class="field inline"><span>Dari</span><input type="date" id="dFrom" value="${f0}" max="${t}"></label>
      <label class="field inline"><span>Sampai</span><input type="date" id="dTo" value="${t0}"></label>
    </div>`;
}
function bindPeriod(draw) {
  const t = today();
  $('#quick').onclick = (e) => {
    const b = e.target.closest('[data-q]');
    if (!b) return;
    $$('#quick button').forEach((x) => x.classList.toggle('on', x === b));
    const d = new Date();
    if (b.dataset.q === 'today') { $('#dFrom').value = t; $('#dTo').value = t; }
    if (b.dataset.q === '7') { $('#dFrom').value = addDays(t, -6); $('#dTo').value = t; }
    if (b.dataset.q === 'month') { $('#dFrom').value = t.slice(0, 8) + '01'; $('#dTo').value = t; }
    if (b.dataset.q === 'last') {
      $('#dFrom').value = dayKey(new Date(d.getFullYear(), d.getMonth() - 1, 1).toISOString());
      $('#dTo').value = dayKey(new Date(d.getFullYear(), d.getMonth(), 0).toISOString());
    }
    draw();
  };
  $('#dFrom').onchange = $('#dTo').onchange = () => {
    if ($('#dTo').value < $('#dFrom').value) $('#dTo').value = $('#dFrom').value;
    $$('#quick button').forEach((x) => x.classList.remove('on')); draw();
  };
}

/* =========================================================
   PENGELUARAN
   ========================================================= */
const EXP_CATS = ['Gaji Karyawan', 'Komisi Tim', 'Pembelian Sparepart', 'Bahan Cuci', 'Bahan Kopi & Dapur', 'Listrik & Air', 'Sewa Tempat', 'Internet & Pulsa', 'Peralatan & Perawatan', 'Konsumsi', 'Transportasi', 'Pajak & Retribusi', 'Lain-lain'];
// Tidak mengurangi laba bersih secara langsung: belanja stok sudah dihitung lewat modal sparepart terjual,
// komisi sudah dihitung otomatis dari transaksi.
const NON_OPS = ['Pembelian Sparepart', 'Komisi Tim'];
// Kategori yang dicatat OTOMATIS oleh aplikasi — tidak bisa dipilih saat input manual (cegah dobel catat)
const AUTO_CATS = [...NON_OPS, 'Gaji Karyawan'];
const EXP_FIELDS = [
  { name: 'tanggal', label: 'Tanggal', type: 'date', required: true },
  { name: 'kategori', label: 'Kategori', type: 'select', options: EXP_CATS },
  { name: 'jumlah', label: 'Jumlah (Rp)', type: 'number', step: 500, required: true, attrs: 'min="1"' },
  { name: 'metode', label: 'Dibayar dengan', type: 'select', options: ['Tunai', 'Transfer', 'QRIS', 'Debit'] },
  { name: 'unit', label: 'Untuk unit usaha', type: 'select', options: [['', 'Umum (semua unit)'], ...UNIT_KEYS.map((u) => [u, UNITS[u].label])] },
  { name: 'keterangan', label: 'Keterangan', type: 'textarea', rows: 2, full: true, placeholder: 'Contoh: sabun salju 20 L, biji kopi 2 kg, token listrik, kunci momen' },
];

async function pageExpenses() {
  setTitle('Pengeluaran', `<button class="btn primary" id="btnAdd">${icon('plus')}<span>Pengeluaran</span></button>`);
  // Kasir hanya melihat pengeluaran yang ia catat sendiri
  const mechanics = await db.list('mechanics');
  let rows = [], loadedKey = '';
  const own = isAdmin() ? null : await db.query('expenses', 'olehUid', S.user.uid);
  let pendIds = new Set();
  const loadPend = async () => { if (!isAdmin()) pendIds = new Set((await db.find('corrections', [['byUid', '==', S.user.uid], ['target', '==', 'expense'], ['status', '==', 'menunggu']]).catch(() => [])).map((c) => c.targetId)); };
  await loadPend();
  const load = async () => {
    const from = $('#dFrom').value, to = $('#dTo').value;
    if (loadedKey === from + to) return;
    rows = own || await db.find('expenses', [['tanggal', '>=', from], ['tanggal', '<=', to]]);
    loadedKey = from + to;
  };
  const fieldsFor = (row) => {
    const cats = row && AUTO_CATS.includes(row.kategori) ? EXP_CATS : EXP_CATS.filter((c) => !AUTO_CATS.includes(c));
    return EXP_FIELDS.map((f) => (f.name === 'kategori' ? { ...f, options: cats } : f))
      .concat(!row && isAdmin() ? [{ name: 'sumber', label: 'Sumber uang (jika tunai)', type: 'select', full: true, options: [['mgmt', 'Dana Management / rekening'], ['laci', 'Diambil dari laci kas kasir']] }] : []);
  };
  const autoNote = `<div class="hint auto-note">${icon('alert')}<div><b>Tidak perlu diinput di sini:</b><br>
    • <b>Belanja sparepart</b> → otomatis tercatat saat ${isAdmin() ? '<a href="#sparepart">Sparepart › +Stok</a>' : 'Admin menambah stok (serahkan nota toko ke Admin)'}.<br>
    • <b>Komisi tim</b> (mekanik, pencuci, barista) → otomatis tercatat saat ${isAdmin() ? '<a href="#komisi">Komisi Tim › Bayar</a>' : 'Admin membayar komisi'}.<br>
    • <b>Gaji karyawan</b> → otomatis tercatat saat ${isAdmin() ? '<a href="#penggajian">Penggajian › Bayar gaji</a>' : 'Management membayar gaji'}.<br>
    ${isKasir() ? '• Pengeluaran <b>tunai</b> otomatis dihitung keluar dari laci kas (kas harus dibuka).' : '• Pilih <b>Sumber uang</b> "laci kas kasir" bila uangnya diambil dari laci, agar perhitungan tutup kas tepat.'}</div></div>`;
  view.innerHTML = periodPicker('today') + `
    <div class="toolbar"><div class="search">${icon('search')}<input id="q" type="search" placeholder="Cari keterangan…"></div>
      <select id="fCat" class="inline-select"><option value="">Semua kategori</option>${EXP_CATS.map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>
    <div id="sum"></div><div class="card flush" id="list"></div>`;

  const draw = async () => {
    try { await load(); } catch (e) { $('#list').innerHTML = errHTML(e); return; }
    const from = $('#dFrom').value, to = $('#dTo').value, q = $('#q').value.trim().toLowerCase(), cat = $('#fCat').value;
    const inRange = rows.filter((e) => e.tanggal >= from && e.tanggal <= to);
    const f = inRange.filter((e) => (!cat || e.kategori === cat) && (!q || `${e.keterangan} ${e.kategori}`.toLowerCase().includes(q)))
      .sort((a, b) => (b.tanggal + (b.createdAt || '')).localeCompare(a.tanggal + (a.createdAt || '')));
    const tot = sum(inRange, (e) => e.jumlah);
    const ops = sum(inRange.filter((e) => !NON_OPS.includes(e.kategori)), (e) => e.jumlah);
    const byCat = [...inRange.reduce((m, e) => m.set(e.kategori, (m.get(e.kategori) || 0) + (Number(e.jumlah) || 0)), new Map())].sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...byCat.map((x) => x[1]));
    $('#sum').innerHTML = `<div class="kpis">
        ${kpi(isAdmin() ? 'Total pengeluaran' : 'Pengeluaran yang saya catat', rp(tot), 'wallet', `${inRange.length} catatan`, true)}
        ${kpi('Biaya operasional', rp(ops), 'sliders', 'mengurangi laba bersih')}
        ${kpi('Belanja sparepart', rp(sum(inRange.filter((e) => e.kategori === 'Pembelian Sparepart'), (e) => e.jumlah)), 'box', 'masuk stok')}
        ${kpi('Komisi dibayar', rp(sum(inRange.filter((e) => e.kategori === 'Komisi Tim'), (e) => e.jumlah)), 'percent')}
      </div>
      ${byCat.length ? `<section class="card mb"><div class="card-head"><h2>Per Kategori</h2></div><div class="bars">${byCat.map(([k, v]) => `<div class="bar-row cat"><span>${esc(k)}</span><div class="bar"><i style="width:${(v / max) * 100}%"></i></div><b>${rp(v)}</b></div>`).join('')}</div></section>` : ''}`;
    $('#list').innerHTML = f.length ? table([
      { label: 'Tanggal', render: (e) => `<b>${fmtDate(e.tanggal)}</b>` },
      { label: 'Kategori', render: (e) => `<span class="tag ${NON_OPS.includes(e.kategori) ? '' : 'part'}">${esc(e.kategori)}</span>${UNITS[e.unit] ? `<div>${unitBadge(e.unit)}</div>` : ''}` },
      { label: 'Keterangan', render: (e) => `${esc(e.keterangan || '-')}<div class="muted small">${esc(e.metode || '')}${e.mechanicNama ? ' · untuk ' + esc(e.mechanicNama) : ''}${e.oleh ? ' · ' + esc(showName(e.oleh)) : ''}</div>` },
      { label: 'Jumlah', cls: 'r', render: (e) => `<b>${rp(e.jumlah)}</b>` },
      ...(isAdmin() ? [{ label: '', cls: 'r nowrap', render: (e) => `<button class="icon-btn" data-edit="${e.id}" title="Ubah">${icon('edit')}</button><button class="icon-btn" data-del="${e.id}" title="Hapus">${icon('trash')}</button>` }]
        : [{ label: '', cls: 'r nowrap', render: (e) => (AUTO_CATS.includes(e.kategori) ? '' : pendIds.has(e.id) ? '<span class="chip s-antri">Koreksi menunggu</span>' : `<button class="btn sm ghost" data-kor="${e.id}">${icon('edit')}Koreksi</button>`) }]),
    ], f) : empty('Belum ada pengeluaran pada periode ini.');
  };
  const openForm = (row) => modal({
    title: row ? 'Ubah Pengeluaran' : 'Catat Pengeluaran', body: (row ? '' : autoNote) + fieldsHTML(fieldsFor(row), row || { tanggal: today() }),
    onSubmit: async (d) => {
      if (d.mechanicId !== undefined) d.mechanicNama = mechanics.find((m) => m.id === d.mechanicId)?.nama || '';
      const sumber = d.sumber; delete d.sumber;
      const fromLaci = !row && d.metode === 'Tunai' && (isKasir() || sumber === 'laci');
      if (fromLaci && isKasir() && !kasReady()) return false;
      if (fromLaci && !S.kas) { toast('Kas sedang tutup — pilih sumber "Dana Management" atau buka kas dulu', 'err'); return false; }
      if (fromLaci) { d.dariKas = true; d.kasId = S.kas.id; }
      if (row) { await db.update('expenses', row.id, d); Object.assign(row, d); }
      else { const rec = { ...d, oleh: S.staff?.nama || '', olehUid: S.user.uid }; const id = await db.add('expenses', rec); rows.push({ id, ...rec, createdAt: nowISO() }); }
      audit(row ? 'Ubah pengeluaran' : 'Catat pengeluaran', `${d.kategori} · ${rp(d.jumlah)}`, row ? diffText(row, d, ['tanggal', 'kategori', 'jumlah', 'keterangan']) : d.keterangan || '');
      draw(); toast('Pengeluaran tersimpan');
    },
  });
  $('#btnAdd').onclick = () => openForm();
  $('#q').oninput = draw; $('#fCat').onchange = draw;
  $('#list').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const row = rows.find((r) => r.id === (b.dataset.edit || b.dataset.del || b.dataset.kor)); if (!row) return;
    if (b.dataset.kor) return expenseCorrection(row, async () => { await loadPend(); draw(); });
    if (b.dataset.edit) openForm(row);
    else if (await confirmDelete(`Hapus pengeluaran ${rp(row.jumlah)} (${row.kategori})?`)) {
      await db.remove('expenses', row.id); rows.splice(rows.indexOf(row), 1); audit('Hapus pengeluaran', `${row.kategori} · ${rp(row.jumlah)}`, `${row.tanggal} · ${row.keterangan || ''}`); draw(); toast('Dihapus');
    }
  };
  bindPeriod(draw);
  draw();
}

/* =========================================================
   KOMISI MEKANIK
   ========================================================= */
async function pageKomisi() {
  if (!isAdmin()) { setTitle('Komisi Tim'); view.innerHTML = empty('Halaman ini khusus admin.'); return; }
  setTitle('Komisi Tim', `<a class="btn" href="#mekanik">${icon('user')}<span>Atur persentase</span></a>`);
  const [mechanics, expenses, pay] = await Promise.all([db.list('mechanics'), db.find('expenses', [['kategori', 'in', ['Komisi Tim', 'Gaji Karyawan']]]), loadPayroll()]);
  mechanics.forEach((m) => { if (pay[payKeyMek(m.id)] !== undefined) m.gajiPokok = pay[payKeyMek(m.id)]; });
  const mechMap = Object.fromEntries(mechanics.map((m) => [m.id, m]));
  view.innerHTML = periodPicker('month') + '<div id="kom"></div>';
  let data = [], orders = [], loadedKey = '';

  const draw = async () => {
    const f0 = $('#dFrom').value, t0 = $('#dTo').value;
    if (loadedKey !== f0 + t0) {
      $('#kom').innerHTML = '<div class="loading"><div class="spinner"></div></div>';
      try { const [a0, a1] = rangeISO(f0, t0); orders = await db.find('orders', [['paidAt', '>=', a0], ['paidAt', '<=', a1]]); loadedKey = f0 + t0; }
      catch (e) { $('#kom').innerHTML = errHTML(e); return; }
    }
    const from = $('#dFrom').value, to = $('#dTo').value;
    const paid = orders.filter((o) => o.status === 'lunas' && o.mechanicId && dayKey(o.paidAt) >= from && dayKey(o.paidAt) <= to);
    data = mechanics.map((m) => {
      const os = paid.filter((o) => o.mechanicId === m.id).map((o) => ({ o, k: komisiOf(o, mechMap) }));
      const dibayar = sum(expenses.filter((e) => e.kategori === 'Komisi Tim' && e.mechanicId === m.id && e.periodeFrom >= from && e.periodeTo <= to), (e) => e.jumlah);
      const total = sum(os, (x) => x.k.nilai);
      return { m, os, n: os.length, jasa: sum(os, (x) => x.k.jasa), part: sum(os, (x) => x.k.part), total, dibayar, sisa: Math.max(0, total - dibayar) };
    }).filter((r) => r.n || r.dibayar || r.m.aktif !== false).sort((a, b) => b.total - a.total);
    const T = sum(data, (r) => r.total), P = sum(data, (r) => r.dibayar);
    $('#kom').innerHTML = `
      <div class="kpis">
        ${kpi('Total komisi', rp(T), 'percent', `${fmtDate(from)} – ${fmtDate(to)}`, true)}
        ${kpi('Sudah dibayar', rp(P), 'check')}
        ${kpi('Belum dibayar', rp(Math.max(0, T - P)), 'clock')}
        ${kpi('Unit dikerjakan', num(sum(data, (r) => r.n)), 'wrench')}
      </div>
      <div class="kom-grid">${data.map((r, i) => `
        <article class="card kom">
          <div class="kom-head"><div class="avatar">${esc(r.m.nama.charAt(0))}</div><div><b>${esc(r.m.nama)}</b><small>${esc(UNITS[bagianOf(r.m)].staff)} · ${num(r.m.komisiJasa)}% layanan${Number(r.m.komisiPart) ? ' · ' + num(r.m.komisiPart) + '% part' : ''}</small></div>
            ${r.sisa > 0 ? '<span class="chip s-kerja">Belum lunas</span>' : r.total > 0 ? '<span class="chip s-selesai">Lunas</span>' : ''}</div>
          <div class="kom-big">${rp(r.total)}</div>
          <div class="pl">
            <div class="pl-row"><span>${r.n} tagihan · layanan ${rp(r.jasa)}</span><span></span></div>
            ${r.part ? `<div class="pl-row"><span>Sparepart ${rp(r.part)}</span><span></span></div>` : ''}
            <div class="pl-row"><span>Sudah dibayar</span><span>${rp(r.dibayar)}</span></div>
            <div class="pl-row sub"><span>Sisa</span><span>${rp(r.sisa)}</span></div>
          </div>
          <div class="btn-row wrap">
            <button class="btn sm primary" data-k="pay" data-i="${i}" ${r.sisa > 0 ? '' : 'disabled'}>${icon('cash')}Bayar</button>
            <button class="btn sm" data-k="det" data-i="${i}">${icon('receipt')}Rincian</button>
            <button class="btn sm" data-k="pdf" data-i="${i}">${icon('download')}PDF</button>
            ${r.m.hp ? `<button class="btn sm wa" data-k="wa" data-i="${i}">${icon('chat')}Slip WA</button>` : ''}
          </div>
        </article>`).join('') || empty('Belum ada mekanik.')}</div>
      <p class="muted small">Komisi dihitung dari transaksi <b>lunas</b> pada periode ini, memakai persentase yang berlaku saat pembayaran. Pembayaran komisi otomatis tercatat di Pengeluaran (kategori Komisi Tim).<br>Pada hari gajian, komisi dibayar bersama gaji di <a href="#penggajian">Penggajian</a>. Menu ini untuk melihat rincian, atau membayar komisi di luar jadwal gajian (otomatis dikurangkan saat gajian).</p>`;
  };

  const slipText = (r) => {
    const from = $('#dFrom').value, to = $('#dTo').value;
    return `*SLIP KOMISI MEKANIK*\n${S.settings.nama}\n\nNama: ${r.m.nama}\nPeriode: ${fmtDate(from)} – ${fmtDate(to)}\n\n`
      + r.os.map((x) => `• ${fmtDate(x.o.paidAt)} ${x.o.nopol || x.o.no} — ${rp(x.k.nilai)}`).join('\n')
      + `\n\nTagihan: ${r.n}\nLayanan: ${rp(r.jasa)} × ${num(r.m.komisiJasa)}%${r.part ? `\nSparepart: ${rp(r.part)} × ${num(r.m.komisiPart)}%` : ''}\n*Total komisi: ${rp(r.total)}*\nSudah dibayar: ${rp(r.dibayar)}\nSisa: ${rp(r.sisa)}\n\nTerima kasih atas kerja kerasnya! 💪`;
  };

  $('#kom').onclick = (e) => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    const r = data[+b.dataset.i];
    if (b.dataset.k === 'wa') window.open(waLink(r.m.hp, slipText(r)), '_blank', 'noopener');
    if (b.dataset.k === 'pdf') downloadMechPDF(r.m, $('#dFrom').value, $('#dTo').value, orders, expenses, b);
    if (b.dataset.k === 'det') modal({
      title: 'Rincian Komisi — ' + r.m.nama, hideSubmit: true, wide: true,
      body: r.os.length ? table([
        { label: 'Tanggal', render: (x) => `${fmtDate(x.o.paidAt)}<div class="muted small">${esc(x.o.no)}</div>` },
        { label: 'Transaksi', render: (x) => (x.o.nopol ? plate(x.o.nopol) : esc(x.o.no)) },
        { label: 'Layanan', cls: 'r', render: (x) => `${rp(x.k.jasa)}<div class="muted small">${num(x.k.jasaPct)}%</div>` },
        { label: 'Part', cls: 'r', render: (x) => `${rp(x.k.part)}<div class="muted small">${num(x.k.partPct)}%</div>` },
        { label: 'Komisi', cls: 'r', render: (x) => `<b>${rp(x.k.nilai)}</b>` },
      ], r.os) : '<p class="muted">Tidak ada transaksi pada periode ini.</p>',
    });
    if (b.dataset.k === 'pay') {
      const from = $('#dFrom').value, to = $('#dTo').value;
      modal({
        title: 'Bayar Komisi — ' + r.m.nama, submit: 'Simpan pembayaran',
        body: `<div class="pay-total"><span>Sisa komisi ${fmtDate(from)} – ${fmtDate(to)}</span><strong>${rp(r.sisa)}</strong></div>` + fieldsHTML([
          { name: 'jumlah', label: 'Jumlah dibayar (Rp)', type: 'number', step: 500, required: true, attrs: 'min="1"' },
          { name: 'tanggal', label: 'Tanggal bayar', type: 'date', required: true },
          { name: 'metode', label: 'Metode', type: 'select', options: ['Tunai', 'Transfer', 'QRIS'] },
          { name: 'keterangan', label: 'Catatan', full: true },
        ], { jumlah: r.sisa, tanggal: today(), keterangan: `Komisi ${r.m.nama} ${fmtDate(from)} – ${fmtDate(to)}` }),
        onSubmit: async (d) => {
          const exp = { ...d, olehUid: S.user.uid, kategori: 'Komisi Tim', mechanicId: r.m.id, mechanicNama: r.m.nama, periodeFrom: from, periodeTo: to, oleh: S.staff?.nama || '' };
          const id = await db.add('expenses', exp);
          expenses.push({ id, ...exp });
          audit('Bayar komisi tim', r.m.nama, `${rp(d.jumlah)} · periode ${from} s/d ${to}`);
          draw(); toast(`Komisi ${r.m.nama} ${rp(d.jumlah)} dibayar & dicatat`);
        },
      });
    }
  };
  bindPeriod(draw);
  draw();
}


/* =========================================================
   PORTAL MEKANIK (hanya data milik mekanik yang login)
   ========================================================= */
function mechData(mech, from, to, orders, expenses) {
  const mm = { [mech.id]: mech };
  const inRange = (iso) => { const k = dayKey(iso); return k >= from && k <= to; };
  const lunas = orders.filter((o) => o.status === 'lunas' && inRange(o.paidAt));
  const shown = orders.filter((o) => o.status !== 'batal' && (inRange(o.createdAt) || inRange(o.paidAt)))
    .sort((a, b) => (a.paidAt || a.createdAt || '').localeCompare(b.paidAt || b.createdAt || ''));
  const rows = shown.map((o) => {
    const k = komisiOf(o, mm);
    return {
      o, tanggal: o.paidAt || o.selesaiAt || o.createdAt, no: o.no, nopol: o.nopol, kendaraan: o.kendaraan, konsumen: o.customerNama,
      pekerjaan: (o.items || []).filter((i) => JASA_TYPES.includes(i.type)).map((i) => i.nama).join(', ') || o.keluhan || '-',
      status: STATUS[o.status]?.label || o.status, jasa: k.jasa, komisi: o.status === 'lunas' ? k.nilai : 0, estKomisi: k.nilai,
    };
  });
  const payments = expenses.filter((e) => e.tanggal >= from && e.tanggal <= to).sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  const ks = lunas.map((o) => komisiOf(o, mm));
  // gaji pokok dihitung proporsional jumlah bulan dalam periode (minimal 1 bulan)
  const months = Math.max(1, (new Date(to).getFullYear() - new Date(from).getFullYear()) * 12 + new Date(to).getMonth() - new Date(from).getMonth() + 1);
  const summary = {
    unit: lunas.length, jasa: sum(ks, (k) => k.jasa), part: sum(ks, (k) => k.part), komisi: sum(ks, (k) => k.nilai),
    gajiPokok: (Number(mech.gajiPokok) || 0) * months, dibayar: sum(payments, (p) => p.jumlah),
  };
  return { rows, payments, summary };
}

async function downloadMechPDF(mech, from, to, orders, expenses, btn) {
  if (btn) btn.disabled = true;
  try {
    const mine = orders.filter((o) => o.mechanicId === mech.id);
    const pays = expenses.filter((e) => e.mechanicId === mech.id);
    const d = mechData(mech, from, to, mine, pays);
    const blob = await mechanicReportPDF({ bengkel: S.settings, mech, from, to, ...d });
    download(`Laporan-Mekanik-${mech.nama.replace(/\s+/g, '-')}-${from}_${to}.pdf`, blob, 'application/pdf', false);
    toast('PDF diunduh');
  } catch (e) { toast(e.message, 'err'); } finally { if (btn) btn.disabled = false; }
}

async function myMechanic() {
  const mid = S.staff?.mechanicId;
  if (!mid) throw new Error('Akun mekanik belum terhubung ke data mekanik. Hubungi management.');
  const [mech, pay] = await Promise.all([db.get('mechanics', mid), db.get('payroll', payKeyMek(mid)).catch(() => null)]);
  const m = mech || { id: mid, nama: S.staff.nama };
  if (pay) m.gajiPokok = Number(pay.gajiPokok) || 0;
  return m;
}

function mekOrderModal(o, mech) {
  const k = komisiOf(o, { [mech.id]: mech });
  modal({
    title: o.no, hideSubmit: true,
    body: `<div class="wo-head"><div class="wo-id">${o.nopol ? plate(o.nopol) : unitBadge(unitOf(o))}<div><div class="big">${esc(o.kendaraan || o.customerNama || '-')}</div><div class="muted small">Masuk ${fmtDT(o.createdAt)}</div></div></div>${chipO(o)}</div>
      <dl class="info-list"><dt>Konsumen</dt><dd>${esc(o.customerNama || '-')}</dd><dt>Kilometer</dt><dd>${o.km ? num(o.km) + ' km' : '-'}</dd>
        <dt>Keluhan</dt><dd class="pre">${esc(o.keluhan || '-')}</dd><dt>Estimasi selesai</dt><dd>${o.estimasi ? fmtDT(o.estimasi) : '-'}</dd>
        ${o.catatan ? `<dt>Catatan</dt><dd class="pre">${esc(o.catatan)}</dd>` : ''}</dl>
      <div class="mek-items">${(o.items || []).map((i) => `<div><span class="tag ${i.type}">${TYPE_LABEL[i.type] || i.type}</span> ${esc(i.nama)} <b>×${num(i.qty)}</b>${JASA_TYPES.includes(i.type) ? `<span class="r">${rp(i.qty * i.harga)}</span>` : ''}</div>`).join('') || '<p class="muted small">Belum ada item pekerjaan.</p>'}</div>
      <div class="pay-change"><span>${o.status === 'lunas' ? 'Komisi Anda' : 'Estimasi komisi (setelah lunas)'}</span><strong>${rp(k.nilai)}</strong></div>`,
  });
}

async function pageMekHome() {
  const mech = await myMechanic();
  setTitle('Beranda', '<span class="live"><i></i>Live</span>');
  const t = today(), first = t.slice(0, 8) + '01';
  const jam = new Date().getHours();
  view.innerHTML = `<div class="greet"><h2>${jam < 11 ? 'Selamat pagi' : jam < 15 ? 'Selamat siang' : jam < 18 ? 'Selamat sore' : 'Selamat malam'}, ${esc(mech.nama.split(' ')[0])}</h2>
    <p class="muted">${new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div><div id="mh"><div class="loading"><div class="spinner"></div></div></div>`;
  const thisMonth = t.slice(0, 7);
  // Realtime hanya untuk pekerjaan aktif; transaksi lunas bulan ini dibaca per pembaruan
  S.unsub = db.watchQ('orders', [['mechanicId', '==', mech.id], ['aktif', '==', true]], async (activeRows) => {
    const box = $('#mh'); if (!box) return;
    let monthRows = [], idxErr = null;
    try { monthRows = await db.find('orders', [['mechanicId', '==', mech.id], ['bulanBayar', '==', thisMonth]]); }
    catch (e) { idxErr = e; }
    const orders = [...activeRows, ...monthRows.filter((o) => !activeRows.some((x) => x.id === o.id))];
    const d = mechData(mech, first, t, orders, []);
    const aktif = orders.filter((o) => ['antri', 'dikerjakan'].includes(o.status)).sort((a, b) => (a.status === 'dikerjakan' ? -1 : 1) - (b.status === 'dikerjakan' ? -1 : 1) || (a.createdAt || '').localeCompare(b.createdAt || ''));
    const siap = orders.filter((o) => o.status === 'selesai');
    const hariIni = orders.filter((o) => ['selesai', 'lunas'].includes(o.status) && dayKey(o.selesaiAt || o.paidAt) === t);
    const recent = orders.filter((o) => o.status === 'lunas').sort((a, b) => (b.paidAt || '').localeCompare(a.paidAt || '')).slice(0, 6);
    box.innerHTML = (idxErr ? errHTML(idxErr) : '') + `
      <div class="kpis">
        ${kpi('Komisi bulan ini', idxErr ? '–' : rp(d.summary.komisi), 'percent', idxErr ? 'gagal memuat, coba muat ulang' : `${d.summary.unit} tagihan lunas`, true)}
        ${kpi('Sedang dikerjakan', aktif.filter((o) => o.status === 'dikerjakan').length, 'wrench', `${aktif.filter((o) => o.status === 'antri').length} antre untuk Anda`)}
        ${kpi('Selesai hari ini', hariIni.length, 'check', `${siap.length} menunggu diambil`)}
        ${kpi('Perkiraan penghasilan', rp(d.summary.gajiPokok + d.summary.komisi), 'wallet', 'gaji pokok + komisi bulan ini')}
      </div>
      <div class="cols">
        <section class="card"><div class="card-head"><h2>Pekerjaan Aktif</h2><a href="#pekerjaan">Semua →</a></div>
          ${aktif.length ? `<div class="queue">${aktif.map((o) => `<button type="button" class="q-item as-btn" data-o="${o.id}" style="--c:${STATUS[o.status].color}">${plate(o.nopol)}<div class="q-main"><b>${esc(o.kendaraan || '-')}</b><small>${esc(o.customerNama || '')}</small><small class="q-kel">${esc(o.keluhan || (o.items || []).map((i) => i.nama).join(', '))}</small></div><div class="q-side">${chipO(o)}<small>${timeAgo(o.createdAt)}</small></div></button>`).join('')}</div>` : empty('Tidak ada pekerjaan aktif. Mantap!')}
        </section>
        <section class="card"><div class="card-head"><h2>Selesai Terakhir</h2><a href="#penghasilan">Komisi →</a></div>
          ${recent.length ? `<ul class="mini-list">${recent.map((o) => `<li><span>${esc(o.nopol || o.no)} · ${esc(o.kendaraan || o.customerNama || '')}<small>${esc(o.customerNama || '')} · ${fmtDate(o.paidAt)}</small></span><b>${rp(komisiOf(o, { [mech.id]: mech }).nilai)}</b></li>`).join('')}</ul>` : '<p class="muted small">Belum ada servis lunas.</p>'}
        </section>
      </div>`;
    $$('[data-o]', box).forEach((b) => (b.onclick = () => mekOrderModal(orders.find((o) => o.id === b.dataset.o), mech)));
  }, (e) => { const box = $('#mh'); if (box) box.innerHTML = errHTML(e); });
}

async function pageMekJobs() {
  const mech = await myMechanic();
  setTitle('Pekerjaan Saya', `<span class="live"><i></i>Live</span><button class="btn" id="pdfBtn">${icon('download')}<span>PDF</span></button>`);
  view.innerHTML = periodPicker('today') + `<div class="tabs" id="tabs"></div><div class="card flush" id="list"><div class="loading"><div class="spinner"></div></div></div>`;
  let orders = [], tab = 'semua';
  const TABS = [['semua', 'Semua'], ['aktif', 'Aktif'], ['selesai', 'Selesai'], ['lunas', 'Lunas']];
  const draw = () => {
    if (!$('#list')) return;
    const from = $('#dFrom').value, to = $('#dTo').value;
    const d = mechData(mech, from, to, orders, []);
    const match = (r) => tab === 'semua' || (tab === 'aktif' ? ['antri', 'dikerjakan'].includes(r.o.status) : r.o.status === tab);
    const rows = d.rows.filter(match).reverse();
    $('#tabs').innerHTML = TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}<span>${d.rows.filter((r) => k === 'semua' || (k === 'aktif' ? ['antri', 'dikerjakan'].includes(r.o.status) : r.o.status === k)).length}</span></button>`).join('');
    $('#list').innerHTML = rows.length ? table([
      { label: 'Tanggal', render: (r) => `${fmtDate(r.tanggal)}<div class="muted small">${esc(r.no)}</div>` },
      { label: 'Kendaraan', render: (r) => `${plate(r.nopol)}<div class="small">${esc(r.kendaraan || '')}</div>` },
      { label: 'Konsumen', render: (r) => esc(r.konsumen || '-') },
      { label: 'Pekerjaan', render: (r) => `<span class="small">${esc(r.pekerjaan)}</span>` },
      { label: 'Status', render: (r) => chip(r.o.status) },
      { label: 'Komisi', cls: 'r', render: (r) => (r.o.status === 'lunas' ? `<b>${rp(r.komisi)}</b>` : `<span class="muted">${rp(r.estKomisi)}*</span>`) },
    ], rows, { rowHref: (r) => '#pekerjaan/' + r.o.id }) + '<p class="muted small pad">* estimasi, komisi dihitung setelah servis lunas.</p>' : empty('Tidak ada pekerjaan pada periode ini.');
  };
  $('#tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; draw(); } };
  const sub = () => {
    S.unsub?.();
    const ms = monthsBetween($('#dFrom').value, $('#dTo').value);
    S.unsub = watchMechMonths(mech.id, 'bulanMasuk', ms, (list) => { orders = list; draw(); }, (e) => { if ($('#list')) $('#list').innerHTML = errHTML(e); });
  };
  bindPeriod(sub);
  // buka detail tanpa pindah halaman
  $('#list').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-href]'); if (!tr) return;
    e.stopPropagation();
    const o = orders.find((x) => x.id === tr.dataset.href.split('/')[1]); if (o) mekOrderModal(o, mech);
  });
  $('#pdfBtn').onclick = async (e) => {
    const exps = await db.query('expenses', 'mechanicId', mech.id).catch(() => []);
    downloadMechPDF(mech, $('#dFrom').value, $('#dTo').value, orders, exps, e.currentTarget);
  };
  sub();
}

async function pageMekPay() {
  const mech = await myMechanic();
  setTitle('Gaji & Komisi', `<button class="btn primary" id="pdfBtn">${icon('download')}<span>Unduh PDF</span></button>`);
  const exps = await db.query('expenses', 'mechanicId', mech.id).catch(() => []);
  view.innerHTML = periodPicker('month') + '<div id="mp"><div class="loading"><div class="spinner"></div></div></div>';
  let orders = [];
  const draw = () => {
    const box = $('#mp'); if (!box) return;
    const from = $('#dFrom').value, to = $('#dTo').value;
    const d = mechData(mech, from, to, orders, exps), s = d.summary;
    const lunasRows = d.rows.filter((r) => r.o.status === 'lunas').reverse();
    const sisa = Math.max(0, s.gajiPokok + s.komisi - s.dibayar);
    box.innerHTML = `
      <div class="kpis">
        ${kpi('Total penghasilan', rp(s.gajiPokok + s.komisi), 'wallet', `${fmtDate(from)} – ${fmtDate(to)}`, true)}
        ${kpi('Gaji pokok', rp(s.gajiPokok), 'user', `${rp(mech.gajiPokok)} / bulan`)}
        ${kpi('Komisi', rp(s.komisi), 'percent', `${num(mech.komisiJasa)}% layanan${Number(mech.komisiPart) ? ' · ' + num(mech.komisiPart) + '% part' : ''} · ${s.unit} unit`)}
        ${kpi('Sudah diterima', rp(s.dibayar), 'check', `sisa ${rp(sisa)}`)}
      </div>
      <div class="grid-2 top0">
        <section class="card"><div class="card-head"><h2>Rincian Penghasilan</h2></div>
          <div class="pl">
            <div class="pl-row"><span>Gaji pokok</span><span>${rp(s.gajiPokok)}</span></div>
            <div class="pl-row"><span>Komisi layanan (${rp(s.jasa)} × ${num(mech.komisiJasa)}%)</span><span>${rp(Math.round(s.jasa * (Number(mech.komisiJasa) || 0) / 100))}</span></div>
            ${Number(mech.komisiPart) ? `<div class="pl-row"><span>Komisi sparepart (${rp(s.part)} × ${num(mech.komisiPart)}%)</span><span>${rp(Math.round(s.part * Number(mech.komisiPart) / 100))}</span></div>` : ''}
            <div class="pl-row sub"><span>Total penghasilan</span><span>${rp(s.gajiPokok + s.komisi)}</span></div>
            <div class="pl-row minus"><span>Sudah diterima</span><span>− ${rp(s.dibayar)}</span></div>
            <div class="pl-row grand pos"><span>Sisa</span><span>${rp(sisa)}</span></div>
          </div>
          <p class="muted small">Komisi dihitung dari persentase yang berlaku saat servis dibayar.</p>
        </section>
        <section class="card flush"><div class="card-head pad"><h2>Pembayaran Diterima</h2></div>
          ${d.payments.length ? table([
            { label: 'Tanggal', render: (p) => fmtDate(p.tanggal) },
            { label: 'Jenis', render: (p) => `<span class="tag">${esc(p.kategori)}</span>` },
            { label: 'Keterangan', render: (p) => `<span class="small">${esc(p.keterangan || '-')}</span>` },
            { label: 'Jumlah', cls: 'r', render: (p) => `<b>${rp(p.jumlah)}</b>` },
          ], d.payments) : '<p class="muted small pad">Belum ada pembayaran pada periode ini.</p>'}
        </section>
      </div>
      <section class="card flush"><div class="card-head pad"><h2>Komisi per Motor</h2></div>
        ${lunasRows.length ? table([
          { label: 'Tanggal', render: (r) => `${fmtDate(r.tanggal)}<div class="muted small">${esc(r.no)}</div>` },
          { label: 'Kendaraan', render: (r) => `${plate(r.nopol)}<div class="small">${esc(r.kendaraan || '')}</div>` },
          { label: 'Konsumen', render: (r) => esc(r.konsumen || '-') },
          { label: 'Layanan', cls: 'r', render: (r) => rp(r.jasa) },
          { label: 'Komisi', cls: 'r', render: (r) => `<b>${rp(r.komisi)}</b>` },
        ], lunasRows) : empty('Belum ada servis lunas pada periode ini.')}
      </section>`;
  };
  const sub = () => {
    S.unsub?.();
    const ms = monthsBetween($('#dFrom').value, $('#dTo').value);
    S.unsub = watchMechMonths(mech.id, 'bulanBayar', ms, (list) => { orders = list; draw(); }, (e) => { if ($('#mp')) $('#mp').innerHTML = errHTML(e); });
  };
  bindPeriod(sub);
  $('#pdfBtn').onclick = (e) => downloadMechPDF(mech, $('#dFrom').value, $('#dTo').value, orders, exps, e.currentTarget);
  sub();
}

async function pageMekAccount() {
  const mech = await myMechanic().catch(() => ({ nama: S.staff?.nama }));
  setTitle('Akun Saya');
  view.innerHTML = `<div class="cols"><section class="card"><h2>Akun Saya</h2>
    <dl class="info-list"><dt>Nama</dt><dd>${esc(mech.nama || '-')}</dd><dt>Email</dt><dd>${esc(S.user.email || '-')}</dd><dt>Peran</dt><dd>Mekanik</dd>
    ${mech.spesialis ? `<dt>Keahlian</dt><dd>${esc(mech.spesialis)}</dd>` : ''}</dl>
    <div class="btn-row wrap"><button class="btn sm" id="resetPw">${icon('edit')}Ganti kata sandi (via email)</button>
    <button class="btn sm" data-theme-toggle>Mode terang / gelap</button>
    <button class="btn sm" data-install ${canInstall() ? '' : 'hidden'}>${icon('download')}Install aplikasi</button></div></section>
    <section class="card about"><img src="logo-dark.png" data-logo alt=""><p class="muted small">AM Doorsmeer v${VERSION}<br>Copyright © SRISP 2026</p></section></div>`;
  $$('img[data-logo]', view).forEach((i) => (i.src = document.documentElement.dataset.theme === 'light' ? 'logo-light.png' : 'logo-dark.png'));
  $('#resetPw').onclick = async () => { try { await db.resetPassword(S.user.email); toast('Tautan ganti kata sandi dikirim ke ' + S.user.email); } catch (e) { toast(e.message, 'err'); } };
}

/* =========================================================
   JEJAK AKTIVITAS (audit log) — khusus Admin & Management
   ========================================================= */
const RISKY = /hapus|batalkan|harga|diskon|cabut|stok|profil|login|akun|staf|cadangan/i;
async function pageAudit() {
  if (!isAdmin()) { setTitle('Aktivitas'); view.innerHTML = empty('Halaman ini khusus admin.'); return; }
  setTitle('Jejak Aktivitas', '<span class="ro-badge">Tidak bisa diubah / dihapus</span>');
  view.innerHTML = periodPicker('today') + `<div class="toolbar">
      <div class="search">${icon('search')}<input id="q" type="search" placeholder="Cari aksi, nama, no. WO, no. polisi…"></div>
      <select id="fUser" class="inline-select"><option value="">Semua pengguna</option></select>
      <label class="check"><input type="checkbox" id="fRisk"> Hanya aksi sensitif</label></div>
    <div class="card flush" id="list"></div>`;
  let rows = [], key = '';
  const draw = async () => {
    const from = $('#dFrom').value, to = $('#dTo').value;
    if (key !== from + to) {
      $('#list').innerHTML = '<div class="loading"><div class="spinner"></div></div>';
      try { const [a0, a1] = rangeISO(from, to); rows = await db.find('auditLogs', [['at', '>=', a0], ['at', '<=', a1]]); key = from + to; }
      catch (e) { $('#list').innerHTML = errHTML(e); return; }
      rows.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
      const sel = $('#fUser').value;
      const users = [...new Map(rows.map((r) => [r.uid, `${showName(r.nama)} (${roleLabel(r.role)})`])).entries()];
      $('#fUser').innerHTML = '<option value="">Semua pengguna</option>' + users.map(([u, n]) => `<option value="${esc(u)}" ${u === sel ? 'selected' : ''}>${esc(n)}</option>`).join('');
    }
    const q = $('#q').value.trim().toLowerCase(), u = $('#fUser').value, risk = $('#fRisk').checked;
    const f = rows.filter((r) => (!u || r.uid === u) && (!risk || RISKY.test(r.aksi)) && (!q || `${r.aksi} ${r.target} ${r.detail} ${r.nama}`.toLowerCase().includes(q)));
    $('#list').innerHTML = f.length ? table([
      { label: 'Waktu', render: (r) => `<b>${fmtDT(r.at)}</b><div class="muted small">${timeAgo(r.at)}</div>` },
      { label: 'Pengguna', render: (r) => `${esc(showName(r.nama))}<div class="muted small">${roleLabel(r.role)}</div>` },
      { label: 'Aksi', render: (r) => `<b class="${RISKY.test(r.aksi) ? 'low' : ''}">${esc(r.aksi)}</b><div class="small">${esc(r.target || '')}</div>` },
      { label: 'Detail', render: (r) => `<span class="small muted">${esc(r.detail || '')}</span>` },
    ], f) + `<p class="muted small pad">${f.length} aktivitas. Catatan ini otomatis dibuat aplikasi dan tidak dapat diubah atau dihapus oleh siapa pun.</p>` : empty('Tidak ada aktivitas pada periode ini.');
  };
  $('#q').oninput = draw; $('#fUser').onchange = draw; $('#fRisk').onchange = draw;
  bindPeriod(draw);
  draw();
}

/* =========================================================
   PANDUAN PENGGUNAAN (sesuai peran yang login)
   ========================================================= */
function guideFor() {
  const ok = (roles) => roles.includes('all') || (isMekanik() ? roles.includes('mekanik') : roles.includes('office') || (isAdmin() && roles.includes('admin')) || (isKasir() && roles.includes('kasir')));
  return GUIDE.filter((g) => ok(g.roles));
}
function guideHTML(g, open = false) {
  const tmp = document.createElement('div');
  tmp.innerHTML = g.html;
  if (!isAdmin()) tmp.querySelectorAll('[data-role="admin"]').forEach((el) => el.remove());
  return `<details class="g-sec" id="g-${g.id}" ${open ? 'open' : ''}><summary>${icon(g.icon)}<span>${esc(g.title)}</span>${icon('back')}</summary><div class="g-body">${tmp.innerHTML}</div></details>`;
}
async function pageGuide(sec) {
  setTitle('Panduan', `<button class="btn" id="gPrint">${icon('printer')}<span>Cetak / PDF</span></button>`);
  const list = guideFor();
  view.innerHTML = `
    <div class="g-intro card">
      <div>${icon('help')}</div>
      <div><h2>Panduan ${isMekanik() ? 'Mekanik' : roleLabel(S.staff?.role)}</h2>
      <p class="muted small">Ketuk judul untuk membuka. Tombol <b>?</b> di pojok kanan atas setiap halaman langsung membuka panduan halaman tersebut.</p></div>
    </div>
    <div class="toolbar"><div class="search">${icon('search')}<input id="gq" type="search" placeholder="Cari di panduan, mis. stok, kuitansi, komisi…"></div>
      <button class="btn sm" id="gAll">Buka semua</button></div>
    <div id="gList" class="g-list">${list.map((g, i) => guideHTML(g, g.id === sec || (!sec && i === 0))).join('')}</div>
    <p class="muted small center">AM Doorsmeer v${VERSION} · Copyright © SRISP 2026</p>`;
  if (sec) setTimeout(() => $('#g-' + sec)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  $('#gq').oninput = (e) => {
    const q = e.target.value.trim().toLowerCase();
    $$('.g-sec').forEach((d) => { const hit = !q || d.textContent.toLowerCase().includes(q); d.hidden = !hit; if (q && hit) d.open = true; });
  };
  $('#gAll').onclick = (e) => { const open = e.target.textContent === 'Buka semua'; $$('.g-sec').forEach((d) => (d.open = open)); e.target.textContent = open ? 'Tutup semua' : 'Buka semua'; };
  $('#gPrint').onclick = () => {
    $('#print-area').innerHTML = `<div class="guide-print"><div class="gp-head"><img src="logo.png" alt=""><div><b>PANDUAN PENGGUNAAN</b><br>${esc(S.settings.nama || 'AM Doorsmeer')} · Peran: ${isMekanik() ? 'Mekanik' : roleLabel(S.staff?.role)} · v${VERSION}</div></div>
      ${list.map((g) => { const t = document.createElement('div'); t.innerHTML = g.html; if (!isAdmin()) t.querySelectorAll('[data-role="admin"]').forEach((el) => el.remove()); return `<section><h3>${esc(g.title)}</h3>${t.innerHTML}</section>`; }).join('')}
      <p class="gp-foot">Copyright © SRISP 2026</p></div>`;
    const img = $('#print-area img');
    const go = () => setTimeout(() => window.print(), 80);
    img.complete ? go() : (img.onload = img.onerror = go);
  };
}

/* =========================================================
   PENGGAJIAN (gaji pokok semua karyawan)
   Pola: gaji pokok bulanan (semua karyawan) + komisi (khusus mekanik, menu Komisi)
         + bonus/tunjangan − potongan/kasbon saat membayar.
   Data gaji pokok disimpan di koleksi payroll (rahasia):
     payroll/{uid}           → kasir/admin
     payroll/mek_{mechanicId} → mekanik
   ========================================================= */
const payKeyMek = (mid) => 'mek_' + mid;
const monthName = (m) => (m ? new Date(m + '-01T00:00:00').toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }) : '-');
const isSalary = (e) => e.kategori === 'Gaji Karyawan';
const salaryMonth = (e) => e.periodeBulan || String(e.tanggal || '').slice(0, 7);

async function loadPayroll() {
  if (!isAdmin()) return {};
  const list = await db.list('payroll').catch(() => []);
  return Object.fromEntries(list.map((p) => [p.id, Number(p.gajiPokok) || 0]));
}

// Daftar karyawan yang digaji: kasir & admin (bukan Management) + mekanik
async function employees() {
  const [staff, mechanics, pay] = await Promise.all([db.list('staff'), db.list('mechanics'), loadPayroll()]);
  const people = [
    ...staff.filter((s) => ['staf', 'admin'].includes(s.role)).map((s) => ({ key: s.id, nama: showName(s.nama), peran: roleLabel(s.role), staffUid: s.id, hp: s.hp || '', email: s.email || '' })),
    ...mechanics.map((m) => ({ key: payKeyMek(m.id), nama: m.nama, peran: 'Mekanik', mechanicId: m.id, hp: m.hp || '', aktif: m.aktif !== false, fallback: Number(m.gajiPokok) || 0 })),
  ];
  people.forEach((p) => { p.gajiPokok = pay[p.key] ?? p.fallback ?? 0; });
  return people;
}

async function downloadSlip(person, month, payments, btn) {
  if (btn) btn.disabled = true;
  try {
    const blob = await salarySlipPDF({ bengkel: S.settings, nama: person.nama, peran: person.peran, bulan: month, bulanLabel: monthName(month), gajiPokok: person.gajiPokok, komisiInfo: person.komisiInfo || null, payments });
    download(`Slip-Gaji-${person.nama.replace(/\s+/g, '-')}-${month}.pdf`, blob, 'application/pdf', false);
  } catch (e) { toast(e.message, 'err'); } finally { if (btn) btn.disabled = false; }
}

// Hari gajian: tanggal di Pengaturan (default 30); bulan pendek → hari terakhir bulan itu
const lastDayOf = (m) => new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
const paydayOf = (m) => Math.min(Number(S.settings.tanggalGajian) || 30, lastDayOf(m));
const monthRange = (m) => [m + '-01', m + '-' + String(lastDayOf(m)).padStart(2, '0')];
const isKomisi = (e) => e.kategori === 'Komisi Tim';
const komisiMonth = (e) => e.periodeBulan || String(e.periodeFrom || e.tanggal || '').slice(0, 7);

async function pagePayroll() {
  if (!isAdmin()) { setTitle('Penggajian'); view.innerHTML = empty('Halaman ini khusus Management/Admin.'); return; }
  setTitle('Penggajian');
  const nowM = today().slice(0, 7);
  view.innerHTML = `<div class="toolbar wrap"><label class="field inline"><span>Bulan</span><input type="month" id="mon" value="${nowM}" max="${nowM}"></label>
    <span class="muted small">Hari gajian: tanggal <b id="pday"></b> · ubah di <a href="#pengaturan">Pengaturan</a>. Mekanik: gaji pokok + komisi dibayar sekaligus.</span></div><div id="pr"><div class="loading"><div class="spinner"></div></div></div>`;
  let people = [], pays = [], mechMap = {}, orders = [], loadedM = '';
  const load = async () => {
    const [ppl, ex, mechs] = await Promise.all([employees(), db.find('expenses', [['kategori', 'in', ['Gaji Karyawan', 'Komisi Tim']]]), db.list('mechanics')]);
    people = ppl; pays = ex; mechMap = Object.fromEntries(mechs.map((x) => [x.id, x]));
  };
  const loadOrders = async (m) => {
    if (loadedM === m) return;
    const [f, t] = monthRange(m); const [a0, a1] = rangeISO(f, t);
    orders = await db.find('orders', [['paidAt', '>=', a0], ['paidAt', '<=', a1]]); loadedM = m;
  };
  const mine = (p, e) => e.penerima === p.key || (p.staffUid && e.staffUid === p.staffUid) || (p.mechanicId && e.mechanicId === p.mechanicId);
  const gajiOf = (p, m) => pays.filter((e) => isSalary(e) && salaryMonth(e) === m && mine(p, e));
  const komOf = (p, m) => (p.mechanicId ? pays.filter((e) => isKomisi(e) && komisiMonth(e) === m && mine(p, e)) : []);
  const earned = (p) => {
    if (!p.mechanicId) return { total: 0, n: 0 };
    const os = orders.filter((o) => o.status === 'lunas' && o.mechanicId === p.mechanicId);
    return { total: sum(os, (o) => komisiOf(o, mechMap).nilai), n: os.length };
  };
  const draw = async () => {
    const m = $('#mon').value || nowM;
    $('#pday').textContent = paydayOf(m);
    try { await loadOrders(m); } catch (e) { $('#pr').innerHTML = errHTML(e); return; }
    const rows = people.map((p) => {
      const gs = gajiOf(p, m), ks = komOf(p, m), ek = earned(p);
      const pokokDibayar = sum(gs, (e) => e.rincian?.pokok ?? e.jumlah);
      const komDibayar = sum(ks, (e) => e.jumlah);
      const sisaPokok = Math.max(0, p.gajiPokok - pokokDibayar), sisaKom = Math.max(0, ek.total - komDibayar);
      return { p, ps: [...gs, ...ks].sort((a, b) => (a.tanggal || '').localeCompare(b.tanggal || '')), ek, komDibayar, dibayar: sum(gs, (e) => e.jumlah) + komDibayar, sisaPokok, sisaKom, sisa: sisaPokok + sisaKom };
    }).filter((r) => r.p.aktif !== false || r.ps.length);
    const T = sum(rows, (r) => r.p.gajiPokok + r.ek.total), P = sum(rows, (r) => r.dibayar), Sisa = sum(rows, (r) => r.sisa);
    $('#pr').innerHTML = `
      <div class="kpis">
        ${kpi('Total gaji + komisi', rp(T), 'wallet', monthName(m), true)}
        ${kpi('Sudah dibayar', rp(P), 'check', 'termasuk bonus − potongan')}
        ${kpi('Belum dibayar', rp(Sisa), 'clock', `gajian tgl ${paydayOf(m)}`)}
        ${kpi('Karyawan', num(rows.length), 'users')}
      </div>
      <div class="kom-grid">${rows.map((r, i) => `
        <article class="card kom">
          <div class="kom-head"><div class="avatar">${esc(r.p.nama.charAt(0))}</div><div><b>${esc(r.p.nama)}</b><small>${esc(r.p.peran)}</small></div>
            ${!r.p.gajiPokok && !r.ek.total ? '<span class="chip s-lunas">Belum diatur</span>' : r.sisa > 0 ? '<span class="chip s-kerja">Belum lunas</span>' : '<span class="chip s-selesai">Lunas</span>'}</div>
          <div class="kom-big">${rp(r.p.gajiPokok + r.ek.total)}<small class="muted"> bulan ini</small></div>
          <div class="pl">
            <div class="pl-row"><span>Gaji pokok</span><span>${rp(r.p.gajiPokok)}</span></div>
            ${r.p.mechanicId ? `<div class="pl-row"><span>Komisi (${r.ek.n} unit)</span><span>${rp(r.ek.total)}</span></div>` : ''}
            <div class="pl-row"><span>Sudah dibayar</span><span>${rp(r.dibayar)}</span></div>
            <div class="pl-row sub"><span>Sisa</span><span>${rp(r.sisa)}</span></div>
          </div>
          <div class="btn-row wrap">
            <button class="btn sm primary" data-k="pay" data-i="${i}" ${r.p.gajiPokok || r.ek.total ? '' : 'disabled'}>${icon('cash')}Bayar${r.p.mechanicId ? ' gaji + komisi' : ' gaji'}</button>
            <button class="btn sm" data-k="set" data-i="${i}">${icon('edit')}Atur gaji</button>
            <button class="btn sm" data-k="pdf" data-i="${i}" ${r.ps.length ? '' : 'disabled'}>${icon('download')}Slip</button>
            ${r.p.hp && r.ps.length ? `<button class="btn sm wa" data-k="wa" data-i="${i}">${icon('chat')}WA</button>` : ''}
          </div>
        </article>`).join('') || empty('Belum ada karyawan. Tambahkan kasir di Pengaturan › Staf, mekanik di menu Mekanik.')}</div>
      <p class="muted small">Pembayaran otomatis tercatat di Pengeluaran — gaji sebagai <i>Gaji Karyawan</i>, komisi sebagai <i>Komisi Tim</i> — dan langsung terlihat di <b>Gaji Saya</b> / portal mekanik. Komisi yang sudah dibayar lebih awal di menu Komisi Tim otomatis dikurangkan.</p>`;
    $('#pr').onclick = (e) => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      const r = rows[+b.dataset.i];
      if (b.dataset.k === 'set') return modal({
        title: 'Atur Gaji Pokok — ' + r.p.nama, submit: 'Simpan',
        body: fieldsHTML([{ name: 'gajiPokok', label: 'Gaji pokok per bulan (Rp)', type: 'number', step: 50000, required: true, full: true }], { gajiPokok: r.p.gajiPokok })
          + `<p class="muted small">Hanya Management/Admin dan karyawan yang bersangkutan yang bisa melihat angka ini.${r.p.mechanicId ? ' Persentase komisi diatur di menu Mekanik.' : ''}</p>`,
        onSubmit: async (d) => {
          await db.set('payroll', r.p.key, { gajiPokok: d.gajiPokok, nama: r.p.nama, peran: r.p.peran });
          audit('Atur gaji pokok', r.p.nama, `${rp(r.p.gajiPokok)} → ${rp(d.gajiPokok)}`);
          r.p.gajiPokok = d.gajiPokok; draw(); toast('Gaji pokok disimpan');
        },
      });
      if (b.dataset.k === 'pay') {
        const isMek = !!r.p.mechanicId;
        const pd = m + '-' + String(paydayOf(m)).padStart(2, '0');
        return modal({
          title: (isMek ? 'Bayar Gaji + Komisi — ' : 'Bayar Gaji — ') + r.p.nama, submit: 'Simpan pembayaran',
          body: `<div class="pay-total"><span>Sisa ${esc(monthName(m))}</span><strong>${rp(r.sisa)}</strong></div>` + fieldsHTML([
            { name: 'pokok', label: 'Gaji pokok dibayar (Rp)', type: 'number', step: 1000 },
            ...(isMek ? [{ name: 'komisi', label: `Komisi dibayar (Rp) — ${r.ek.n} unit`, type: 'number', step: 1000 }] : []),
            { name: 'bonus', label: 'Bonus / tunjangan / lembur (Rp)', type: 'number', step: 1000 },
            { name: 'potongan', label: 'Potongan / kasbon (Rp)', type: 'number', step: 1000 },
            { name: 'tanggal', label: 'Tanggal bayar', type: 'date', required: true },
            { name: 'metode', label: 'Metode', type: 'select', options: ['Tunai', 'Transfer'] },
            { name: 'keterangan', label: 'Catatan', full: true, placeholder: 'mis. bonus target, potong kasbon' },
          ], { pokok: r.sisaPokok, komisi: r.sisaKom, bonus: 0, potongan: 0, tanggal: today() < pd ? today() : pd })
            + (isMek && r.komDibayar ? `<p class="muted small">Komisi ${rp(r.komDibayar)} sudah dibayar lebih awal bulan ini — sudah dikurangkan.</p>` : '')
            + '<div class="pay-change"><span>Total diterima</span><strong id="tPay">Rp 0</strong></div>',
          onOpen(form) {
            const v = (k) => Number(form[k]?.value) || 0;
            const upd = () => ($('#tPay', form).textContent = rp(Math.max(0, v('pokok') + v('komisi') + v('bonus') - v('potongan'))));
            ['pokok', 'komisi', 'bonus', 'potongan'].forEach((k) => form[k] && (form[k].oninput = upd)); upd();
          },
          onSubmit: async (d) => {
            const kom = isMek ? d.komisi || 0 : 0;
            let gaji = (d.pokok || 0) + (d.bonus || 0) - (d.potongan || 0);
            let komNet = kom;
            if (gaji < 0) { komNet = Math.max(0, kom + gaji); gaji = 0; } // potongan melebihi gaji → dipotong dari komisi
            if (!gaji && !komNet) { toast('Jumlah dibayar masih 0', 'err'); return false; }
            const grp = newUid();
            const base = { tanggal: d.tanggal, metode: d.metode, periodeBulan: m, slipId: grp, penerima: r.p.key, penerimaNama: r.p.nama, oleh: S.staff?.nama || '', olehUid: S.user.uid,
              ...(isMek ? { mechanicId: r.p.mechanicId, mechanicNama: r.p.nama } : { staffUid: r.p.staffUid }) };
            const rincian = { pokok: d.pokok || 0, bonus: d.bonus || 0, potongan: d.potongan || 0, komisi: kom };
            const added = [];
            if (gaji > 0 || !komNet) {
              const exp = { ...base, kategori: 'Gaji Karyawan', jumlah: gaji, rincian, keterangan: `Gaji ${r.p.nama} ${monthName(m)}${d.keterangan ? ' — ' + d.keterangan : ''}` };
              added.push({ id: await db.add('expenses', exp), ...exp });
            }
            if (komNet > 0) {
              const [f, t] = monthRange(m);
              const exp = { ...base, kategori: 'Komisi Tim', jumlah: komNet, periodeFrom: f, periodeTo: t < today() ? t : today(), keterangan: `Komisi ${r.p.nama} ${monthName(m)} (${r.ek.n} unit)` + (komNet < kom ? ` — dipotong ${rp(kom - komNet)}` : '') };
              if (!gaji) exp.rincian = rincian;
              added.push({ id: await db.add('expenses', exp), ...exp });
            }
            pays.push(...added);
            const total = gaji + komNet;
            audit(isMek ? 'Bayar gaji + komisi' : 'Bayar gaji', r.p.nama, `${rp(total)} · ${monthName(m)} (pokok ${rp(d.pokok)}${isMek ? `, komisi ${rp(kom)}` : ''}, bonus ${rp(d.bonus)}, potongan ${rp(d.potongan)})`);
            draw(); toast(`${r.p.nama}: ${rp(total)} tercatat`);
          },
        });
      }
      if (b.dataset.k === 'pdf') return downloadSlip({ ...r.p, komisiInfo: r.p.mechanicId ? { n: r.ek.n, total: r.ek.total } : null }, m, r.ps, b);
      if (b.dataset.k === 'wa') {
        const lines = r.ps.map((e) => `• ${fmtDate(e.tanggal)} ${isKomisi(e) ? 'Komisi' : 'Gaji'} (${e.metode || '-'}): ${rp(e.jumlah)}`).join('\n');
        const gs = r.ps.filter(isSalary);
        const bonus = sum(gs, (e) => e.rincian?.bonus || 0), pot = sum(gs, (e) => e.rincian?.potongan || 0);
        window.open(waLink(r.p.hp, `*SLIP GAJI ${monthName(m).toUpperCase()}*\n${S.settings.nama}\n\nNama: ${r.p.nama}\nJabatan: ${r.p.peran}\n\nGaji pokok: ${rp(r.p.gajiPokok)}${r.p.mechanicId ? `\nKomisi (${r.ek.n} unit): ${rp(r.ek.total)}` : ''}${bonus ? `\nBonus: ${rp(bonus)}` : ''}${pot ? `\nPotongan: -${rp(pot)}` : ''}\n\nPembayaran:\n${lines}\n\n*Total diterima: ${rp(r.dibayar)}*${r.sisa ? `\nSisa: ${rp(r.sisa)}` : ''}\n\nTerima kasih atas kerja kerasnya!`), '_blank', 'noopener');
      }
    };
  };
  $('#mon').onchange = draw;
  try { await load(); await draw(); } catch (e) { $('#pr').innerHTML = errHTML(e); }
}

/* ---------- Gaji Saya (kasir & admin) ---------- */
async function pageMyPay() {
  setTitle('Gaji Saya');
  const [payDoc, paysRaw] = await Promise.all([db.get('payroll', S.user.uid).catch(() => null), db.find('expenses', [['staffUid', '==', S.user.uid]])]);
  const gp = Number(payDoc?.gajiPokok) || 0;
  const pays = paysRaw.filter(isSalary).sort((a, b) => (b.tanggal || '').localeCompare(a.tanggal || ''));
  const nowM = today().slice(0, 7);
  const thisM = pays.filter((e) => salaryMonth(e) === nowM);
  const pokokM = sum(thisM, (e) => e.rincian?.pokok ?? e.jumlah);
  const months = [...new Set(pays.map(salaryMonth))].sort().reverse();
  const me = { nama: S.staff?.nama || '', peran: roleLabel(S.staff?.role), gajiPokok: gp };
  view.innerHTML = `
    <div class="kpis">
      ${kpi('Gaji pokok', rp(gp), 'wallet', 'per bulan', true)}
      ${kpi('Diterima bulan ini', rp(sum(thisM, (e) => e.jumlah)), 'check', monthName(nowM))}
      ${kpi('Sisa bulan ini', rp(Math.max(0, gp - pokokM)), 'clock')}
      ${kpi('Total diterima', rp(sum(pays, (e) => e.jumlah)), 'cash', `${pays.length} pembayaran`)}
    </div>
    ${!gp ? '<div class="hint">Gaji pokok Anda belum diatur. Hubungi Management.</div>' : ''}
    <section class="card flush"><div class="card-head pad"><h2>Riwayat Gaji</h2></div>
      ${months.length ? months.map((m) => {
        const ps = pays.filter((e) => salaryMonth(e) === m);
        return `<div class="pay-month"><div class="pm-head"><b>${esc(monthName(m))}</b><span>${rp(sum(ps, (e) => e.jumlah))}</span><button class="btn sm" data-slip="${m}">${icon('download')}Slip PDF</button></div>
          ${table([
            { label: 'Tanggal', render: (e) => fmtDate(e.tanggal) },
            { label: 'Rincian', render: (e) => `<span class="small">${e.rincian ? `Pokok ${rp(e.rincian.pokok)}${e.rincian.bonus ? ` · Bonus ${rp(e.rincian.bonus)}` : ''}${e.rincian.potongan ? ` · Potongan ${rp(e.rincian.potongan)}` : ''}` : esc(e.keterangan || '-')}</span>` },
            { label: 'Metode', render: (e) => esc(e.metode || '-') },
            { label: 'Diterima', cls: 'r', render: (e) => `<b>${rp(e.jumlah)}</b>` },
          ], ps)}</div>`;
      }).join('') : empty('Belum ada pembayaran gaji.')}
    </section>
    <p class="muted small">Data ini hanya bisa dilihat oleh Anda dan Management.</p>`;
  $$('[data-slip]').forEach((b) => (b.onclick = () => downloadSlip(me, b.dataset.slip, pays.filter((e) => salaryMonth(e) === b.dataset.slip), b)));
}

/* =========================================================
   PENGINGAT SERVIS (WhatsApp, kirim satu per satu — aman dari blokir)
   Data di kendaraan: servisTerakhir (ISO), servisKm, servisKet, pemilikNama, pemilikHp,
   diingatkanUntuk (= servisTerakhir saat diingatkan), ingatOff (jangan ingatkan).
   Query hanya satu kolom (servisTerakhir) → tanpa index tambahan.
   ========================================================= */
const INGAT_TPL = 'Halo {nama}, salam dari {bengkel}.\n\nMotor {nopol} ({motor}) terakhir servis pada {tanggal}{servis}. Sudah waktunya servis berkala agar motor tetap prima dan aman dipakai.\n\nBooking jadwal servis di sini:\n{link}\n\nTerima kasih.\n(Balas STOP jika tidak ingin menerima pengingat)';
const ingatHari = () => Math.max(7, Number(S.settings.ingatHari) || 60);
const vehServisPatch = (o) => ({
  servisTerakhir: o.paidAt || nowISO(), servisKm: Number(o.km) || 0,
  servisKet: (o.items || []).filter((i) => i.type === 'jasa').map((i) => i.nama).slice(0, 3).join(', ') || o.keluhan || '',
  pemilikNama: o.customerNama || '', pemilikHp: o.hp || '',
});
function ingatText(v) {
  const motor = v.motor || `${v.merk || ''} ${v.tipe || ''}`.trim() || 'Anda';
  const map = {
    nama: v.pemilikNama || 'Bapak/Ibu', bengkel: S.settings.nama, nopol: v.nopol, motor,
    tanggal: new Date(v.servisTerakhir).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }), servis: v.servisKet ? ` (${v.servisKet})` : '', km: v.servisKm ? num(v.servisKm) + ' km' : '-',
    link: new URL('booking.html', location.href).href,
  };
  return String(S.settings.ingatTemplate || INGAT_TPL).replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
}
// Kendaraan jatuh tempo: servis terakhir antara (hari ini − interval − 180 hari) s/d (hari ini − interval)
async function dueVehicles(extraDays = 180) {
  const cut = addDays(today(), -ingatHari());
  const [a0] = rangeISO(addDays(cut, -extraDays), cut), [, a1] = rangeISO(cut, cut);
  return db.find('vehicles', [['servisTerakhir', '>=', a0], ['servisTerakhir', '<=', a1]]);
}
const isReminded = (v) => v.diingatkanUntuk && v.diingatkanUntuk === v.servisTerakhir;
async function countDue() {
  const key = 'am_due_' + today();
  try { const c = sessionStorage.getItem(key); if (c !== null) return +c; } catch {}
  const n = (await dueVehicles()).filter((v) => !v.ingatOff && !isReminded(v)).length;
  try { sessionStorage.setItem(key, String(n)); } catch {}
  return n;
}

async function pageReminder() {
  setTitle('Pengingat Servis', isAdmin() ? `<button class="btn" id="ingSet">${icon('sliders')}<span>Atur pesan</span></button>` : '');
  let tab = 'perlu', rows = [], extra = 180;
  view.innerHTML = `<div class="hint">${icon('bell')}<div>Konsumen yang servis terakhirnya sudah lewat <b>${ingatHari()} hari</b>. Tekan <b>Kirim WA</b> — pesan sudah terisi, tinggal tekan kirim di WhatsApp. Kirim satu per satu agar nomor bengkel aman.</div></div>
    <div class="tabs" id="tabs"></div>
    <div class="toolbar"><div class="search">${icon('search')}<input id="q" type="search" placeholder="Cari nama, no. polisi, motor…"></div>
      <select id="rng" class="inline-select"><option value="180">Jatuh tempo ≤ 6 bulan</option><option value="365">≤ 1 tahun</option><option value="730">≤ 2 tahun</option></select></div>
    <div id="list"><div class="loading"><div class="spinner"></div></div></div>`;
  const load = async () => {
    $('#list').innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    try { rows = await dueVehicles(extra); } catch (e) { $('#list').innerHTML = errHTML(e); return false; }
    try { sessionStorage.removeItem('am_due_' + today()); } catch {}
  };
  const late = (v) => Math.max(0, Math.round((Date.now() - new Date(v.servisTerakhir)) / 864e5) - ingatHari());
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase(), qp = normPlate(q);
    const groups = { perlu: rows.filter((v) => !v.ingatOff && !isReminded(v)), sudah: rows.filter((v) => !v.ingatOff && isReminded(v)), off: rows.filter((v) => v.ingatOff) };
    $('#tabs').innerHTML = [['perlu', 'Perlu diingatkan'], ['sudah', 'Sudah diingatkan'], ['off', 'Tidak diingatkan']]
      .map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}<span>${groups[k].length}</span></button>`).join('');
    setBadge('pengingat', groups.perlu.length);
    const list = groups[tab].filter((v) => !q || (qp && normPlate(v.nopol).includes(qp)) || [v.pemilikNama, v.merk, v.tipe, v.servisKet].some((x) => String(x || '').toLowerCase().includes(q)))
      .sort((a, b) => (a.servisTerakhir || '').localeCompare(b.servisTerakhir || ''));
    $('#list').innerHTML = list.length ? `<div class="card flush">${table([
      { label: 'Konsumen', render: (v) => `<b>${esc(v.pemilikNama || '-')}</b><div class="muted small">${v.pemilikHp ? esc(v.pemilikHp) : '<span class="neg">No. HP kosong</span>'}</div>` },
      { label: 'Kendaraan', render: (v) => `${plate(v.nopol)}<div class="small">${esc(`${v.merk || ''} ${v.tipe || ''}`.trim())}</div>` },
      { label: 'Servis terakhir', render: (v) => `${fmtDate(v.servisTerakhir)}<div class="muted small">${esc(v.servisKet || '-')}${v.servisKm ? ' · ' + num(v.servisKm) + ' km' : ''}</div>` },
      { label: 'Lewat', cls: 'r', render: (v) => `<b class="${late(v) > 30 ? 'neg' : ''}">${late(v)} hari</b>${isReminded(v) && v.diingatkanAt ? `<div class="muted small">diingatkan ${fmtDate(v.diingatkanAt)}${v.diingatkanOleh ? ' · ' + esc(showName(v.diingatkanOleh)) : ''}</div>` : ''}` },
      { label: '', cls: 'r nowrap', render: (v) => tab === 'off'
          ? `<button class="btn sm" data-on="${v.id}">${icon('undo')}Aktifkan lagi</button>`
          : `${v.pemilikHp ? `<button class="btn sm wa" data-wa="${v.id}">${icon('chat')}${tab === 'sudah' ? 'Kirim lagi' : 'Kirim WA'}</button>` : `<a class="btn sm ghost" href="#pelanggan/${v.customerId}">${icon('edit')}Isi No. HP</a>`}
             ${tab === 'perlu' ? `<button class="icon-btn" data-done="${v.id}" title="Tandai sudah diingatkan">${icon('check')}</button>` : ''}
             <button class="icon-btn" data-off="${v.id}" title="Jangan ingatkan lagi">${icon('x')}</button>` },
    ], list)}</div>` : empty(tab === 'perlu' ? 'Tidak ada konsumen yang perlu diingatkan. 👍' : 'Tidak ada data.');
  };
  const mark = async (v, patch, msg) => { await db.update('vehicles', v.id, patch); Object.assign(v, patch); draw(); if (msg) toast(msg); };
  $('#tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; draw(); } };
  $('#q').oninput = draw;
  $('#rng').onchange = async () => { extra = +$('#rng').value; if ((await load()) !== false) draw(); };
  $('#list').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const v = rows.find((x) => x.id === (b.dataset.wa || b.dataset.done || b.dataset.off || b.dataset.on)); if (!v) return;
    if (b.dataset.wa) {
      window.open(waLink(v.pemilikHp, ingatText(v)), '_blank', 'noopener');
      await mark(v, { diingatkanUntuk: v.servisTerakhir, diingatkanAt: nowISO(), diingatkanOleh: S.staff?.nama || '' });
      audit('Kirim pengingat servis', `${v.nopol} · ${v.pemilikNama || ''}`);
    }
    if (b.dataset.done) await mark(v, { diingatkanUntuk: v.servisTerakhir, diingatkanAt: nowISO(), diingatkanOleh: S.staff?.nama || '' }, 'Ditandai sudah diingatkan');
    if (b.dataset.off && (await confirmBox(`Jangan kirim pengingat lagi untuk ${v.nopol} (${v.pemilikNama || '-'})?`, 'Ya'))) {
      await mark(v, { ingatOff: true }, 'Tidak akan diingatkan lagi'); audit('Matikan pengingat servis', v.nopol);
    }
    if (b.dataset.on) { await mark(v, { ingatOff: false }, 'Pengingat aktif lagi'); }
  };
  $('#ingSet') && ($('#ingSet').onclick = () => modal({
    title: 'Pengaturan Pengingat Servis', submit: 'Simpan', wide: true,
    body: fieldsHTML([
      { name: 'ingatHari', label: 'Ingatkan setelah (hari sejak servis terakhir)', type: 'number', min: 7, required: true },
      { name: 'ingatTemplate', label: 'Isi pesan WhatsApp', type: 'textarea', rows: 9, full: true },
    ], { ingatHari: ingatHari(), ingatTemplate: S.settings.ingatTemplate || INGAT_TPL })
      + `<p class="muted small">Kode otomatis: <code>{nama}</code> <code>{nopol}</code> <code>{motor}</code> <code>{tanggal}</code> <code>{servis}</code> <code>{km}</code> <code>{bengkel}</code> <code>{link}</code> (link booking online).</p>
      <div class="btn-row"><button type="button" class="btn sm ghost" id="tplReset">Kembalikan pesan bawaan</button></div>`,
    onOpen(form) { $('#tplReset', form).onclick = () => (form.ingatTemplate.value = INGAT_TPL); },
    onSubmit: async (d) => {
      await db.set('settings', 'bengkel', { ...S.settings, ...d });
      audit('Ubah pengaturan pengingat servis', `${d.ingatHari} hari`);
      S.settings = { ...S.settings, ...d }; toast('Pengaturan disimpan'); router();
    },
  }));
  if ((await load()) !== false) draw();
}

/* =========================================================
   LAPORAN
   ========================================================= */
async function pageReport() {
  const adm = isAdmin();
  setTitle('Laporan', adm ? `<button class="btn" id="btnCsv">${icon('download')}<span>Unduh Excel</span></button>` : '');
  const [mechanics, costs, mcosts] = await Promise.all([db.list('mechanics'), loadCosts(), loadMenuCosts()]);
  let orders = [], expenses = [], loadedKey = '', uf = 'semua';
  // HPP: sparepart (partCosts) & menu (menuCosts). Paket cuci & jasa tanpa HPP (bahan cuci masuk biaya operasional).
  const modalOf = (i) => (i.modal !== undefined ? Number(i.modal) || 0 : i.type === 'part' ? costs[i.refId] || 0 : i.type === 'menu' ? mcosts[i.refId] || 0 : 0);
  const mechMap = Object.fromEntries(mechanics.map((m) => [m.id, m]));
  const t = today();
  view.innerHTML = `
    ${periodPicker('today')}
    <div class="toolbar"><div class="seg" id="uSeg"><button data-u="semua" class="on">Semua unit</button>${UNIT_KEYS.map((u) => `<button data-u="${u}">${icon(UNITS[u].icon)}${UNITS[u].label}</button>`).join('')}</div></div>
    <div id="rep"></div>`;

  // Hitung semua angka laporan untuk unit terpilih
  const compute = (from, to) => {
    const paidAll = orders.filter((o) => o.status === 'lunas' && dayKey(o.paidAt) >= from && dayKey(o.paidAt) <= to).sort((a, b) => (a.paidAt || '').localeCompare(b.paidAt || ''));
    const paid = paidAll.filter((o) => uf === 'semua' || unitOf(o) === uf);
    const items = paid.flatMap((o) => (o.items || []).map((i) => ({ ...i, o })));
    const byType = (ty) => sum(items.filter((i) => i.type === ty), (i) => i.qty * i.harga);
    const T = { cuci: byType('cuci'), jasa: byType('jasa'), part: byType('part'), menu: byType('menu') };
    const hppPart = sum(items.filter((i) => i.type === 'part'), (i) => i.qty * modalOf(i));
    const hppMenu = sum(items.filter((i) => i.type === 'menu'), (i) => i.qty * modalOf(i));
    const hpp = hppPart + hppMenu;
    const dItem = sum(items, (i) => itemDisc(i.o, i)), dNota = sum(paid, (o) => o.diskon), dProg = sum(paid, potTotal);
    const total = sum(paid, (o) => o.total);
    const komisiT = sum(paid, (o) => komisiOf(o, mechMap).nilai);
    const expAll = expenses.filter((e) => e.tanggal >= from && e.tanggal <= to);
    const exps = expAll.filter((e) => uf === 'semua' || e.unit === uf);
    const opex = exps.filter((e) => !NON_OPS.includes(e.kategori));
    const opexT = sum(opex, (e) => e.jumlah);
    const labaKotor = total - hpp;
    const labaBersih = labaKotor - komisiT - opexT;
    const keluarT = sum(exps, (e) => e.jumlah);
    const catSum = (arr) => [...arr.reduce((m, e) => m.set(e.kategori, (m.get(e.kategori) || 0) + (Number(e.jumlah) || 0)), new Map())].sort((x, y) => y[1] - x[1]);
    const perUnit = UNIT_KEYS.map((u) => {
      const os = paidAll.filter((o) => unitOf(o) === u), its = os.flatMap((o) => (o.items || []));
      const pend = sum(os, (o) => o.total), h = sum(its.filter((i) => ['part', 'menu'].includes(i.type)), (i) => i.qty * modalOf(i)), k = sum(os, (o) => komisiOf(o, mechMap).nilai);
      const biaya = sum(expAll.filter((e) => e.unit === u && !NON_OPS.includes(e.kategori)), (e) => e.jumlah);
      return { u, n: os.length, pend, hpp: h, kom: k, biaya, laba: pend - h - k - biaya };
    });
    const umum = sum(expAll.filter((e) => !UNITS[e.unit] && !NON_OPS.includes(e.kategori)), (e) => e.jumlah);
    const tempoSisa = sum(paid, (o) => Number(o.piutangSisa) || 0);
    return { tempoSisa, dProg, paid, items, T, hpp, hppPart, hppMenu, dItem, dNota, total, komisiT, exps, opex, opexT, labaKotor, labaBersih, keluarT, opexCat: catSum(opex), expCat: catSum(exps), perUnit, umum };
  };

  let R = null;
  const draw = async () => {
    const from = $('#dFrom').value, to = $('#dTo').value;
    if (loadedKey !== from + to) {
      $('#rep').innerHTML = '<div class="loading"><div class="spinner"></div></div>';
      try {
        const [a0, a1] = rangeISO(from, to);
        [orders, expenses] = await Promise.all([db.find('orders', [['paidAt', '>=', a0], ['paidAt', '<=', a1]]), adm ? db.find('expenses', [['tanggal', '>=', from], ['tanggal', '<=', to]]) : []]);
        loadedKey = from + to;
      } catch (e) { $('#rep').innerHTML = errHTML(e); return; }
    }
    R = compute(from, to);
    const { paid, items, T } = R;
    const nPay = new Set(paid.map((o) => o.billId || o.id)).size;
    const group = (arr, keyFn, init) => { const m = new Map(); arr.forEach((x) => { const k = keyFn(x); if (!m.has(k)) m.set(k, init(k)); m.get(k).add(x); }); return [...m.values()]; };
    const perDay = group(paid, (o) => dayKey(o.paidAt), (k) => ({ k, n: 0, t: 0, u: { cuci: 0, bengkel: 0, kopi: 0 }, add(o) { this.n++; this.t += o.total; this.u[unitOf(o)] += o.total; } }));
    const perMech = group(paid.filter((o) => o.mechanicId), (o) => o.mechanicId, (k) => ({ k, m: mechMap[k], n: 0, lay: 0, t: 0, kom: 0, add(o) { this.n++; this.t += o.total; this.kom += komisiOf(o, mechMap).nilai; this.lay += sum((o.items || []).filter((i) => JASA_TYPES.includes(i.type)), (i) => lineNet(o, i)); } })).sort((a, b) => b.lay - a.lay);
    const perPay = group(paid, (o) => o.metodeBayar || '-', (k) => ({ k, n: 0, t: 0, add(o) { this.n++; this.t += o.total; } })).sort((a, b) => b.t - a.t);
    const top = (type) => group(items.filter((i) => i.type === type), (i) => i.refId || i.nama, (k) => ({ k, nama: '', q: 0, t: 0, add(i) { this.nama ||= i.nama.replace(/\s*\(.*\)$/, ''); this.q += i.qty; this.t += lineNet(i.o, i); } })).sort((a, b) => b.q - a.q).slice(0, 10);
    const maxDay = Math.max(1, ...perDay.map((d) => d.t));
    const mini = (title, cols, rows) => `<section class="card flush"><div class="card-head pad"><h2>${title}</h2></div>${rows.length ? table(cols, rows) : '<p class="muted small pad">Tidak ada data.</p>'}</section>`;
    const topCols = (l) => [{ label: l, render: (r) => esc(r.nama) }, { label: 'Qty', cls: 'r', render: (r) => num(r.q) }, { label: 'Omzet', cls: 'r', render: (r) => rp(r.t) }];
    const show = (u) => uf === 'semua' || uf === u;
    const uName = uf === 'semua' ? 'Semua unit' : UNITS[uf].label;
    $('#rep').innerHTML = `
      ${!adm ? `<div class="kpis">
        ${kpi('Total pendapatan', rp(R.total), 'cash', `${uName} · ${fmtDate(from)} – ${fmtDate(to)}`, true)}
        ${kpi('Pembayaran', num(nPay), 'kasir', `${paid.length} tagihan`)}
        ${kpi('Rata-rata / pembayaran', rp(nPay ? R.total / nPay : 0), 'chart')}
        ${kpi('Diskon', rp(R.dItem + R.dNota), 'tag')}
      </div>` : `<div class="kpis six">
        ${kpi('Total pendapatan', rp(R.total), 'cash', `${uName} · ${fmtDate(from)} – ${fmtDate(to)}`, true)}
        ${kpi('Pembayaran', num(nPay), 'kasir', `${paid.length} tagihan · rata-rata ${rp(nPay ? R.total / nPay : 0)}`)}
        ${kpi('Laba kotor', rp(R.labaKotor), 'chart', 'pendapatan − HPP sparepart & menu')}
        ${kpi('Komisi tim', rp(R.komisiT), 'percent')}
        ${kpi('Biaya operasional', rp(R.opexT), 'wallet', uf === 'semua' ? `${R.opex.length} catatan` : 'yang ditandai untuk unit ini')}
        ${kpi('Laba bersih', `<span class="${R.labaBersih < 0 ? 'neg' : 'pos'}">${rp(R.labaBersih)}</span>`, 'cash', R.labaBersih < 0 ? 'rugi pada periode ini' : 'setelah komisi & biaya')}
      </div>`}
      <section class="card flush"><div class="card-head pad"><h2>Per Unit Usaha</h2><span class="muted small">${fmtDate(from)} – ${fmtDate(to)}</span></div>
        ${table([
          { label: 'Unit', render: (r) => unitBadge(r.u, false) },
          { label: 'Tagihan', cls: 'r', render: (r) => num(r.n) },
          { label: 'Pendapatan', cls: 'r', render: (r) => `<b>${rp(r.pend)}</b>` },
          ...(adm ? [
            { label: 'HPP', cls: 'r', render: (r) => rp(r.hpp) },
            { label: 'Komisi', cls: 'r', render: (r) => rp(r.kom) },
            { label: 'Biaya unit', cls: 'r', render: (r) => rp(r.biaya) },
            { label: 'Laba unit', cls: 'r', render: (r) => `<b class="${r.laba < 0 ? 'neg' : 'pos'}">${rp(r.laba)}</b>` },
          ] : []),
        ], R.perUnit)}
        ${adm ? `<p class="muted small pad">Laba unit = pendapatan − HPP − komisi − biaya yang ditandai untuk unit tersebut. Biaya umum (tanpa unit) ${rp(R.umum)} hanya mengurangi laba total.</p>` : ''}
      </section>
      ${adm ? `<div class="grid-2 top0">
        <section class="card"><div class="card-head"><h2>Laba Rugi · ${esc(uName)}</h2><a href="#pengeluaran">Pengeluaran →</a></div>
          <div class="pl">
            ${show('cuci') ? `<div class="pl-row"><span>Pendapatan cuci</span><span>${rp(T.cuci)}</span></div>` : ''}
            ${show('bengkel') ? `<div class="pl-row"><span>Pendapatan jasa servis</span><span>${rp(T.jasa)}</span></div><div class="pl-row"><span>Penjualan sparepart</span><span>${rp(T.part)}</span></div>` : ''}
            ${show('kopi') ? `<div class="pl-row"><span>Penjualan coffee shop</span><span>${rp(T.menu)}</span></div>` : ''}
            <div class="pl-row minus"><span>Diskon (item & nota)</span><span>− ${rp(R.dItem + R.dNota)}</span></div>
            ${R.dProg ? `<div class="pl-row minus"><span>Kartu cuci & tukar poin</span><span>− ${rp(R.dProg)}</span></div>` : ''}
            <div class="pl-row sub"><span>Total pendapatan</span><span>${rp(R.total)}</span></div>
            ${show('bengkel') ? `<div class="pl-row minus"><span>HPP sparepart terjual</span><span>− ${rp(R.hppPart)}</span></div>` : ''}
            ${show('kopi') ? `<div class="pl-row minus"><span>HPP menu terjual</span><span>− ${rp(R.hppMenu)}</span></div>` : ''}
            <div class="pl-row sub"><span>Laba kotor</span><span>${rp(R.labaKotor)}</span></div>
            <div class="pl-row minus"><span>Komisi tim</span><span>− ${rp(R.komisiT)}</span></div>
            ${R.opexCat.map(([k, v]) => `<div class="pl-row minus"><span>${esc(k)}</span><span>− ${rp(v)}</span></div>`).join('') || '<div class="pl-row minus"><span>Biaya operasional</span><span>− Rp 0</span></div>'}
            <div class="pl-row grand ${R.labaBersih < 0 ? 'neg' : 'pos'}"><span>Laba bersih</span><span>${rp(R.labaBersih)}</span></div>
          </div>
        </section>
        <section class="card"><div class="card-head"><h2>Arus Kas</h2></div>
          <div class="pl">
            <div class="pl-row"><span>Uang masuk (transaksi lunas)</span><span>${rp(R.total)}</span></div>
            ${R.tempoSisa ? `<div class="pl-row minus"><span>Penjualan tempo belum dibayar</span><span>− ${rp(R.tempoSisa)}</span></div>` : ''}
            ${R.expCat.map(([k, v]) => `<div class="pl-row minus"><span>${esc(k)}</span><span>− ${rp(v)}</span></div>`).join('')}
            <div class="pl-row sub"><span>Total uang keluar</span><span>− ${rp(R.keluarT)}</span></div>
            <div class="pl-row grand ${R.total - R.tempoSisa - R.keluarT < 0 ? 'neg' : 'pos'}"><span>Arus kas bersih</span><span>${rp(R.total - R.tempoSisa - R.keluarT)}</span></div>
          </div>
          <p class="muted small">Laba bersih memakai HPP barang yang <i>terjual</i> dan komisi yang <i>terhitung</i>. Arus kas memakai uang yang benar-benar keluar (termasuk belanja stok & komisi yang sudah dibayar).${uf !== 'semua' ? ' Biaya per unit hanya menghitung pengeluaran yang ditandai untuk unit ini.' : ''}</p>
        </section>
      </div>` : ''}
      <section class="card"><div class="card-head"><h2>Pendapatan Harian</h2><span class="legend">${UNIT_KEYS.filter(show).map((u) => `<i class="lg u-${u}"></i>${UNITS[u].label}`).join('')}</span></div>
        ${perDay.length ? `<div class="bars">${perDay.map((d) => `<div class="bar-row"><span>${fmtDate(d.k)}</span><div class="bar stack3">${UNIT_KEYS.filter(show).map((u) => `<i class="u-${u}" style="width:${(d.u[u] / maxDay) * 100}%"></i>`).join('')}</div><b>${rp(d.t)}</b><small>${d.n} trx</small></div>`).join('')}</div>` : '<p class="muted small">Tidak ada transaksi pada periode ini.</p>'}
      </section>
      <div class="grid-2">
        ${mini('Kinerja Tim', [{ label: 'Nama', render: (r) => `${esc(r.m?.nama || '-')}<div class="muted small">${esc(UNITS[bagianOf(r.m)]?.staff || '')}</div>` }, { label: 'Tagihan', cls: 'r', render: (r) => r.n }, { label: 'Nilai layanan', cls: 'r', render: (r) => rp(r.lay) }, ...(adm ? [{ label: 'Komisi', cls: 'r', render: (r) => rp(r.kom) }] : [])], perMech)}
        ${mini('Metode Pembayaran', [{ label: 'Metode', render: (r) => esc(r.k) }, { label: 'Tagihan', cls: 'r', render: (r) => r.n }, { label: 'Total', cls: 'r', render: (r) => rp(r.t) }], perPay)}
        ${show('cuci') ? mini('Paket Cuci Terlaris', topCols('Paket'), top('cuci')) : ''}
        ${show('kopi') ? mini('Menu Terlaris', topCols('Menu'), top('menu')) : ''}
        ${show('kopi') ? mini('Pesanan Kopi per Tipe', [{ label: 'Tipe', render: (r) => esc(r.k) }, { label: 'Pesanan', cls: 'r', render: (r) => r.n }, { label: 'Omzet', cls: 'r', render: (r) => rp(r.t) }],
          group(paid.filter((o) => unitOf(o) === 'kopi'), (o) => o.tipe || 'Dine-in', (k) => ({ k, n: 0, t: 0, add(o) { this.n++; this.t += o.total; } })).sort((a, b) => b.t - a.t)) : ''}
        ${show('bengkel') ? mini('Sparepart Terlaris', topCols('Sparepart'), top('part')) : ''}
        ${show('bengkel') ? mini('Jasa Servis Terbanyak', topCols('Jasa'), top('jasa')) : ''}
      </div>
      ${mini('Daftar Transaksi', [
        { label: 'Waktu', render: (o) => `${fmtDT(o.paidAt)}<div class="muted small">${esc(o.no)}${o.billNo ? ' · ' + esc(o.billNo) : ''}</div>` },
        { label: 'Transaksi', render: whoCell },
        { label: 'Metode', render: (o) => esc(o.metodeBayar || '-') },
        { label: 'Total', cls: 'r', render: (o) => `<b>${rp(o.total)}</b>` },
      ], [...paid].reverse())}`;
  };

  $('#uSeg').onclick = (e) => { const b = e.target.closest('[data-u]'); if (!b) return; uf = b.dataset.u; $$('#uSeg button').forEach((x) => x.classList.toggle('on', x === b)); draw(); };
  bindPeriod(() => draw());
  $('#btnCsv') && ($('#btnCsv').onclick = async () => {
    const btn = $('#btnCsv'); btn.disabled = true;
    try {
      const from = $('#dFrom').value, to = $('#dTo').value;
      const uName = uf === 'semua' ? 'Semua unit' : UNITS[uf].label;
      const per = `Periode ${fmtDate(from)} – ${fmtDate(to)} · ${uName} · ${S.settings.nama} · diunduh ${fmtDT(nowISO())}`;
      const r = compute(from, to);
      const its = (o, ty) => sum((o.items || []).filter((i) => i.type === ty), (i) => i.qty * i.harga);
      const byDay = [...r.paid.reduce((m, o) => { const k = dayKey(o.paidAt); const v = m.get(k) || { n: 0, c: 0, b: 0, k: 0, d: 0, t: 0 }; v.n++; const u = unitOf(o); if (u === 'cuci') v.c += o.total; else if (u === 'kopi') v.k += o.total; else v.b += o.total; v.d += discTotal(o); v.t += o.total; return m.set(k, v); }, new Map())];
      const byMech = mechanics.map((m) => { const os = r.paid.filter((o) => o.mechanicId === m.id); return [m.nama, UNITS[bagianOf(m)].staff, os.length, sum(os, (o) => sum((o.items || []).filter((i) => JASA_TYPES.includes(i.type)), (i) => lineNet(o, i))), sum(os, (o) => sum((o.items || []).filter((i) => i.type === 'part'), (i) => lineNet(o, i))), sum(os, (o) => komisiOf(o, mechMap).nilai)]; }).filter((x) => x[2]);
      const byItem = (ty) => [...r.items.filter((i) => i.type === ty).reduce((m, i) => { const k = i.nama.replace(/\s*\(.*\)$/, ''); const v = m.get(k) || { q: 0, t: 0, h: 0 }; v.q += i.qty; v.t += lineNet(i.o, i); v.h += i.qty * modalOf(i); return m.set(k, v); }, new Map())].sort((x, y) => y[1].q - x[1].q);
      const exps = [...r.exps].sort((x, y) => x.tanggal.localeCompare(y.tanggal));
      const sheets = [
        { name: 'Ringkasan', title: 'LAPORAN LABA RUGI — ' + uName.toUpperCase(), subtitle: per, columns: [{ label: 'Keterangan', width: 42 }, { label: 'Jumlah', width: 22, type: 'money' }],
          rows: [['Pendapatan cuci', r.T.cuci], ['Pendapatan jasa servis', r.T.jasa], ['Penjualan sparepart', r.T.part], ['Penjualan coffee shop', r.T.menu], ['Diskon (item & nota)', -(r.dItem + r.dNota)], ['TOTAL PENDAPATAN', r.total],
            ['HPP sparepart terjual', -r.hppPart], ['HPP menu terjual', -r.hppMenu], ['LABA KOTOR', r.labaKotor], ['Komisi tim', -r.komisiT], ...r.opexCat.map(([k, v]) => [k, -v])],
          totals: ['LABA BERSIH', r.labaBersih] },
        { name: 'Per Unit', title: 'KINERJA PER UNIT USAHA', subtitle: per,
          columns: [{ label: 'Unit', width: 18 }, { label: 'Tagihan', width: 10, type: 'int' }, { label: 'Pendapatan', width: 16, type: 'money' }, { label: 'HPP', width: 14, type: 'money' }, { label: 'Komisi', width: 14, type: 'money' }, { label: 'Biaya Unit', width: 14, type: 'money' }, { label: 'Laba Unit', width: 16, type: 'money' }],
          rows: r.perUnit.map((x) => [UNITS[x.u].label, x.n, x.pend, x.hpp, x.kom, x.biaya, x.laba]), totals: ['TOTAL', 'SUM', 'SUM', 'SUM', 'SUM', 'SUM', 'SUM'] },
        { name: 'Transaksi', title: 'DAFTAR TRANSAKSI LUNAS', subtitle: per,
          columns: [{ label: 'No.', width: 18 }, { label: 'Trx Kasir', width: 18 }, { label: 'Unit', width: 12 }, { label: 'Tanggal Bayar', width: 18 }, { label: 'No. Polisi / Meja', width: 15 }, { label: 'Pelanggan', width: 22 }, { label: 'Tim', width: 18 },
            { label: 'Cuci', width: 13, type: 'money' }, { label: 'Jasa', width: 13, type: 'money' }, { label: 'Sparepart', width: 13, type: 'money' }, { label: 'Menu', width: 13, type: 'money' }, { label: 'Diskon', width: 12, type: 'money' }, { label: 'Total', width: 15, type: 'money' }, { label: 'Metode', width: 11 }, { label: 'Kasir', width: 16 }],
          rows: r.paid.map((o) => [o.no, o.billNo || '', UNITS[unitOf(o)].label, fmtDT(o.paidAt), unitOf(o) === 'kopi' ? (o.meja ? 'Meja ' + o.meja : '-') : isJual(o) ? '-' : o.nopol, o.customerNama, o.mechanicNama || '-', its(o, 'cuci'), its(o, 'jasa'), its(o, 'part'), its(o, 'menu'), discTotal(o), o.total, o.metodeBayar, showName(o.kasir)]),
          totals: ['TOTAL', '', '', '', '', '', '', 'SUM', 'SUM', 'SUM', 'SUM', 'SUM', 'SUM', '', ''] },
        { name: 'Harian', title: 'PENDAPATAN HARIAN', subtitle: per,
          columns: [{ label: 'Tanggal', width: 18 }, { label: 'Tagihan', width: 10, type: 'int' }, { label: 'Doorsmeer', width: 15, type: 'money' }, { label: 'Bengkel', width: 15, type: 'money' }, { label: 'Coffee Shop', width: 15, type: 'money' }, { label: 'Diskon', width: 13, type: 'money' }, { label: 'Total', width: 16, type: 'money' }],
          rows: byDay.map(([k, v]) => [fmtDate(k), v.n, v.c, v.b, v.k, v.d, v.t]), totals: ['TOTAL', 'SUM', 'SUM', 'SUM', 'SUM', 'SUM', 'SUM'] },
        { name: 'Tim', title: 'KINERJA & KOMISI TIM', subtitle: per,
          columns: [{ label: 'Nama', width: 22 }, { label: 'Bagian', width: 12 }, { label: 'Tagihan', width: 9, type: 'int' }, { label: 'Nilai Layanan', width: 15, type: 'money' }, { label: 'Nilai Sparepart', width: 16, type: 'money' }, { label: 'Komisi', width: 15, type: 'money' }],
          rows: byMech, totals: ['TOTAL', '', 'SUM', 'SUM', 'SUM', 'SUM'] },
        { name: 'Produk', title: 'PENJUALAN PAKET, MENU & SPAREPART', subtitle: per,
          columns: [{ label: 'Jenis', width: 12 }, { label: 'Nama', width: 34 }, { label: 'Qty', width: 8, type: 'int' }, { label: 'Omzet', width: 15, type: 'money' }, { label: 'HPP', width: 15, type: 'money' }, { label: 'Laba', width: 15, type: 'money' }],
          rows: [['cuci', 'Paket cuci'], ['menu', 'Menu'], ['part', 'Sparepart'], ['jasa', 'Jasa']].flatMap(([ty, l]) => byItem(ty).map(([k, v]) => [l, k, v.q, v.t, v.h, v.t - v.h])), totals: ['TOTAL', '', 'SUM', 'SUM', 'SUM', 'SUM'] },
        { name: 'Pengeluaran', title: 'PENGELUARAN', subtitle: per,
          columns: [{ label: 'Tanggal', width: 14 }, { label: 'Unit', width: 13 }, { label: 'Kategori', width: 22 }, { label: 'Keterangan', width: 40 }, { label: 'Metode', width: 11 }, { label: 'Dicatat oleh', width: 16 }, { label: 'Jumlah', width: 16, type: 'money' }],
          rows: exps.map((e) => [fmtDate(e.tanggal), UNITS[e.unit]?.label || 'Umum', e.kategori, e.keterangan || '', e.metode || '', showName(e.oleh) || '', Number(e.jumlah) || 0]), totals: ['TOTAL', '', '', '', '', '', 'SUM'] },
      ];
      download(`Laporan-AM-Doorsmeer-${uf}-${from}_${to}.xlsx`, await buildXlsx(sheets));
      audit('Unduh laporan Excel', `${from} s/d ${to} · ${uName}`);
      toast('Laporan Excel diunduh');
    } catch (e) { toast(e.message, 'err'); } finally { btn.disabled = false; }
  });
  draw();
}

/* =========================================================
   PENGATURAN
   ========================================================= */
async function pageSettings() {
  setTitle(isAdmin() ? 'Pengaturan' : 'Akun Saya');
  const staff = isAdmin() ? await db.list('staff') : [];
  const url = new URL('booking.html', location.href).href;
  view.innerHTML = `
  <div class="cols">
    <div class="stack">
      ${!isAdmin() ? '' : `<section class="card"><h2>Profil Usaha</h2>
        <form id="fSet">${fieldsHTML([
          { name: 'nama', label: 'Nama usaha (tampil di nota & kuitansi)', required: true, full: true },
          { name: 'alamat', label: 'Alamat', type: 'textarea', rows: 2, full: true },
          { name: 'hp', label: 'No. Telp / WhatsApp usaha', type: 'tel' },
          { name: 'jamBuka', label: 'Jam buka', placeholder: 'Setiap hari, 08.00–21.00' },
          { name: 'jamTutupKas', label: 'Jam pengingat tutup kas', type: 'time', placeholder: '17:00' },
          { name: 'tanggalGajian', label: 'Tanggal gajian (gaji + komisi)', type: 'number', min: 1, attrs: 'max="31"', placeholder: '30' },
          { name: 'catatanNota', label: 'Catatan di nota & kuitansi', type: 'textarea', rows: 2, full: true, placeholder: 'Terima kasih. Garansi jasa servis 7 hari…' },
        ], S.settings)}
        <h3 class="sub-h">Program pelanggan & kebijakan</h3>
        ${fieldsHTML([
          { name: 'poinAktif', label: 'Aktifkan poin member (semua unit)', type: 'checkbox', full: true },
          { name: 'poinPer', label: 'Belanja per 1 poin (Rp)', type: 'number', step: 1000, help: 'mis. 10.000 → belanja Rp 50.000 dapat 5 poin' },
          { name: 'nilaiPoin', label: 'Nilai tukar 1 poin (Rp)', type: 'number', step: 50, help: 'potongan saat poin ditukar di kasir' },
          { name: 'kartuCuciN', label: 'Kartu cuci: cuci ke-… gratis', type: 'number', min: 2, help: 'mis. 10 → setelah 9× cuci berbayar, cuci ke-10 gratis' },
          { name: 'garansiHari', label: 'Garansi servis bengkel (hari)', type: 'number', min: 0, help: '0 = tanpa garansi' },
        ], S.settings)}
        <div class="form-actions"><button class="btn primary" type="submit">Simpan</button></div></form>
      </section>`}
      ${isAdmin() ? `<section class="card flush"><div class="card-head pad"><h2>Staf & Hak Akses</h2><div class="btn-row">
          <button class="btn sm primary" id="addStaff">${icon('plus')}Buat akun staf</button>
          <button class="btn sm ghost" id="addStaffUid">Tambah via UID</button></div></div>
        ${table([
          { label: 'Nama', render: (s) => `<b>${esc(showName(s.nama))}</b><div class="muted small">${esc(s.email || '')}</div>` },
          { label: 'Peran', render: (s) => `<span class="chip ${{ staf: 's-antri', mekanik: 's-kerja', admin: 's-selesai' }[s.role] || 's-lunas'}">${roleLabel(s.role, s.bagian)}</span>` },
          { label: '', cls: 'r', render: (s) => (s.id === S.user.uid ? '<span class="muted small">Anda</span>'
              : s.role === 'superadmin' || (s.email || '').toLowerCase() === SUPER ? '<span class="muted small">Management</span>'
              : s.role === 'admin' && !isSuper() ? '<span class="muted small">—</span>'
              : `<button class="icon-btn" data-rmstaff="${s.id}" title="Cabut akses">${icon('trash')}</button>`) },
        ], staff.sort((a, b) => (a.role === 'superadmin' ? -1 : b.role === 'superadmin' ? 1 : String(a.nama).localeCompare(String(b.nama)))))}
        <p class="muted small pad"><b>Kasir</b>: kasir terpadu, cuci, servis, pesanan kopi & papan barista, booking, pelanggan (tanpa hapus), catat pengeluaran — tanpa akses modal/HPP, laba, harga & data master.
        <b>Admin</b>: akses penuh kecuali mengelola Management. <b>Mekanik / Pencuci / Barista</b>: dibuat dari menu Tim Lapangan › Login, hanya melihat pekerjaan & penghasilannya sendiri.</p></section>` : ''}
    </div>
    <div class="stack">
      <section class="card"><h2>Notifikasi Booking</h2>
        <p class="small">Perangkat ini: <b id="nStat"></b></p>
        <div class="btn-row wrap"><button class="btn sm primary" id="nOn">${icon('bell')}Aktifkan di perangkat ini</button><button class="btn sm" id="nTest">Tes bunyi & notifikasi</button></div>
        <ul class="notif-list">
          <li>Aplikasi terbuka / di latar belakang: <b>bunyi + notifikasi langsung</b> saat booking masuk.</li>
          <li>Aplikasi ditutup: ${VAPID_KEY ? '<b>aktif</b> lewat notifikasi push.' : '<b>belum aktif</b> — perlu pengaturan tambahan oleh pengelola sistem.'}</li>
          <li>iPhone/iPad: install aplikasi ke Layar Utama dulu (iOS 16.4+), lalu aktifkan dari aplikasi yang terpasang.</li>
        </ul></section>
      <section class="card"><h2>Booking Online</h2>
        <p class="muted small">Bagikan link ini ke pelanggan (bio Instagram, status WhatsApp, Google Maps).</p>
        <div class="copy-row"><input readonly value="${esc(url)}"><button class="btn" id="cpUrl">Salin</button></div>
        <a class="btn ghost sm" href="booking.html" target="_blank" rel="noopener">Buka halaman booking ↗</a></section>
      <section class="card"><h2>Akun Saya</h2>
        <dl class="info-list"><dt>Nama</dt><dd>${esc(S.staff?.nama || '-')}</dd><dt>Email</dt><dd>${esc(S.user.email || '-')}</dd>
        <dt>Peran</dt><dd>${roleLabel(S.staff?.role)}</dd><dt>UID</dt><dd><code class="small">${esc(S.user.uid)}</code></dd></dl>
        <button class="btn sm" id="resetPw">${icon('edit')}Ganti kata sandi (via email)</button></section>
      ${isAdmin() ? `<section class="card"><h2>Data & Cadangan</h2>
        <p class="muted small">Unduh seluruh data usaha dalam format JSON sebagai cadangan. (Membaca semua data — cukup seminggu sekali.)</p>
        <div class="btn-row wrap"><button class="btn" id="backup">${icon('download')}Unduh cadangan (JSON)</button>
        ${db.demo ? `<button class="btn ghost danger" id="resetDemo">${icon('undo')}Reset data demo</button>` : ''}</div></section>` : ''}
      <section class="card about"><img src="logo-dark.png" alt=""><p class="muted small">AM Doorsmeer v${VERSION}<br>${db.demo ? 'Mode demo' : 'Data tersinkron online'}<br>Copyright © SRISP 2026</p></section>
    </div>
  </div>`;

  $('#resetPw').onclick = async () => {
    try { await db.resetPassword(S.user.email); toast('Tautan ganti kata sandi dikirim ke ' + S.user.email); } catch (e) { toast(e.message, 'err'); }
  };
  const nUpd = () => {
    const st = notifState();
    $('#nStat').textContent = st === 'granted' ? (localStorage.getItem('am_push') ? 'Aktif (termasuk saat aplikasi ditutup)' : 'Aktif saat aplikasi terbuka') : st === 'denied' ? 'Diblokir — izinkan dari pengaturan situs di browser' : st === 'unsupported' ? 'Browser tidak mendukung' : 'Belum diaktifkan';
  };
  nUpd();
  $('#nOn').onclick = async () => { try { const push = await enableNotifications(); toast(push ? 'Notifikasi push aktif' : 'Notifikasi aktif saat aplikasi terbuka'); } catch (e) { toast(e.message, 'err'); } nUpd(); };
  $('#nTest').onclick = async () => { beep(); const ok = await showSysNotif('Tes notifikasi AM Doorsmeer', 'Notifikasi booking berfungsi di perangkat ini.', 'tes'); if (!ok) toast('Bunyi berfungsi. Notifikasi sistem belum diizinkan.', 'err'); };
  $('#cpUrl').onclick = () => { navigator.clipboard?.writeText(url); toast('Link disalin'); };
  $('#fSet') && ($('#fSet').onsubmit = async (e) => {
    e.preventDefault();
    if (!isAdmin()) return;
    const d = formData(e.target);
    await db.set('settings', 'bengkel', d);
    audit('Ubah profil usaha', d.nama, diffText(S.settings, d, ['nama', 'alamat', 'hp', 'jamBuka', 'jamTutupKas', 'tanggalGajian', 'catatanNota']));
    S.settings = { ...S.settings, ...d };
    toast('Profil usaha disimpan');
  });
  const roleOpts = isSuper() ? [['staf', 'Kasir'], ['admin', 'Admin (akses penuh)']] : [['staf', 'Kasir']];
  $('#addStaff')?.addEventListener('click', () => modal({
    title: 'Buat Akun Staf', submit: 'Buat akun',
    body: fieldsHTML([
      { name: 'nama', label: 'Nama', required: true, full: true },
      { name: 'email', label: 'Email login', type: 'email', required: true, full: true },
      { name: 'password', label: 'Kata sandi awal (min. 6 karakter)', type: 'text', required: true, attrs: 'minlength="6" autocomplete="new-password"' },
      { name: 'role', label: 'Peran', type: 'select', options: roleOpts },
      { name: 'gajiPokok', label: 'Gaji pokok per bulan (Rp, opsional)', type: 'number', step: 50000, full: true },
    ]),
    onSubmit: async (d) => {
      try {
        const uid = await db.createUser(d.email, d.password);
        await db.set('staff', uid, { nama: d.nama, email: d.email, role: d.role });
        if (d.gajiPokok) await db.set('payroll', uid, { gajiPokok: d.gajiPokok, nama: d.nama, peran: roleLabel(d.role) });
        audit('Buat akun staf', d.nama, `${d.email} · ${roleLabel(d.role)}`);
        toast('Akun staf dibuat: ' + d.email); pageSettings();
      } catch (err) {
        if (/email-already-in-use/.test(err.code || err.message)) { toast('Email sudah terdaftar. Gunakan "Tambah via UID".', 'err'); return false; }
        if (/weak-password/.test(err.code || '')) { toast('Kata sandi terlalu lemah (min. 6 karakter).', 'err'); return false; }
        throw err;
      }
    },
  }));
  $('#addStaffUid')?.addEventListener('click', () => modal({
    title: 'Tambah Staf via UID',
    body: `<p class="muted small">Untuk akun login yang sudah ada. Kode akun (UID) tampil di layar saat orang tersebut mencoba login.</p>` + fieldsHTML([
      { name: 'uid', label: 'UID akun', required: true, full: true },
      { name: 'nama', label: 'Nama', required: true },
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'role', label: 'Peran', type: 'select', options: roleOpts },
    ]),
    onSubmit: async (d) => { await db.set('staff', d.uid, { nama: d.nama, email: d.email, role: d.role }); audit('Tambah staf via UID', d.nama, roleLabel(d.role)); toast('Staf ditambahkan'); pageSettings(); },
  }));
  $$('[data-rmstaff]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmDelete('Cabut akses staf ini? Akunnya tidak bisa lagi masuk ke aplikasi.', 'Cabut akses'))) return;
    const st = staff.find((x) => x.id === b.dataset.rmstaff);
    await db.remove('staff', b.dataset.rmstaff);
    audit('Cabut akses staf', showName(st?.nama) || b.dataset.rmstaff, `${st?.email || ''} · ${roleLabel(st?.role)}`);
    if (st?.role === 'mekanik' && st.mechanicId) await db.update('mechanics', st.mechanicId, { loginUid: '', loginEmail: '' }).catch(() => {});
    pageSettings();
  }));
  $('#backup')?.addEventListener('click', async () => {
    const cols = ['settings', 'staff', 'customers', 'vehicles', 'mechanics', 'services', 'parts', 'washPackages', 'menu', 'orders', 'bills', 'bookings', 'stockLogs', 'expenses', 'receipts', 'cashSessions'];
    const out = { exportedAt: nowISO(), app: 'AM Doorsmeer' };
    for (const c of cols) out[c] = await db.list(c).catch(() => []);
    audit('Unduh cadangan data');
    download(`backup-amdoorsmeer-${today()}.json`, JSON.stringify(out, null, 2), 'application/json', false);
  });
  $('#resetDemo')?.addEventListener('click', async () => {
    if (!(await confirmBox('Kembalikan semua data demo ke kondisi awal?', 'Reset', true))) return;
    await db.resetDemo(); location.hash = '#dashboard'; location.reload();
  });
}

setupTheme();
setupPWA();
start();
