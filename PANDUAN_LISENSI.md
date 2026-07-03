# Panduan Teknis: Sistem Lisensi Hardware-Locked (SHA-256)

Dokumen ini menjelaskan secara mendetail arsitektur, cara kerja, dan langkah-langkah implementasi sistem lisensi yang digunakan di dalam aplikasi **Aterra / TerraSync**. Panduan ini dirancang agar mudah dipahami untuk diterapkan pada aplikasi Node.js atau Electron lainnya.

---

## 1. Ikhtisar Sistem (System Overview)

Sistem lisensi ini menggunakan metode **Hardware-Locked (Node-Locked)**, di mana aplikasi hanya dapat berjalan pada perangkat keras (komputer) yang terdaftar. 

Keamanan sistem ini bertumpu pada dua konsep utama:
1. **Hardware ID (HWID)**: Sebuah string unik (hash SHA-256) yang mewakili identitas perangkat keras komputer pengguna.
2. **Digital Signature (Tanda Tangan Digital)**: Tanda tangan berupa hash SHA-256 yang dibuat dari gabungan `HWID` dan **Secret Salt** (kunci rahasia yang ditanam di dalam kode aplikasi).

### Format File Lisensi (`license.key`)
Lisensi disimpan dalam sebuah file bernama `license.key` di direktori aplikasi dengan format satu baris sebagai berikut:

```text
[TARGET_HWID]|[SIGNATURE]
```

*Contoh:*
```text
AA1CD5B8CF2E952878A33F463CB85FE3904B5BE77BF8AD1C4536CC81AF918B95|3606c64944dff8e0a32df25da45832f1d025ff84dbc354bdea5bdd7536325134
```

---

## 2. Cara Kerja Aliran Lisensi (License Workflow)

Sistem ini memiliki dua alur utama: **Verifikasi** (di sisi Client/Aplikasi) dan **Pembuatan** (di sisi Server/Generator).

### A. Alur Verifikasi (Sisi Aplikasi Client)
```mermaid
graph TD
    A[Aplikasi Dimulai] --> B{Apakah license.key ada?}
    B -- Tidak --> C[Tampilkan Error & Copy HWID] --> D[Keluar Aplikasi]
    B -- Ya --> E[Baca license.key & split dengan '|']
    E --> F[Ambil storedHwid & storedSignature]
    F --> G{Apakah storedHwid == HWID Komputer Ini?}
    G -- Tidak --> C
    G -- Ya --> H[Hitung expectedSignature = SHA256(storedHwid + SECRET_SALT)]
    H --> I{Apakah storedSignature == expectedSignature?}
    I -- Tidak --> J[Tampilkan Error Manipulasi Data] --> D
    I -- Ya --> K[Aplikasi Berjalan Normal]
```

### B. Alur Pembuatan (Sisi Generator/Admin)
1. Pembeli membuka aplikasi pertama kali, melihat error "Lisensi Tidak Ditemukan", lalu menyalin **HWID** komputer mereka.
2. Pembeli mengirimkan **HWID** tersebut kepada Admin/Penjual.
3. Admin memasukkan **HWID** tersebut ke dalam **License Generator** (baik CLI script maupun GUI).
4. Generator menghitung `Signature = SHA256(HWID + SECRET_SALT)`.
5. Generator menyimpan string `HWID|Signature` ke dalam file `license.key`.
6. Pembeli menaruh file `license.key` ke folder aplikasi mereka, lalu aplikasi dapat berjalan.

---

## 3. Mekanisme Prompt Error & Salin HWID (User Experience)

Ketika lisensi tidak ditemukan, tidak cocok, atau rusak, aplikasi tidak langsung keluar begitu saja, melainkan menampilkan sebuah **Native Dialog Box (Prompt)**. Ini memberikan pengalaman pengguna (UX) yang sangat baik dan memudahkan proses pendaftaran lisensi.

### A. Cara Kerja Dialog Box
Aplikasi memanfaatkan API Electron:
1. `dialog.showMessageBoxSync` untuk menampilkan kotak pesan kesalahan sistem secara langsung (modal).
2. `clipboard.writeText` untuk menyalin HWID secara otomatis ke clipboard sistem operasi.

### B. Struktur Tombol dan Parameter Dialog
Dialog dirancang dengan parameter berikut:
* **Tipe:** `error` (menampilkan ikon silang merah bawaan OS).
* **Judul (Title):** Dinamis sesuai jenis error (misal: "Lisensi Tidak Ditemukan", "Lisensi Tidak Valid").
* **Pesan (Message):** Penjelasan singkat kegagalan lisensi.
* **Detail (Detail):** Menampilkan string **HWID perangkat ini** agar pengguna tahu HWID mereka.
* **Tombol (Buttons):** Menyediakan dua pilihan tombol: `['Salin HWID', 'Tutup']`.
* **Default ID:** `1` (fokus tombol diarahkan ke 'Tutup' untuk keamanan agar tidak sengaja terpencet enter).
* **Cancel ID:** `1` (jika dialog ditutup dengan tanda 'X', ia bertindak sebagai opsi 'Tutup').

### C. Alur Logika Salin Clipboard
Ketika dialog muncul dan user menekan tombol **"Salin HWID"** (yang berasosiasi dengan indeks ke-`0`), aplikasi mengeksekusi perintah penyalinan ke clipboard:
```javascript
const response = dialog.showMessageBoxSync(options);
if (response === 0) { // Indeks ke-0 adalah 'Salin HWID'
    clipboard.writeText(hwid); // HWID otomatis masuk clipboard
}
```
Ini sangat membantu karena pembeli hanya perlu mengeklik tombol tersebut lalu langsung menempelkannya (Paste / Ctrl+V) saat mengirimkannya ke developer melalui WhatsApp/Telegram/Email tanpa perlu memblok teks HWID secara manual.

---

## 4. Komponen Teknis & Detail Implementasi

### A. Pembuatan Hardware ID (HWID)
Untuk menghasilkan identitas yang unik dan stabil (tidak berubah meskipun pengguna melakukan install ulang OS), aplikasi mengumpulkan beberapa informasi hardware:

1. **MAC Address** (Primary): Alamat fisik kartu jaringan.
2. **Storage Serial Number**: Nomor seri harddisk/SSD (di Windows menggunakan serial volume C: atau serial fisik drive).
3. **Board Serial Number**: Nomor seri motherboard (BIOS Level).
4. **CPU ID**: Identitas unik processor.
5. **Hostname**: Nama komputer sebagai fallback.

Semua komponen tersebut digabungkan dengan pembatas pipa (`|`), lalu di-hash menggunakan SHA-256 dan diubah ke huruf kapital (**Uppercase**).

### B. Secret Salt (Kunci Rahasia)
Kunci rahasia ini tertanam keras (*hardcoded*) di dalam kode aplikasi utama dan kode generator lisensi. 
```javascript
const SECRET_SALT = "cVAo6a9UZN2JwJY8TmXZmtru35pIeL1WVCFQ";
```
> [!WARNING]
> Jangan biarkan `SECRET_SALT` bocor atau dipublikasikan di repositori publik. Jika salt ini bocor, orang lain dapat membuat generator lisensi tiruan sendiri.

---

## 5. Kode Implementasi (Copy-Paste Ready)

Berikut adalah modul-modul Node.js yang siap Anda gunakan untuk proyek lain:

### 1. Modul Generator HWID (`hwid-generator.js`)
Buat file bernama `hwid-generator.js`. Modul ini mengidentifikasi hardware komputer secara multi-platform (Windows, macOS, Linux).

```javascript
const os = require('os');
const crypto = require('crypto');
const { execSync } = require('child_process');

function getMacAddress() {
    try {
        const interfaces = os.networkInterfaces();
        for (const name of Object.keys(interfaces)) {
            const iface = interfaces[name];
            for (const addr of iface) {
                if (addr.family === 'IPv4' && !addr.internal) {
                    return addr.mac.toUpperCase();
                }
            }
        }
        return null;
    } catch (err) {
        return null;
    }
}

function getStorageSerialNumber() {
    try {
        if (process.platform === 'win32') {
            // Dapatkan Volume Serial Number dari C: drive
            try {
                const output = execSync('wmic logicaldisk where name="C:" get volumeserialnumber /value', { encoding: 'utf-8' });
                const match = output.match(/volumeserialnumber=([A-F0-9]+)/i);
                if (match) return match[1].toUpperCase();
            } catch (e) {}

            // Fallback: Physical Drive Serial
            try {
                const output = execSync('wmic physicaldrive get serialnumber /value', { encoding: 'utf-8' });
                const match = output.match(/serialnumber=(.+)/i);
                if (match) return match[1].trim().toUpperCase();
            } catch (e) {}
        } else if (process.platform === 'darwin') {
            try {
                const output = execSync('ioreg -l | grep -i "serial-number" | head -1', { encoding: 'utf-8' });
                return output.trim().toUpperCase();
            } catch (e) {}
        } else if (process.platform === 'linux') {
            try {
                const output = execSync('dmidecode -s system-serial-number', { encoding: 'utf-8' });
                return output.trim().toUpperCase();
            } catch (e) {}
        }
        return null;
    } catch (err) {
        return null;
    }
}

function getBoardSerialNumber() {
    try {
        if (process.platform === 'win32') {
            try {
                const output = execSync('wmic baseboard get serialnumber /value', { encoding: 'utf-8' });
                const match = output.match(/serialnumber=(.+)/i);
                if (match) return match[1].trim().toUpperCase();
            } catch (e) {}
        }
        return null;
    } catch (err) {
        return null;
    }
}

function getCpuId() {
    try {
        if (process.platform === 'win32') {
            try {
                const output = execSync('wmic cpu get processorid /value', { encoding: 'utf-8' });
                const match = output.match(/processorid=(.+)/i);
                if (match) return match[1].trim().toUpperCase();
            } catch (e) {}
        }
        return null;
    } catch (err) {
        return null;
    }
}

function generateAdvancedHwid() {
    const components = [];
    
    const mac = getMacAddress();
    if (mac) components.push(`MAC:${mac}`);

    const storage = getStorageSerialNumber();
    if (storage) components.push(`STORAGE:${storage}`);

    const board = getBoardSerialNumber();
    if (board) components.push(`BOARD:${board}`);

    const cpu = getCpuId();
    if (cpu) components.push(`CPU:${cpu}`);

    components.push(`HOST:${os.hostname()}`);

    const combined = components.join('|');
    const hwid = crypto.createHash('sha256')
        .update(combined)
        .digest('hex')
        .toUpperCase();

    return {
        hwid,
        raw: combined,
        components
    };
}

module.exports = { generateAdvancedHwid };
```

### 2. Modul Verifikasi Lisensi & Dialog Penangan Error (Di `main.js` Client)
Modul ini memeriksa lisensi saat startup, menampilkan prompt interaktif jika verifikasi gagal, menyalin HWID jika dipilih, dan menutup aplikasi.

```javascript
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { app, dialog, clipboard } = require('electron');
const { generateAdvancedHwid } = require('./hwid-generator');

const SECRET_SALT = "cVAo6a9UZN2JwJY8TmXZmtru35pIeL1WVCFQ";

function generateExpectedLicenseKey(machineId) {
    const saltedId = machineId + SECRET_SALT;
    const hash = crypto.createHash('sha256');
    hash.update(saltedId);
    return hash.digest('hex'); // Signature berhuruf kecil (lowercase)
}

/**
 * Menampilkan jendela pesan kesalahan native OS dan 
 * menyalin HWID pengguna ke clipboard jika diminta.
 */
function showLicenseErrorAndCopyHwid(title, message, hwid) {
    const options = {
        type: 'error',
        title: title,
        message: message,
        detail: `HWID perangkat ini:\n${hwid}`,
        buttons: ['Salin HWID', 'Tutup'],
        defaultId: 1, // Default fokus ke tombol 'Tutup'
        cancelId: 1
    };
    
    const response = dialog.showMessageBoxSync(options);
    if (response === 0) { // Tombol ke-0 adalah 'Salin HWID'
        clipboard.writeText(hwid);
    }
}

function verifyLicense() {
    const hwidResult = generateAdvancedHwid();
    const currentHwid = hwidResult.hwid;
    
    // Tentukan path ke file license.key (di samping executable jika dipackage)
    const licensePath = path.join(
        app.isPackaged ? path.dirname(app.getPath('exe')) : app.getAppPath(),
        'license.key'
    );

    // Kasus 1: File lisensi tidak ditemukan
    if (!fs.existsSync(licensePath)) {
        showLicenseErrorAndCopyHwid(
            'Lisensi Tidak Ditemukan',
            'File license.key tidak ditemukan di direktori aplikasi.',
            currentHwid
        );
        app.quit();
        return false;
    }

    const fileContent = fs.readFileSync(licensePath, 'utf-8').trim();
    const [storedHwid, storedSignature] = fileContent.split('|');

    // Kasus 2: HWID tidak cocok (Lisensi untuk mesin lain)
    if (storedHwid !== currentHwid) {
        showLicenseErrorAndCopyHwid(
            'Lisensi Tidak Valid',
            'Lisensi ini tidak terdaftar untuk perangkat ini.',
            currentHwid
        );
        app.quit();
        return false;
    }

    // Kasus 3: Signature tidak valid (File diubah atau kunci salt berbeda)
    const expectedSignature = generateExpectedLicenseKey(storedHwid);
    if (storedSignature !== expectedSignature) {
        showLicenseErrorAndCopyHwid(
            'Lisensi Tidak Valid',
            'File lisensi dimanipulasi atau rusak.',
            currentHwid
        );
        app.quit();
        return false;
    }

    console.log('[LICENSE] Lisensi valid. Membuka aplikasi...');
    return true;
}

// Panggil fungsi ini di dalam app.whenReady() sebelum membuka BrowserWindow:
// app.whenReady().then(() => {
//     if (!verifyLicense()) return;
//     createWindow();
// });
```

### 3. Script CLI Pembuat Lisensi (`generate-license.js`)
Gunakan script ini di komputer Admin/Developer untuk membuat berkas `license.key` baru dengan cepat lewat terminal/CMD.

```javascript
// Cara pakai: node generate-license.js [HWID_TARGET]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SECRET_SALT = "cVAo6a9UZN2JwJY8TmXZmtru35pIeL1WVCFQ";
const targetHwid = process.argv[2];

if (!targetHwid) {
    console.error('Error: Silakan masukkan HWID target.');
    console.log('Contoh: node generate-license.js AA1CD5B8CF2E95...36CC81AF918B95');
    process.exit(1);
}

const cleanedHwid = targetHwid.trim().toUpperCase();

// Hitung Signature
const saltedId = cleanedHwid + SECRET_SALT;
const signature = crypto.createHash('sha256').update(saltedId).digest('hex');

const licenseContent = `${cleanedHwid}|${signature}`;
const destPath = path.join(__dirname, 'license.key');

fs.writeFileSync(destPath, licenseContent, 'utf-8');

console.log('==================================================');
console.log('         LICENSE KEY GENERATED SUCCESSFULLY       ');
console.log('==================================================');
console.log(`Target HWID: ${cleanedHwid}`);
console.log(`Signature  : ${signature}`);
console.log(`File Saved : ${destPath}`);
console.log(`Content    : ${licenseContent}`);
console.log('==================================================');
```

---
