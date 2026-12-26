// Lapisan data — Firebase (Auth + Firestore) atau Mode Demo (localStorage)
// AM Doorsmeer · Copyright © SRISP 2026
import * as CFG from './firebase-config.js';
const { firebaseConfig } = CFG;

const FB_VERSION = '10.12.2';
export const isDemo = !firebaseConfig?.apiKey || /GANTI/i.test(firebaseConfig.apiKey);

const now = () => new Date().toISOString();
const clean = (o) => JSON.parse(JSON.stringify(o)); // buang nilai undefined

/* =========================================================
   FIREBASE
   ========================================================= */
async function createFirebase() {
  const base = `https://www.gstatic.com/firebasejs/${FB_VERSION}/`;
  const [{ initializeApp, deleteApp }, fs, au] = await Promise.all([
    import(base + 'firebase-app.js'),
    import(base + 'firebase-firestore.js'),
    import(base + 'firebase-auth.js'),
  ]);
  const app = initializeApp(firebaseConfig);
  // App Check (reCAPTCHA v3) — aktif jika RECAPTCHA_SITE_KEY diisi di firebase-config.js
  if (CFG.RECAPTCHA_SITE_KEY) {
    try {
      const ac = await import(base + 'firebase-app-check.js');
      ac.initializeAppCheck(app, { provider: new ac.ReCaptchaV3Provider(CFG.RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true });
    } catch (e) { console.warn('App Check gagal dimuat', e); }
  }
  let fdb;
  try {
    // Cache offline (PWA): data tetap terbaca saat sinyal hilang
    fdb = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  } catch { fdb = fs.getFirestore(app); }
  const auth = au.getAuth(app);
  const ref = (c, id) => fs.doc(fdb, c, id);
  const build = (c, filters = [], opts = {}) => {
    const parts = filters.map(([f, op, v]) => fs.where(f, op, v));
    if (opts.orderBy) parts.push(fs.orderBy(opts.orderBy, opts.desc ? 'desc' : 'asc'));
    if (opts.limit) parts.push(fs.limit(opts.limit));
    return fs.query(fs.collection(fdb, c), ...parts);
  };

  return {
    async list(c) {
      const snap = await fs.getDocs(fs.collection(fdb, c));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async get(c, id) {
      const d = await fs.getDoc(ref(c, id));
      return d.exists() ? { id: d.id, ...d.data() } : null;
    },
    async add(c, data) {
      const r = await fs.addDoc(fs.collection(fdb, c), { ...clean(data), createdAt: now(), updatedAt: now() });
      return r.id;
    },
    async set(c, id, data) {
      await fs.setDoc(ref(c, id), { ...clean(data), updatedAt: now() }, { merge: true });
    },
    async update(c, id, data) {
      await fs.updateDoc(ref(c, id), { ...clean(data), updatedAt: now() });
    },
    async remove(c, id) {
      await fs.deleteDoc(ref(c, id));
    },
    async adjustStock(partId, delta) {
      await fs.updateDoc(ref('parts', partId), { stok: fs.increment(delta), updatedAt: now() });
    },
    // Tambah/kurangi angka secara atomik (stok bahan, poin pelanggan, dll.)
    async adjust(c, id, field, delta) {
      await fs.updateDoc(ref(c, id), { [field]: fs.increment(delta), updatedAt: now() });
    },
    async query(c, field, value) {
      const snap = await fs.getDocs(fs.query(fs.collection(fdb, c), fs.where(field, '==', value)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    // filters: [[field, op, value], ...]  opts: { orderBy, desc, limit }
    async find(c, filters = [], opts = {}) {
      const snap = await fs.getDocs(build(c, filters, opts));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    watchQ(c, filters, cb, onErr, opts = {}) {
      return fs.onSnapshot(build(c, filters, opts), (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => onErr?.(e));
    },
    // Hitung jumlah dokumen (1 pembacaan per 1.000 dokumen) — hemat kuota
    async count(c, filters = []) {
      const snap = await fs.getCountFromServer(build(c, filters));
      return snap.data().count;
    },
    // Token notifikasi push (Firebase Cloud Messaging)
    async pushToken(vapidKey, swReg) {
      const m = await import(base + 'firebase-messaging.js');
      if (!(await m.isSupported())) throw new Error('Browser ini belum mendukung notifikasi push.');
      return m.getToken(m.getMessaging(app), { vapidKey, serviceWorkerRegistration: swReg });
    },
    // Realtime: memanggil cb setiap ada perubahan data
    watch(c, field, value, cb, onErr) {
      const q = field ? fs.query(fs.collection(fdb, c), fs.where(field, '==', value)) : fs.collection(fdb, c);
      return fs.onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => onErr?.(e));
    },
    async unset(c, id, fields) {
      await fs.updateDoc(ref(c, id), Object.fromEntries(fields.map((f) => [f, fs.deleteField()])));
    },
    onAuth(cb) {
      au.onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email } : null));
    },
    async login(email, password) {
      await au.signInWithEmailAndPassword(auth, email, password);
    },
    async logout() {
      await au.signOut(auth);
    },
    // Konfirmasi ulang kata sandi akun yang sedang login (dipakai sebelum menghapus data)
    async verifyPassword(pw) {
      const u = auth.currentUser;
      if (!u?.email) throw new Error('Sesi berakhir. Silakan login ulang.');
      await au.reauthenticateWithCredential(u, au.EmailAuthProvider.credential(u.email, pw));
    },
    async resetPassword(email) {
      await au.sendPasswordResetEmail(auth, email);
    },
    // Membuat akun staf baru tanpa membuat admin ter-logout (pakai app sekunder)
    async createUser(email, password) {
      const sec = initializeApp(firebaseConfig, 'sec-' + Date.now());
      try {
        const sa = au.getAuth(sec);
        const cred = await au.createUserWithEmailAndPassword(sa, email, password);
        const uid = cred.user.uid;
        await au.signOut(sa);
        return uid;
      } finally { await deleteApp(sec).catch(() => {}); }
    },
  };
}

/* =========================================================
   MODE DEMO (localStorage)
   ========================================================= */
const KEY = 'amdoorsmeer_demo_v3';
const AUTH_KEY = 'amdoorsmeer_demo_user';
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function createLocal() {
  let data = null;
  let memUser = null;
  try { data = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (!data) data = seedData();
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {} };
  const reload = () => { try { const d = JSON.parse(localStorage.getItem(KEY)); if (d) data = d; } catch {} };
  persist();
  const col = (c) => (data[c] ||= {});
  const test = (v, [f, op, x]) => {
    const a = v[f];
    switch (op) {
      case '==': return a === x;
      case '!=': return a !== x && a !== undefined;
      case 'in': return x.includes(a);
      case 'array-contains': return Array.isArray(a) && a.includes(x);
      case '>=': return a !== undefined && a !== '' && a >= x;
      case '<=': return a !== undefined && a !== '' && a <= x;
      case '>': return a !== undefined && a !== '' && a > x;
      case '<': return a !== undefined && a !== '' && a < x;
      default: return true;
    }
  };
  const run = (c, filters = [], opts = {}) => {
    let rows = Object.entries(col(c)).filter(([, v]) => filters.every((fl) => test(v, fl))).map(([id, v]) => ({ id, ...clean(v) }));
    if (opts.orderBy) { rows.sort((a, b) => String(a[opts.orderBy] ?? '').localeCompare(String(b[opts.orderBy] ?? ''))); if (opts.desc) rows.reverse(); }
    if (opts.limit) rows = rows.slice(0, opts.limit);
    return rows;
  };
  const getUser = () => { try { return JSON.parse(sessionStorage.getItem(AUTH_KEY)) || memUser; } catch { return memUser; } };
  let authCb = null;

  return {
    async list(c) { reload(); return Object.entries(col(c)).map(([id, v]) => ({ id, ...clean(v) })); },
    async get(c, id) { reload(); const v = col(c)[id]; return v ? { id, ...clean(v) } : null; },
    async add(c, d) { reload(); const id = rid(); col(c)[id] = { ...clean(d), createdAt: now(), updatedAt: now() }; persist(); return id; },
    async set(c, id, d) { reload(); col(c)[id] = { ...(col(c)[id] || {}), ...clean(d), updatedAt: now() }; persist(); },
    async update(c, id, d) {
      reload();
      if (!col(c)[id]) throw new Error('Data tidak ditemukan');
      Object.assign(col(c)[id], clean(d), { updatedAt: now() });
      persist();
    },
    async remove(c, id) { reload(); delete col(c)[id]; persist(); },
    async query(c, field, value) { reload(); return Object.entries(col(c)).filter(([, v]) => v[field] === value).map(([id, v]) => ({ id, ...clean(v) })); },
    async find(c, filters = [], opts = {}) { reload(); return run(c, filters, opts); },
    async count(c, filters = []) { reload(); return run(c, filters).length; },
    watchQ(c, filters, cb, onErr, opts = {}) {
      let last = '';
      const tick = () => { reload(); const rows = run(c, filters, opts); const sig = JSON.stringify(rows); if (sig !== last) { last = sig; cb(rows); } };
      tick();
      const h = setInterval(tick, 2000);
      return () => clearInterval(h);
    },
    async pushToken() { throw new Error('Notifikasi push tidak tersedia dalam mode demo.'); },
    watch(c, field, value, cb) {
      let last = '';
      const tick = () => {
        reload();
        const rows = Object.entries(col(c)).filter(([, v]) => !field || v[field] === value).map(([id, v]) => ({ id, ...clean(v) }));
        const sig = JSON.stringify(rows);
        if (sig !== last) { last = sig; cb(rows); }
      };
      tick();
      const h = setInterval(tick, 2000);
      return () => clearInterval(h);
    },
    async unset(c, id, fields) { reload(); const v = col(c)[id]; if (v) { fields.forEach((f) => delete v[f]); persist(); } },
    async adjustStock(id, delta) { reload(); const p = col('parts')[id]; if (p) { p.stok = (Number(p.stok) || 0) + delta; persist(); } },
    async adjust(c, id, field, delta) { reload(); const p = col(c)[id]; if (p) { p[field] = (Number(p[field]) || 0) + delta; p.updatedAt = new Date().toISOString(); persist(); } },
    onAuth(cb) { authCb = cb; setTimeout(() => cb(getUser()), 250); },
    async login(email) {
      const e = (email || 'demo@amdoorsmeer.id').toLowerCase();
      const uid = e.includes('mekanik') ? 'demo-mek' : e.includes('pencuci') ? 'demo-cuci' : e.includes('kasir') ? 'demo-kasir' : 'demo-admin';
      memUser = { uid, email: e };
      try { sessionStorage.setItem(AUTH_KEY, JSON.stringify(memUser)); } catch {}
      authCb?.(memUser);
    },
    async verifyPassword(pw) { if (!String(pw || '').trim()) throw new Error('auth/wrong-password'); },
    async logout() { memUser = null; try { sessionStorage.removeItem(AUTH_KEY); } catch {} authCb?.(null); },
    async resetPassword() {},
    async resetDemo() { data = seedData(); persist(); },
    async createUser() { return rid(); },
  };
}

function seedData() {
  const at = (daysAgo, h = 9, m = 0) => { const t = new Date(); t.setDate(t.getDate() - daysAgo); t.setHours(h, m, 0, 0); return t.toISOString(); };
  const D = { materials: {}, suppliers: {}, hutang: {}, piutangBayar: {}, payroll: {}, partCosts: {}, menuCosts: {}, expenses: {}, customers: {}, vehicles: {}, parts: {}, services: {}, washPackages: {}, menu: {}, mechanics: {}, orders: {}, bills: {}, bookings: {}, settings: {}, staff: {} };
  const put = (c, id, v, created = at(40)) => { D[c][id] = { ...v, createdAt: created, updatedAt: created }; };

  put('settings', 'bengkel', {
    nama: 'AM Doorsmeer', alamat: 'Jl. Raya Contoh No. 12, Jakarta', hp: '081234567890',
    jamBuka: 'Setiap hari, 08.00–21.00', catatanNota: 'Terima kasih. Garansi jasa servis 7 hari — simpan kuitansi ini sebagai bukti.',
  });
  put('staff', 'demo-admin', { nama: 'Admin Demo', email: 'demo@amdoorsmeer.id', role: 'admin' });
  put('staff', 'demo-kasir', { nama: 'Kasir Demo', email: 'kasir@amdoorsmeer.id', role: 'staf' });
  put('payroll', 'demo-kasir', { gajiPokok: 2500000, nama: 'Kasir Demo', peran: 'Kasir' });
  put('staff', 'demo-mek', { nama: 'Andi Saputra', email: 'mekanik@amdoorsmeer.id', role: 'mekanik', mechanicId: 'm1', bagian: 'bengkel' });
  put('staff', 'demo-cuci', { nama: 'Rian Hidayat', email: 'pencuci@amdoorsmeer.id', role: 'mekanik', mechanicId: 'w1', bagian: 'cuci' });

  // Tim lapangan: bagian bengkel (mekanik), cuci (pencuci), kopi (barista)
  [['m1', 'Andi Saputra', 'bengkel', 'Mesin & Injeksi', '081300000001', 35, 0, 1500000], ['m2', 'Budi Santoso', 'bengkel', 'Kelistrikan & CVT', '081300000002', 30, 5, 1500000],
   ['w1', 'Rian Hidayat', 'cuci', 'Cuci mobil & poles', '081300000011', 35, 0, 1000000], ['w2', 'Joko Prasetyo', 'cuci', 'Cuci motor', '081300000012', 35, 0, 1000000],
   ['w3', 'Dedi Kurniawan', 'cuci', 'Vakum & interior', '081300000013', 30, 0, 1000000], ['b1', 'Nadia Putri', 'kopi', 'Barista', '081300000021', 5, 0, 1800000]]
    .forEach(([id, nama, bagian, spesialis, hp, komisiJasa, komisiPart, gaji]) => {
      put('mechanics', id, { nama, bagian, spesialis, hp, aktif: true, komisiJasa, komisiPart, ...(id === 'm1' ? { loginUid: 'demo-mek', loginEmail: 'mekanik@amdoorsmeer.id' } : id === 'w1' ? { loginUid: 'demo-cuci', loginEmail: 'pencuci@amdoorsmeer.id' } : {}) });
      put('payroll', 'mek_' + id, { gajiPokok: gaji, nama, peran: { bengkel: 'Mekanik', cuci: 'Pencuci', kopi: 'Barista' }[bagian] });
    });

  const svc = [
    ['s1', 'Servis Ringan Motor (Berkala)', 'Servis Berkala', 45000, 45], ['s2', 'Servis Besar Motor', 'Mesin', 150000, 180],
    ['s3', 'Ganti Oli Mesin', 'Servis Berkala', 10000, 10], ['s4', 'Tune Up Injeksi + Scan ECU', 'Mesin', 75000, 60],
    ['s5', 'Servis CVT', 'CVT', 60000, 60], ['s6', 'Ganti Kampas Rem', 'Rem', 15000, 20],
    ['s7', 'Tambal Ban Tubeless', 'Ban', 20000, 15], ['s8', 'Servis Berkala Mobil', 'Servis Berkala', 150000, 90],
    ['s9', 'Ganti Oli Mobil', 'Servis Berkala', 30000, 20], ['s10', 'Pemeriksaan Kelistrikan', 'Kelistrikan', 35000, 30],
  ];
  svc.forEach(([id, nama, kategori, harga, estimasiMenit]) => put('services', id, { nama, kategori, harga, estimasiMenit }));

  const prt = [
    ['p1', 'OLI-MPX2', 'Oli AHM MPX2 0,8 L', 'Oli', 'btl', 42000, 52000, 24, 10],
    ['p2', 'OLI-YML-MT', 'Yamalube Matic 0,8 L', 'Oli', 'btl', 40000, 50000, 18, 10],
    ['p3', 'BUSI-C7HSA', 'Busi NGK C7HSA', 'Busi', 'pcs', 15000, 22000, 30, 10],
    ['p4', 'KMP-DPN-BV', 'Kampas Rem Depan Beat/Vario', 'Rem', 'set', 28000, 45000, 4, 5],
    ['p5', 'VBELT-V125', 'V-Belt Vario 125', 'CVT', 'pcs', 95000, 135000, 3, 2],
    ['p6', 'OLI-GARDAN', 'Oli Gardan 120 ml', 'Oli', 'btl', 9000, 15000, 2, 6],
    ['p7', 'OLI-HX7-4L', 'Shell Helix HX7 10W-40 4 L', 'Oli', 'gln', 330000, 395000, 8, 3],
    ['p8', 'FLT-OLI-AVZ', 'Filter Oli Avanza/Xenia', 'Filter', 'pcs', 35000, 55000, 6, 3],
    ['p9', 'WIPER-16', 'Wiper Blade 16"', 'Body', 'pcs', 35000, 60000, 10, 4],
    ['p10', 'PARFUM-MBL', 'Parfum Mobil Gantung', 'Aksesoris', 'pcs', 8000, 15000, 25, 10],
    ['p11', 'KMP-BLK-BV', 'Kampas Rem Belakang Beat/Vario', 'Rem', 'set', 25000, 40000, 10, 4],
  ];
  prt.forEach(([id, kode, nama, kategori, satuan, hargaBeli, hargaJual, stok, stokMin]) =>
    { put('parts', id, { kode, nama, kategori, satuan, hargaJual, stok, stokMin }); put('partCosts', id, { hargaBeli }); });

  // Paket cuci: jenis = motor | mobil | semua
  const wsh = [
    ['cw1', 'Cuci Motor Reguler', 'Cuci Motor', 'motor', 15000, 20], ['cw2', 'Cuci Motor Salju (Snow Wash)', 'Cuci Motor', 'motor', 20000, 25],
    ['cw3', 'Cuci Motor + Poles Body', 'Cuci Motor', 'motor', 35000, 40], ['cw4', 'Cuci Mobil Reguler — City Car', 'Cuci Mobil', 'mobil', 40000, 40],
    ['cw5', 'Cuci Mobil Reguler — SUV/MPV', 'Cuci Mobil', 'mobil', 50000, 45], ['cw6', 'Cuci Mobil Salju + Vakum Interior', 'Cuci Mobil', 'mobil', 65000, 60],
    ['cw7', 'Cuci Kolong / Hidrolik', 'Tambahan', 'mobil', 30000, 25], ['cw8', 'Semir Ban', 'Tambahan', 'semua', 5000, 5],
    ['cw9', 'Wax / Coating Kilat', 'Tambahan', 'mobil', 75000, 40], ['cw10', 'Cuci Mesin (Engine Wash)', 'Tambahan', 'semua', 25000, 20],
  ];
  wsh.forEach(([id, nama, kategori, jenis, harga, estimasiMenit]) => put('washPackages', id, { nama, kategori, jenis, harga, estimasiMenit, aktif: true }));
  const RES_W = { cw1: [['bc1', 80]], cw2: [['bc1', 150]], cw3: [['bc1', 120], ['bc3', 30]], cw4: [['bc1', 250], ['bc4', 5]], cw5: [['bc1', 350], ['bc4', 5]], cw6: [['bc1', 450], ['bc4', 8]], cw8: [['bc2', 40]], cw9: [['bc3', 60]] };
  Object.entries(RES_W).forEach(([id, r]) => { D.washPackages[id].resep = r.map(([m, qty]) => ({ id: m, qty })); });

  const mnu = [
    ['k1', 'Kopi Susu Gula Aren', 'Kopi', 18000, 7000], ['k2', 'Americano', 'Kopi', 15000, 5000], ['k3', 'Cappuccino', 'Kopi', 22000, 8000],
    ['k4', 'Kopi Tubruk', 'Kopi', 10000, 3000], ['k5', 'Es Teh Manis', 'Non-Kopi', 6000, 1500], ['k6', 'Coklat Dingin', 'Non-Kopi', 18000, 7000],
    ['k7', 'Lemon Tea', 'Non-Kopi', 10000, 3000], ['k8', 'Indomie Goreng Telur', 'Makanan', 15000, 7000], ['k9', 'Roti Bakar Coklat Keju', 'Makanan', 15000, 6000],
    ['k10', 'Kentang Goreng', 'Camilan', 15000, 6000], ['k11', 'Pisang Goreng (5 pcs)', 'Camilan', 10000, 4000], ['k12', 'Air Mineral', 'Non-Kopi', 5000, 2500],
  ];
  // Bahan baku (stok bahan) + resep
  [['bk1', 'Biji kopi arabika (espresso)', 'kopi', 'gram', 1800, 500, 260], ['bk2', 'Susu segar', 'kopi', 'ml', 9000, 2000, 22], ['bk3', 'Gula aren cair', 'kopi', 'ml', 1500, 400, 40],
   ['bk4', 'Cup plastik 16oz + tutup', 'kopi', 'pcs', 140, 50, 900], ['bk5', 'Bubuk coklat', 'kopi', 'gram', 350, 300, 120], ['bk6', 'Teh celup', 'kopi', 'pcs', 80, 30, 400],
   ['bc1', 'Sabun salju (snow foam)', 'cuci', 'ml', 14000, 5000, 18], ['bc2', 'Semir ban', 'cuci', 'ml', 2200, 1000, 30], ['bc3', 'Wax / coating', 'cuci', 'ml', 900, 500, 150], ['bc4', 'Parfum kabin', 'cuci', 'ml', 600, 200, 60]]
    .forEach(([id, nama, unit, satuan, stok, stokMin, hargaBeli]) => put('materials', id, { nama, unit, satuan, stok, stokMin, hargaBeli }));
  const RESEP = { k1: [['bk1', 18], ['bk2', 150], ['bk3', 25], ['bk4', 1]], k2: [['bk1', 18], ['bk4', 1]], k3: [['bk1', 18], ['bk2', 180]], k4: [['bk1', 12]], k6: [['bk5', 30], ['bk2', 200], ['bk4', 1]], k5: [['bk6', 1], ['bk4', 1]],
    cw1: [['bc1', 80]], cw2: [['bc1', 150]], cw4: [['bc1', 250], ['bc4', 5]], cw5: [['bc1', 350], ['bc4', 5]], cw6: [['bc1', 450], ['bc4', 8]], cw8: [['bc2', 40]], cw9: [['bc3', 60]] };
  const OPSI = { k1: 'Ukuran: Regular, Large +6000\nSuhu: Ice, Hot\nGula: Normal, Less sugar, Tanpa gula', k3: 'Ukuran: Regular, Large +6000\nSuhu: Hot, Ice\nTambahan*: Extra shot +5000, Oat milk +7000, Sirup vanila +4000', k2: 'Suhu: Hot, Ice\nTambahan*: Extra shot +5000' };
  mnu.forEach(([id, nama, kategori, harga, hpp]) => { put('menu', id, { nama, kategori, harga, aktif: true, ...(OPSI[id] ? { opsi: OPSI[id] } : {}), ...(RESEP[id] ? { resep: RESEP[id].map(([m, qty]) => ({ id: m, qty })) } : {}) }); put('menuCosts', id, { hpp }); });
  [['sp1', 'CV Mitra Oli Jaya', '081388880001', 'Oli & sparepart', 'BCA 1234567890 a.n. CV Mitra Oli Jaya'], ['sp2', 'Roastery Nusantara', '081388880002', 'Biji kopi & susu', 'Mandiri 1300012345'], ['sp3', 'Toko Kimia Bersih', '081388880003', 'Sabun salju, semir, wax', '']]
    .forEach(([id, nama, hp, barang, rekening]) => put('suppliers', id, { nama, hp, barang, rekening, alamat: '' }));

  [['c1', 'Rudi Hartono', '081211112222', 'Jl. Melati 4'], ['c2', 'Siti Aminah', '085733334444', 'Perum Griya Asri B2'],
   ['c3', 'Dimas Pratama', '081955556666', ''], ['c4', 'Wahyu Setiawan', '087812340000', 'Gg. Kenari 9']]
    .forEach(([id, nama, hp, alamat], i) => put('customers', id, { nama, hp, alamat, hpKey: hp.replace(/^0/, '62'), namaKey: nama.toLowerCase(), poin: [42, 18, 35, 9][i] }));

  [['v1', 'c1', 'B 3421 KZT', 'motor', 'Honda', 'Vario 125', 2021, 'Hitam', 'KF41E-1234567'], ['v2', 'c2', 'B 6672 PQR', 'motor', 'Yamaha', 'NMAX 155', 2022, 'Putih', 'G3J9E-7654321'],
   ['v3', 'c3', 'B 1987 TKA', 'mobil', 'Toyota', 'Avanza', 2019, 'Silver', '1NR-F123456'], ['v4', 'c4', 'F 2231 AB', 'motor', 'Honda', 'Supra X 125', 2016, 'Biru', 'JB51E-2233445'],
   ['v5', 'c1', 'B 1250 SJD', 'mobil', 'Honda', 'Brio', 2020, 'Merah', '']]
    .forEach(([id, customerId, nopol, jenis, merk, tipe, tahun, warna, noMesin]) => put('vehicles', id, { customerId, nopol, nopolKey: nopol.replace(/\s/g, ''), jenis, merk, tipe, tahun, warna, noMesin, noMesinKey: noMesin.replace(/[^A-Z0-9]/g, '') }));

  const S = Object.fromEntries(svc.map((x) => [x[0], x]));
  const P = Object.fromEntries(prt.map((x) => [x[0], x]));
  const W = Object.fromEntries(wsh.map((x) => [x[0], x]));
  const K = Object.fromEntries(mnu.map((x) => [x[0], x]));
  const C = D.customers, V = D.vehicles, M = D.mechanics;
  const yymmdd = (iso) => { const d = new Date(iso); return String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0'); };
  let uidN = 0;
  const item = ([ref, qty = 1]) => {
    const uid = 'it' + (++uidN);
    if (ref.startsWith('cw')) return { uid, type: 'cuci', refId: ref, nama: W[ref][1], qty, harga: W[ref][4] };
    if (ref.startsWith('k')) return { uid, type: 'menu', refId: ref, nama: K[ref][1], qty, harga: K[ref][3] };
    if (ref.startsWith('s')) return { uid, type: 'jasa', refId: ref, nama: S[ref][1], qty, harga: S[ref][3] };
    return { uid, type: 'part', refId: ref, kode: P[ref][1], nama: P[ref][2], qty, harga: P[ref][6] };
  };
  const PREFIX = { cuci: 'CW', bengkel: 'WO', kopi: 'KP' };
  const mk = (id, unit, cid, vid, mid, status, created, items, extra = {}) => {
    const it = items.map(item);
    const total = it.reduce((s, x) => s + x.qty * x.harga, 0) - (extra.diskon || 0);
    const v = V[vid], c = C[cid];
    const o = {
      unit, no: `${PREFIX[unit]}${yymmdd(created)}-${id.toUpperCase()}`, status, customerId: cid || '', customerNama: c?.nama || extra.nama || 'Tamu', hp: c?.hp || '',
      vehicleId: vid || '', nopol: v?.nopol || '', nopolKey: v ? v.nopol.replace(/\s/g, '') : '', kendaraan: v ? `${v.merk} ${v.tipe}` : '', jenisKendaraan: v?.jenis || '', noMesin: v?.noMesin || '',
      km: unit === 'bengkel' ? extra.km || 12000 : 0, keluhan: extra.keluhan || (unit === 'cuci' ? 'Cuci' : unit === 'kopi' ? '' : 'Servis rutin'),
      mechanicId: mid, mechanicNama: M[mid]?.nama || '', items: it, diskon: extra.diskon || 0, total, stokDipotong: ['selesai', 'lunas'].includes(status) && unit !== 'kopi',
      ...(unit === 'kopi' ? { meja: extra.meja || '', saji: extra.saji || (status === 'lunas' ? 'disajikan' : 'baru'), sajiUids: status === 'lunas' ? it.map((x) => x.uid) : [] } : {}),
      ...(extra.jenis ? { jenis: extra.jenis } : {}),
    };
    if (status === 'lunas') {
      const paid = extra.paidAt || new Date(new Date(created).getTime() + (unit === 'kopi' ? 25 : 70) * 60000).toISOString();
      Object.assign(o, { paidAt: paid, metodeBayar: extra.metode || 'Tunai', dibayar: extra.bill ? total : Math.ceil(total / 10000) * 10000, kasir: 'Kasir Demo' });
      o.kembali = o.dibayar - total;
      if (extra.bill) Object.assign(o, { billId: extra.bill, billNo: extra.billNo });
    }
    if (status === 'selesai') o.selesaiAt = new Date(new Date(created).getTime() + 40 * 60000).toISOString();
    o.aktif = ['antri', 'dikerjakan', 'selesai'].includes(status);
    o.trackId = 'trk' + id + Math.random().toString(36).slice(2, 10);
    if (extra.metode === 'Tempo') { o.dibayar = extra.dp || 0; o.kembali = 0; o.piutangSisa = total - (extra.dp || 0); o.piutangAwal = o.piutangSisa; }
    o.bulanMasuk = created.slice(0, 7);
    o.bulanBayar = status === 'lunas' ? o.paidAt.slice(0, 7) : '';
    put('orders', id, o, created);
    return o;
  };
  // Riwayat 2 minggu terakhir
  mk('a01', 'bengkel', 'c4', 'v4', 'm1', 'lunas', at(13, 9), [['s1'], ['s3'], ['p1']], { km: 48210, keluhan: 'Mesin berisik, ganti oli' });
  mk('a02', 'cuci', 'c3', 'v3', 'w1', 'lunas', at(12, 10), [['cw5'], ['cw8']], { metode: 'QRIS' });
  mk('a03', 'kopi', '', '', 'b1', 'lunas', at(12, 10, 20), [['k1', 2], ['k11']], { nama: 'Tamu', meja: '3' });
  mk('a04', 'cuci', 'c2', 'v2', 'w2', 'lunas', at(10, 15), [['cw2']]);
  mk('a05', 'bengkel', 'c2', 'v2', 'm2', 'lunas', at(9, 11), [['s5'], ['p2'], ['p6']], { km: 15300, metode: 'Transfer', keluhan: 'Tarikan berat, CVT bunyi' });
  mk('a06', 'cuci', 'c1', 'v5', 'w1', 'lunas', at(8, 9), [['cw6'], ['cw9']], { diskon: 10000 });
  mk('a07', 'kopi', '', '', 'b1', 'lunas', at(7, 16), [['k3'], ['k9'], ['k5', 2]], { nama: 'Tamu', meja: '1', metode: 'QRIS' });
  mk('a08', 'bengkel', 'c3', 'v3', 'm1', 'lunas', at(6, 9), [['s8'], ['s9'], ['p7'], ['p8']], { km: 61200, keluhan: 'Servis berkala 60.000 km' });
  mk('a09', 'cuci', 'c4', 'v4', 'w2', 'lunas', at(5, 13), [['cw1'], ['cw10']]);
  mk('a10', 'kopi', '', '', 'b1', 'lunas', at(4, 19), [['k2'], ['k10'], ['k8']], { nama: 'Tamu', meja: '5' });
  mk('a11', 'bengkel', '', '', '', 'lunas', at(3, 14), [['p9', 2], ['p10']], { jenis: 'jual', nama: 'Pembeli Umum' });
  mk('a12', 'cuci', 'c3', 'v3', 'w3', 'lunas', at(2, 10), [['cw4'], ['cw7']], { metode: 'Debit' });
  mk('a13', 'bengkel', 'c1', 'v1', 'm2', 'lunas', at(1, 10), [['s6'], ['p11']], { km: 22400, keluhan: 'Rem belakang blong' });
  // Riwayat lebih lama (untuk contoh Riwayat Kendaraan: cuci rutin & ganti oli)
  mk('h1', 'bengkel', 'c1', 'v1', 'm1', 'lunas', at(95, 10), [['s3'], ['p1']], { km: 20100, keluhan: 'Ganti oli rutin' });
  mk('h2', 'bengkel', 'c3', 'v3', 'm1', 'lunas', at(130, 9), [['s9'], ['p7'], ['p8']], { km: 56050, keluhan: 'Ganti oli + filter' });
  mk('h3', 'cuci', 'c3', 'v3', 'w1', 'lunas', at(44, 15), [['cw4']]);
  mk('h4', 'cuci', 'c3', 'v3', 'w3', 'lunas', at(23, 11), [['cw6'], ['cw8']]);
  mk('h5', 'cuci', 'c1', 'v5', 'w1', 'lunas', at(38, 16), [['cw4']]);
  mk('h6', 'cuci', 'c1', 'v5', 'w2', 'lunas', at(22, 9), [['cw5']]);
  // Contoh servis bayar TEMPO (piutang) + hutang ke supplier
  mk('t1', 'bengkel', 'c4', 'v4', 'm2', 'lunas', at(9, 13), [['s2'], ['p5'], ['p4']], { km: 49800, metode: 'Tempo', dp: 100000, keluhan: 'Turun mesin ringan' });
  put('piutangBayar', 'pb1', { orderIds: ['t1'], noTrx: D.orders.t1.no, customerId: 'c4', nama: 'Wahyu Setiawan', jumlah: 100000, metode: 'Tunai', ket: 'Uang muka', at: D.orders.t1.paidAt, kasir: 'Kasir Demo', kasId: '' }, D.orders.t1.paidAt);
  put('hutang', 'hu1', { supplierId: 'sp1', supplier: 'CV Mitra Oli Jaya', jumlah: 1650000, sisa: 1650000, keterangan: 'Oli Shell Helix 5 gln', kategori: 'Pembelian Sparepart', unit: 'bengkel', tanggal: at(4).slice(0, 10), jatuhTempo: at(-10).slice(0, 10), oleh: 'Admin Demo' }, at(4));
  // Contoh 1 transaksi gabungan (cuci + kopi dibayar sekali di kasir) — pagi ini
  const g1 = at(0, 8, 10), gPaid = at(0, 9, 5);
  const x1 = mk('x1', 'cuci', 'c2', 'v2', 'w2', 'lunas', g1, [['cw3']], { bill: 'bill1', billNo: 'TRX' + yymmdd(g1) + '-DEMO', paidAt: gPaid });
  const x2 = mk('x2', 'kopi', 'c2', '', 'b1', 'lunas', at(0, 8, 15), [['k1'], ['k11']], { bill: 'bill1', billNo: 'TRX' + yymmdd(g1) + '-DEMO', paidAt: gPaid, meja: '2' });
  put('bills', 'bill1', { no: x1.billNo, orderIds: ['x1', 'x2'], units: ['cuci', 'kopi'], customerNama: 'Siti Aminah', hp: C.c2.hp, total: x1.total + x2.total, metodeBayar: 'Tunai', dibayar: 100000, kembali: 100000 - x1.total - x2.total, paidAt: gPaid, kasir: 'Kasir Demo' }, gPaid);
  D.orders.x1.dibayar = x1.total; D.orders.x1.kembali = 0; D.orders.x2.dibayar = x2.total; D.orders.x2.kembali = 0;
  // Antrean hari ini
  mk('b01', 'cuci', 'c1', 'v5', 'w1', 'selesai', at(0, 9, 30), [['cw5'], ['cw8']]);
  mk('b02', 'kopi', 'c1', '', 'b1', 'antri', at(0, 9, 40), [['k1'], ['k8']], { meja: 'Ruang tunggu', saji: 'disajikan' });
  D.orders.b02.sajiUids = D.orders.b02.items.map((x) => x.uid);
  mk('b03', 'cuci', 'c4', 'v4', 'w2', 'dikerjakan', at(0, 10, 15), [['cw2']]);
  mk('b04', 'cuci', 'c3', 'v3', '', 'antri', at(0, 10, 40), [['cw4']]);
  mk('b05', 'bengkel', 'c1', 'v1', 'm1', 'dikerjakan', at(0, 10, 5), [['s4'], ['p3']], { km: 23050, keluhan: 'Tarikan berat, tune up' });
  mk('b06', 'bengkel', 'c2', 'v2', 'm2', 'selesai', at(0, 8, 30), [['s1'], ['p2']], { km: 16500 });
  mk('b07', 'kopi', '', '', 'b1', 'antri', at(0, 10, 50), [['k3'], ['k6'], ['k9']], { nama: 'Tamu', meja: '4', saji: 'dibuat' });

  const dk = (n) => at(n).slice(0, 10);
  [['e1', 2, 'Listrik & Air', 650000, 'Token listrik + tagihan air', ''], ['e2', 6, 'Bahan Cuci', 420000, 'Sabun salju 20 L, semir ban, kanebo', 'cuci'], ['e3', 8, 'Bahan Kopi & Dapur', 780000, 'Biji kopi 2 kg, susu, gula aren', 'kopi'], ['e4', 1, 'Internet & Pulsa', 150000, 'Wifi bulanan', '']]
    .forEach(([id, ago, kategori, jumlah, keterangan, unit]) => put('expenses', id, { tanggal: dk(ago), kategori, jumlah, metode: 'Tunai', keterangan, unit, oleh: 'Admin Demo' }));
  const tmr = new Date(); tmr.setDate(tmr.getDate() + 1);
  const tKey = `${tmr.getFullYear()}-${String(tmr.getMonth() + 1).padStart(2, '0')}-${String(tmr.getDate()).padStart(2, '0')}`;
  put('bookings', 'b1', { layanan: 'cuci', nama: 'Agus Salim', hp: '081377778888', nopol: 'B 7788 KJL', kendaraan: 'Toyota Innova', tanggal: tKey, jam: '09:00', keluhan: 'Cuci salju + vakum interior', status: 'baru' }, at(0, 7, 40));
  put('bookings', 'b2', { layanan: 'servis', nama: 'Lina Marlina', hp: '082199990000', nopol: 'B 3310 SDA', kendaraan: 'Yamaha Aerox', tanggal: tKey, jam: '13:30', keluhan: 'Lampu indikator injeksi menyala', status: 'dikonfirmasi' }, at(1, 19));
  return D;
}

/* =========================================================
   EKSPOR
   ========================================================= */
export const db = {
  demo: isDemo,
  async init() {
    if (this._ready) return;
    Object.assign(this, isDemo ? createLocal() : await createFirebase());
    this._ready = true;
  },
};
