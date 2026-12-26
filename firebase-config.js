// =============================================================
//  KONFIGURASI FIREBASE — AM Doorsmeer
//  Copyright © SRISP 2026
//
//  Project Firebase: amcarwash-486fe (data tersimpan online di Firestore).
//  Kosongkan apiKey untuk kembali ke MODE DEMO (data di browser saja).
//  Nilai config Web Firebase bukan rahasia; keamanan data dijaga
//  oleh Firestore Rules (file firestore.rules).
// =============================================================
export const firebaseConfig = {
  apiKey: "AIzaSyBE2piZ9GTww9xFrLzPHGYabcw6e8b167Q",
  authDomain: "amcarwash-486fe.firebaseapp.com",
  projectId: "amcarwash-486fe",
  storageBucket: "amcarwash-486fe.firebasestorage.app",
  messagingSenderId: "813408426578",
  appId: "1:813408426578:web:7dee9446f43f7bb4201d8b"
};

// Email akun Management/pemilik (login lewat tombol "Management" di pojok
// kanan atas, cukup dengan kata sandi). HARUS sama dengan email di fungsi
// isSuper() pada firestore.rules.
export const SUPERADMIN_EMAIL = "ptautomitrautama@gmail.com";

// ---- Opsional (lihat README) ----
// Kunci situs reCAPTCHA v3 untuk Firebase App Check (anti-spam). Kosongkan untuk menonaktifkan.
export const RECAPTCHA_SITE_KEY = "";
// Web Push certificate (VAPID key) dari Firebase Console › Project settings › Cloud Messaging.
// Diperlukan untuk notifikasi booking saat aplikasi tertutup. Kosongkan untuk menonaktifkan.
export const VAPID_KEY = "";
