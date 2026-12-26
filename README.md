# AM Doorsmeer v1.3

**Doorsmeer · Bengkel & Sparepart · Coffee Shop — satu aplikasi, satu kasir.**

Aplikasi web + PWA (bisa di-install di HP/komputer) untuk mengelola tiga usaha dalam satu lokasi:

| Unit | Isi |
|---|---|
| **Doorsmeer** | Antrean cuci motor & mobil, paket cuci per jenis kendaraan, pencuci & komisi, kabar "sudah bersih" via WhatsApp |
| **Bengkel** | Work order servis, jual sparepart langsung, stok otomatis, pengingat servis berkala |
| **Coffee Shop** | Layar pesan cepat (POS), menu & HPP, papan barista realtime, pesanan "bayar nanti" |
| **Riwayat Kendaraan** | Tracking per no. polisi: kapan terakhir cuci, ganti oli (tanggal & km), servis — linimasa lengkap & kirim ke WhatsApp |
| **Program pelanggan** | Poin member semua unit (dapat & tukar di kasir), kartu cuci (cuci ke-N gratis) |
| **Stok & keuangan** | Stok bahan + resep (kopi & cuci), supplier, hutang supplier, piutang pelanggan (bayar tempo) |
| **Layanan pelanggan** | Link status online, layar antrean TV, cek kondisi/inspeksi + foto, garansi servis |
| **Kasir terpadu** | Tagihan cuci + servis + sparepart + kopi dibayar **sekali** → **satu kuitansi gabungan** (PDF, QR verifikasi, kirim WhatsApp) |

Hosting: **GitHub Pages** (atau Firebase Hosting) · Database & login: **Firebase**.

> Copyright © SRISP 2026. All rights reserved.

---

## ⚡ Sudah tersambung ke Firebase — lakukan 4 langkah ini sekali

Project: **amcarwash-486fe** · Akun Management: **ptautomitrautama@gmail.com** (sudah diisi di `firebase-config.js` & `firestore.rules`).

1. **Authentication** › Sign-in method → aktifkan **Email/Password**.
2. **Authentication** › Users › **Add user** → email `ptautomitrautama@gmail.com` + kata sandi pilihan Anda (ini login tombol **Management**).
3. **Authentication** › Settings › **Authorized domains** → tambahkan domain hosting Anda (mis. `USERNAME.github.io` atau domain sendiri).
4. **Firestore Database** › Create database (lokasi `asia-southeast2`, production mode) → tab **Rules** → hapus isinya, tempel seluruh isi file `firestore.rules` → **Publish**.

Lalu upload semua file ke hosting (lihat bagian 1), buka aplikasinya, login **Management**, isi **Pengaturan › Profil Usaha**, dan tambahkan akun Kasir/Admin di Pengaturan › Staf & Hak Akses.

## 0. Coba dulu (mode demo)

> Versi ini sudah memakai Firebase. Untuk mode demo, kosongkan `apiKey` di `firebase-config.js`.

`firebase-config.js` sengaja **kosong** → aplikasi berjalan dalam **mode demo**: data contoh tersimpan di browser, tidak perlu server.
Buka `index.html` lewat hosting (GitHub Pages) atau server lokal, lalu tekan **Masuk**.

| Akun demo | Peran |
|---|---|
| `demo@amdoorsmeer.id` (otomatis terisi) | Admin |
| `kasir@amdoorsmeer.id` | Kasir |
| `mekanik@amdoorsmeer.id` | Mekanik (portal tim) |
| `pencuci@amdoorsmeer.id` | Pencuci (portal tim) |
| Tombol **Management** | Management / pemilik |

Kata sandi bebas. Reset data contoh: Pengaturan › Data & Cadangan › *Reset data demo*.

---

## Semua file berada di SATU folder (tanpa subfolder)

Supaya bisa di-upload ke GitHub langsung dari HP.

```
index.html            ← halaman depan (login staf + tombol MANAGEMENT)
booking.html          ← booking online pelanggan (cuci / servis)
status.html           ← status cuci/servis/pesanan untuk pelanggan (link acak)
antrean.html          ← layar antrean untuk TV ruang tunggu
kuitansi.html         ← kuitansi online (verifikasi via QR)
app.js db.js util.js pwa.js theme.js receipt.js booking.js kuitansi.js status.js antrean.js guide.js
version.js xlsx.js pdfreport.js style.css
lib-jspdf.js lib-qrcode.js lib-barcode.js lib-zip.js
firebase-config.js    ← isi config Firebase Anda (kosong = mode demo)
sw.js manifest.json   ← PWA
logo.png logo-dark.png logo-light.png logo-doc.png emblem.png
icon-192.png icon-512.png icon-maskable-512.png apple-touch-icon.png
firestore.rules firestore.indexes.json firebase.json .firebaserc .nojekyll
functions/            ← (opsional) notifikasi push — deploy dari komputer
```

Folder `logo/` di zip berisi file sumber logo (SVG & PNG besar) — tidak perlu di-upload ke hosting.

## 1. Upload ke GitHub (dari HP)

1. Buat repository baru di github.com.
2. **Add file › Upload files** → pilih **semua file** hasil ekstrak (kecuali folder `logo/` dan `functions/`) → **Commit changes**.
3. **Settings › Pages** → Source: *Deploy from a branch* → Branch `main` / `/ (root)` → Save.
4. Tunggu 1–2 menit, buka `https://USERNAME.github.io/NAMA-REPO/`.

**Domain sendiri (opsional):** buat file `CNAME` berisi nama domain Anda, arahkan DNS (A record ke 185.199.108–111.153, CNAME `www` ke `USERNAME.github.io`), lalu isi *Custom domain* di Settings › Pages dan aktifkan *Enforce HTTPS*.

## 2. Pakai sungguhan: buat project Firebase (sekali saja)

1. [console.firebase.google.com](https://console.firebase.google.com) → **Add project** (mis. `am-doorsmeer`).
2. **Build › Authentication › Sign-in method** → aktifkan **Email/Password**.
3. **Authentication › Users › Add user** → buat akun **Management** (email & kata sandi pemilik).
4. **Authentication › Settings › Authorized domains** → tambahkan `USERNAME.github.io` (dan domain sendiri bila ada).
5. **Build › Firestore Database** → *Create database* (lokasi `asia-southeast2` Jakarta, production mode).
6. **Project settings › General › Your apps › Web (</>)** → daftarkan app → salin objek `firebaseConfig`.
7. Edit **`firebase-config.js`**:
   - tempel nilai `firebaseConfig`,
   - ganti `SUPERADMIN_EMAIL` dengan email Management dari langkah 3.
8. Edit **`firestore.rules`**: ganti `owner@amdoorsmeer.id` di fungsi `isSuper()` dengan email yang sama → salin seluruh isinya ke **Firestore › Rules** → **Publish**.
9. Edit `.firebaserc` (hanya bila memakai Firebase Hosting/Functions): ganti `GANTI-ID-PROJECT-FIREBASE` dengan Project ID.
10. Upload ulang file yang diubah ke GitHub.

Setelah itu login **Management** (tombol pojok kanan atas, cukup kata sandi), isi **Pengaturan › Profil Usaha**, lalu isi data master: **Paket Cuci**, **Menu**, **Sparepart**, **Daftar Jasa**, **Tim Lapangan**, dan buat akun **Kasir/Admin** di Pengaturan › Staf & Hak Akses.

## 3. Login & hak akses

| Fitur | Management | Admin | Kasir | Tim (mekanik/pencuci/barista) |
|---|:-:|:-:|:-:|:-:|
| Kasir terpadu, cuci, servis, pesan kopi, papan barista, booking | ✓ | ✓ | ✓ | – |
| Ubah harga item & diskon langsung | ✓ | ✓ | ajukan | – |
| Batalkan pembayaran | ✓ | ✓ | ajukan koreksi | – |
| Hapus transaksi lunas | ✓ | – | – | – |
| Data master (paket cuci, menu, sparepart, jasa, tim) | ✓ | ✓ | lihat | – |
| Modal sparepart & HPP menu, laba rugi, Excel | ✓ | ✓ | – | – |
| Pengeluaran | semua | semua | catat milik sendiri | – |
| Komisi tim & penggajian | ✓ | ✓ | – | milik sendiri |
| Pengaturan usaha & staf | ✓ | ✓ (Kasir & Tim) | – | – |

Akun mekanik/pencuci/barista dibuat di **Tim Lapangan › Login**.

## 4. Install sebagai aplikasi (PWA)

- **Android (Chrome):** tombol **Install Aplikasi** di halaman login, atau menu ⋮ › *Instal aplikasi*.
- **iPhone (Safari):** Bagikan › *Tambah ke Layar Utama*.

Pintasan ikon: Kasir, Cuci Baru, Coffee Shop, Servis Baru.

---

## Alur harian singkat

1. **Buka kas** (kasir).
2. Kendaraan datang → **Cuci Baru** / **Servis Baru**. Pelanggan menunggu → **Pesan Kopi** (*bayar nanti*).
3. Selesai dicuci/diservis → tagihan otomatis muncul di **Kasir**.
4. Di **Kasir**, centang semua tagihan pelanggan → **Bayar** → satu kuitansi gabungan (WhatsApp / PDF / cetak ½ A4).
5. **Tutup kas** → Management memverifikasi setoran.

Panduan lengkap ada di menu **Panduan** dalam aplikasi (tombol **?** di setiap halaman).

## Fitur lain

- Dashboard 3 unit: pendapatan per unit, tagihan siap bayar, antrean cuci/bengkel/kopi
- Laporan **per unit usaha**: laba rugi, HPP sparepart & menu, komisi, biaya per unit, arus kas, unduh Excel (7 sheet)
- Pengeluaran bisa ditandai untuk unit tertentu (Bahan Cuci, Bahan Kopi & Dapur, dll.)
- Kas harian dengan hitung pecahan, selisih & setoran
- Persetujuan diskon & koreksi oleh Management (realtime)
- Penggajian: gaji pokok semua karyawan + komisi tim, slip PDF & WhatsApp
- Booking online cuci & servis, notifikasi booking
- Jejak aktivitas (audit log), mode terang/gelap, data tetap terbaca saat offline

## Struktur data Firestore

`settings`, `staff`, `customers`, `vehicles`, `orders` (field `unit`: `cuci` / `bengkel` / `kopi`), `bills` (transaksi kasir gabungan), `receipts`, `washPackages`, `menu`, `menuCosts`, `parts`, `partCosts`, `services`, `mechanics` (field `bagian`), `bookings`, `expenses`, `payroll`, `cashSessions`, `discountRequests`, `corrections`, `stockLogs`, `auditLogs`, `pushTokens`.

## Opsional: Firebase Hosting & notifikasi push

`firebase.json` sudah disiapkan (folder publik = root). Dari komputer: `npm i -g firebase-tools && firebase login && firebase deploy`.
Notifikasi push saat aplikasi tertutup memerlukan `VAPID_KEY` di `firebase-config.js` dan deploy folder `functions/` (paket Blaze).

---

Copyright © SRISP 2026. All rights reserved.
