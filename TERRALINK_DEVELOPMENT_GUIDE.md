# Terralink Browser & Companion App: Panduan Pembangunan & Roadmap Teknis

Dokumen ini adalah panduan pembangunan langkah-demi-langkah (Development Guide) untuk melanjutkan proyek **Terralink** secara mandiri. Dokumen ini merinci tumpukan teknologi (tech stack), dependensi yang diperlukan, alur pengerjaan setiap tahapan, serta contoh cuplikan kode (code snippets) sebagai fondasi awal.

---

## 1. Tumpukan Teknologi (Tech Stack) & Dependensi

Proyek Terralink terdiri dari dua aplikasi terpisah yang berkomunikasi secara real-time via jaringan lokal (Wi-Fi LAN).

### A. Terralink Desktop (Electron App)
Aplikasi desktop bertindak sebagai browser web dan **WebSocket Server** luring (lokal).
* **Dependensi Core**:
  * `electron`: Framework utama shell browser.
  * `bytenode`: Untuk kompilasi berkas `.js` menjadi `.jsc` (keamanan source code).
* **Dependensi Baru (Tambahkan via npm)**:
  * `ws` (`npm install ws`): Untuk membuat WebSocket Server luring di laptop.
  * `qr-image` (`npm install qr-image`): Untuk membuat gambar QR Code koneksi secara dinamis agar bisa di-scan oleh HP.
  * `local-devices` (`npm install local-devices` - Opsional): Untuk membantu deteksi IP LAN laptop secara otomatis.

### B. Terralink Companion (Mobile App - Flutter)
Aplikasi mobile native bertindak sebagai pemindai kamera, mesin OCR offline, dan **WebSocket Client**.
* **Dependensi Baru (Tambahkan di `pubspec.yaml` Flutter)**:
  * `camera`: Mengakses preview stream kamera HP.
  * `google_mlkit_text_recognition`: SDK bawaan Google untuk membaca teks secara offline secara akurat.
  * `web_socket_channel`: Untuk membuat koneksi WebSocket dua arah ke laptop.
  * `mobile_scanner` atau `qr_code_scanner`: Untuk memindai QR Code pairing di layar desktop.

---

## 2. Alur Pembangunan Langkah-Demi-Langkah (Roadmap)

```
[Tahap 1: Hubungan QR] ──► [Tahap 2: Kamera & OCR HP] ──► [Tahap 3: Penyaring Regex]
                                                                    │
[Tahap 6: Compile & Rilis] ◄── [Tahap 5: Autofill Web BPN] ◄── [Tahap 4: Panel Audit PC]
```

### Tahap 1: Membuat Jembatan WebSocket & QR Code Link (Minggu 1)
**Tujuan**: Menghubungkan HP ke Laptop secara nirkabel melalui jaringan Wi-Fi lokal.
1. **Di sisi Desktop (`app/local-bridge.js`)**:
   * Buat fungsi untuk mendeteksi IP lokal komputer (misal: `192.168.1.15`).
   * Jalankan WebSocket Server pada port acak (misal: `8080`).
   * Buat endpoint HTTP lokal untuk menyajikan QR Code pairing berisi data JSON koneksi: `{"ip": "192.168.1.15", "port": 8080, "token": "rahasia"}`.
2. **Di sisi Mobile (`lib/sync_client.dart`)**:
   * Buat modul QR Scanner untuk membaca QR Code dari desktop.
   * Hubungkan WebSocket client ke alamat `ws://192.168.1.15:8080`.

#### *Cuplikan Kode Pondasi WebSocket Server di Desktop (`app/local-bridge.js`)*:
```javascript
const WebSocket = require('ws');
const http = require('http');
const os = require('os');
const qr = require('qr-image');

let wss = null;
let currentToken = '';

function getLocalIpAddress() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return '127.0.0.1';
}

function startLocalBridge(port = 8888) {
    const ip = getLocalIpAddress();
    currentToken = require('crypto').randomBytes(16).toString('hex');
    
    // Inisiasi WebSocket Server
    wss = new WebSocket.Server({ port });
    console.log(`[BRIDGE] WebSocket Server berjalan di ws://${ip}:${port}`);

    wss.on('connection', (ws, req) => {
        console.log('[BRIDGE] HP terhubung ke laptop!');
        
        ws.on('message', (message) => {
            try {
                const data = JSON.parse(message);
                console.log('[BRIDGE] Data diterima dari HP:', data);
                
                // Kirim data ke proses utama (main process) Electron untuk diolah
                handleIncomingVervalData(data);
            } catch (e) {
                console.error('[BRIDGE] Format pesan salah:', e.message);
            }
        });
    });
}
```

---

### Tahap 2: Integrasi Kamera & Google ML Kit OCR di HP (Minggu 2)
**Tujuan**: Membuat HP bisa mengambil gambar dokumen dan membaca teksnya tanpa kuota internet.
1. Gunakan paket Flutter `camera` untuk membuat viewfinder (jendela kamera) di layar HP.
2. Tambahkan overlay kotak panduan (crop overlay) di atas preview kamera untuk membatasi area pembacaan teks (mempercepat proses & meningkatkan akurasi).
3. Kirim gambar hasil jepretan kamera ke `google_mlkit_text_recognition` untuk diubah menjadi string teks mentah.

#### *Cuplikan Kode OCR Google ML Kit di Flutter (`lib/ocr_scanner.dart`)*:
```dart
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';

final textRecognizer = TextRecognizer(script: TextRecognitionScript.latin);

Future<String> performOcrOnImage(String imagePath) async {
  final InputImage inputImage = InputImage.fromFilePath(imagePath);
  final RecognizedText recognizedText = await textRecognizer.processImage(inputImage);
  
  // Mengembalikan seluruh baris teks mentah yang terdeteksi
  return recognizedText.text;
}
```

---

### Tahap 3: Penyaring Regex Hasil Scan di HP (Minggu 3)
**Tujuan**: Menyaring data mentah Buku Tanah / Surat Ukur menjadi data terstruktur (NIB, Luas, Pemilik).
1. Buat berkas parser khusus di Flutter (`lib/data_parser.dart`).
2. Saring teks mentah menggunakan pola regular expression (Regex).
3. Tampilkan hasil penyaringan di layar HP dalam bentuk form review agar petugas bisa mengoreksi jika ada salah baca sebelum mengirim data ke laptop.

#### *Cuplikan Kode Penyaring Regex di Flutter (`lib/data_parser.dart`)*:
```dart
class VervalData {
  String nomorHak = "";
  String nib = "";
  String luas = "";
  
  void parseRawText(String text) {
    // 1. Cari Nomor Hak (Format standar 14 angka terpisah titik)
    RegExp regexHak = RegExp(r'\b\d{2}\.\d{2}\.\d{2}\.\d{2}\.\d\.\d{5}\b');
    var matchHak = regexHak.firstMatch(text);
    if (matchHak != null) {
      nomorHak = matchHak.group(0) ?? "";
    }

    // 2. Cari NIB (13 digit angka berturut-turut)
    RegExp regexNib = RegExp(r'\b\d{13}\b');
    var matchNib = regexNib.firstMatch(text);
    if (matchNib != null) {
      nib = matchNib.group(0) ?? "";
    }

    // 3. Cari Luas (angka diikuti m2 atau meter persegi)
    RegExp regexLuas = RegExp(r'Luas\s*:\s*(\d+)', caseSensitive: false);
    var matchLuas = regexLuas.firstMatch(text);
    if (matchLuas != null) {
      luas = matchLuas.group(1) ?? "";
    }
  }
}
```

---

### Tahap 4: Panel Rekonsiliasi di Desktop Electron (Minggu 3)
**Tujuan**: Membuka panel split-screen pembanding antara data web BPN dan fisik.
1. Di UI Shell (`src/shell.html`), buat panel samping tersembunyi (`#verval-panel`).
2. Ketika WebSocket menerima data dari HP, tampilkan panel ini secara visual di samping web portal BPN.
3. Gunakan JavaScript injeksi untuk membaca isian form BPN saat ini (misal: `document.getElementById('nama_pemegang').value`) dan tampilkan di panel tersebut di kolom "Data Web BPN".
4. Bandingkan isian tersebut dengan data dari HP. Warnai hijau jika cocok, dan merah/oranye jika ada ketidaksesuaian.

---

### Tahap 5: Pengisian Formulir Selektif (Autofill & Koreksi) (Minggu 4)
**Tujuan**: Menembakkan data koreksi ke web BPN secara selektif.
1. Tulis fungsi injeksi JavaScript untuk mengisi form BPN hanya pada bagian data yang salah/tidak cocok.
2. Setelah koreksi terisi, berikan tombol konfirmasi "Simpan Verval" di Terralink Desktop yang akan merekam aktivitas verifikasi ini ke dalam file log lokal (`logs/verval_audit.csv`).

#### *Cuplikan Kode Injeksi Koreksi di Desktop (`app/window-manager.js`)*:
```javascript
// Fungsi menembakkan data koreksi ke dalam tab aktif BPN
function injectVervalCorrections(view, data) {
    const script = `
        (() => {
            // Target input box berdasarkan ID form BPN
            const inputNoHak = document.querySelector('#no_hak') || document.querySelector('input[name="no_hak"]');
            const inputNIB = document.querySelector('#nib') || document.querySelector('input[name="nib"]');
            const inputLuas = document.querySelector('#luas') || document.querySelector('input[name="luas"]');
            
            let correctedFields = [];

            // Hanya isi jika data saat ini kosong atau berbeda dengan data fisik dari HP
            if (inputNoHak && inputNoHak.value !== "${data.nomorHak}") {
                inputNoHak.value = "${data.nomorHak}";
                correctedFields.push('Nomor Hak');
            }
            if (inputNIB && inputNIB.value !== "${data.nib}") {
                inputNIB.value = "${data.nib}";
                correctedFields.push('NIB');
            }
            if (inputLuas && inputLuas.value !== "${data.luas}") {
                inputLuas.value = "${data.luas}";
                correctedFields.push('Luas');
            }

            return { success: true, corrected: correctedFields };
        })();
    `;
    
    view.webContents.executeJavaScript(script)
        .then(result => console.log('[AUTOFILL] Hasil koreksi:', result))
        .catch(err => console.error('[AUTOFILL] Gagal injeksi:', err.message));
}
```

---

### Tahap 6: Kompilasi & Rilis (Minggu 4)
1. **Di sisi Mobile (Flutter)**:
   * Build APK rilis: `flutter build apk --release`.
   * APK siap di-install di HP Android petugas verval lapangan.
2. **Di sisi Desktop (Electron)**:
   * Jalankan `npm run compile` untuk mengompilasi semua file `.js` di folder `/app/` menjadi `.jsc`.
   * Jalankan `npm run build:portable` untuk membuat aplikasi portabel biner Terralink tanpa instalasi.
   * File `.zip` hasil kompilasi siap didistribusikan ke komputer petugas Verval.
