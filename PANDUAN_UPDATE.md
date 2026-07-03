# Panduan Rilis Pembaruan (Hot-Update) TerraSync SC & Aterra SC

Dokumen ini mencatat standar struktur file dan langkah-langkah yang **wajib** dipenuhi untuk membuat paket pembaruan (*hot-update*) sistem agar terhindar dari error modul dan *looping* pembaruan.

---

## 1. Struktur ZIP Pembaruan yang Wajib

Ketika mengompresi folder update (misalnya `update-v2.0.3.zip`), struktur root di dalam file ZIP harus seperti ini:

```text
update-v2.0.x.zip/
├── package.json               # Wajib (untuk sinkronisasi versi lokal)
├── app/                       # Berkas proses utama
│   ├── main.jsc               # Bytecode hasil kompilasi
│   ├── proxy.jsc
│   ├── automation.jsc
│   ├── forensic.jsc
│   ├── forensic-queue.jsc
│   ├── pinned-agent.jsc
│   ├── hwid-generator.jsc
│   ├── preload.js             # Plain JS (wajib plain text)
│   ├── automation-preload.js  # Plain JS (wajib plain text)
│   └── secure-store/          # Berkas penyimpanan aman
│       ├── index.jsc
│       └── derive-key.jsc
└── src/                       # Berkas visual & antarmuka
    ├── shell.html             # Wajib (untuk update visual header)
    └── automation.html
```

---

## 2. File-File Kunci yang Tidak Boleh Tertinggal

### 📌 `package.json` (Root ZIP)
* **Mengapa Wajib?** Fungsi `getLocalVersion()` membaca versi aktif dari file `../package.json` relatif terhadap folder `app`.
* **Dampaknya jika hilang:** Aplikasi akan gagal membaca versi, jatuh ke nilai default/fallback (`2.0.2`), dan memicu **infinite loop download** karena aplikasi selalu mengira dirinya belum ter-update.

### 📌 Berkas HTML (`src/shell.html`)
* **Mengapa Wajib?** Windows Title Bar dan header versi aplikasi dimuat dari data di dalam berkas HTML ini via `window.appInfo.version`.
* **Dampaknya jika hilang:** Header dan antarmuka visual tidak akan memperlihatkan perubahan versi atau fitur baru.

---

## 3. Langkah-Langkah Rilis Pembaruan Baru

Setiap kali Anda ingin membuat rilis baru (misalnya dari `2.0.3` ke `2.0.4`):

1. **Naikkan Versi:** Ubah `"version": "2.0.4"` di berkas `package.json` lokal.
2. **Kompilasi Bytecode:** Jalankan perintah kompilasi:
   ```powershell
   npm run compile
   ```
3. **Bungkus Berkas ZIP:** Jalankan skrip PowerShell berikut di terminal proyek untuk mengompresi berkas secara otomatis (skrip ini akan mengecualikan source code `.js` mentah Anda secara aman):
   ```powershell
   powershell -NoProfile -Command "New-Item -ItemType Directory -Force -Path 'temp-update\app', 'temp-update\src'; Copy-Item -Path 'app\*.jsc' -Destination 'temp-update\app\'; Copy-Item -Path 'app\preload.js', 'app\automation-preload.js' -Destination 'temp-update\app\'; Copy-Item -Path 'app\secure-store' -Destination 'temp-update\app\' -Recurse -Force; Remove-Item -Path 'temp-update\app\secure-store\*.js' -Force; Copy-Item -Path 'src\*.html' -Destination 'temp-update\src\'; Copy-Item -Path 'package.json' -Destination 'temp-update\'; if (Test-Path 'update-v2.0.4.zip') { Remove-Item 'update-v2.0.4.zip' -Force }; Get-ChildItem -Path 'temp-update\*' | Compress-Archive -DestinationPath 'update-v2.0.4.zip' -Force; Get-FileHash -Algorithm SHA256 'update-v2.0.4.zip'; Remove-Item 'temp-update' -Recurse -Force"
   ```
4. **Hitung Checksum:** Catat nilai SHA-256 hash hasil skrip di atas.
5. **Upload ke GitHub:** Buat Release baru `v2.0.4` di repositori publik Anda (`terrasync-updates`), unggah `update-v2.0.4.zip`, lalu perbarui berkas `update.json` di branch `main` repositori publik tersebut dengan versi dan checksum yang baru.
