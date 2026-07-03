# Blueprint Sistem Verifikasi & Validasi (Verval) Cerdas: Terralink Browser

Dokumen ini merinci arsitektur teknis, alur data, heuristik ekstraksi, dan antarmuka pengguna untuk fitur **Verval Cerdas** pada **Terralink**. Fokus utama fitur ini adalah membantu pihak ketiga (kontraktor BPN) memverifikasi kesesuaian data Buku Tanah dan Surat Ukur fisik dengan basis data digital pada web portal BPN.

---

## 1. Konsep Utama Verval Cerdas (Smart Reconciliation)

Berbeda dengan sistem *autofill* konvensional yang langsung menimpa kolom kosong atau mengganti isian secara acak, **Terralink Verval Mode** bertindak sebagai mesin auditor real-time:

```
                  [Kamera HP Scan Dokumen Fisik]
                                │ (OCR Google ML Kit)
                                ▼
                       [Data Terstruktur HP]
                                │ (Kirim via WebSocket)
                                ▼
  [Data Web BPN Aktif] ──► [Terralink Desktop] ◄── [Audit & Pembandingan]
                                │
        ┌───────────────────────┴───────────────────────┐
        ▼                                               ▼
 [Data Cocok (Hijau)]                    [Data Tidak Cocok (Merah/Oranye)]
 (Biarkan aslinya)                       (Tampilkan usulan koreksi & update)
```

---

## 2. Cakupan Verifikasi Dokumen

Proses verifikasi Buku Tanah (BT) tidak hanya mencocokkan lembar depan (identitas), melainkan melakukan audit menyeluruh terhadap 3 bagian utama:

### A. Lembar Identitas (Halaman Depan)
* **Nomor Hak**: Wilayah (Provinsi/Kabupaten/Kecamatan/Desa), Kode Hak, dan Nomor Urut.
* **Nama Pemegang Hak**: Nama pemilik pertama atau pemilik aktif.

### B. Lembar Lampiran Surat Ukur (SU) yang Ter-attach
Di dalam Buku Tanah fisik terdapat informasi Surat Ukur yang terasosiasi. Terralink akan mengekstrak:
* **Nomor Surat Ukur**: Pola nomor SU (contoh: `00123/DEPOK/2015`).
* **Tanggal Surat Ukur**: Tanggal terbitnya SU terkait.
* **NIB (Nomor Identifikasi Bidang)**: 13 digit angka unik tanah.
* **Luas Tanah**: Nilai luas dalam satuan meter persegi (m²).

### C. Lembar Catatan & Riwayat (Peralihan Hak, Hak Tanggungan, Roya)
Buku Tanah sering kali memiliki catatan perubahan hak milik di halaman berikutnya. Terralink akan mengekstrak:
* **Catatan Peralihan Hak**: Nama pemilik baru (jika tanah sudah dijual/diwariskan).
* **Catatan Beban Hak (Hak Tanggungan)**: Informasi jika tanah sedang diagunkan ke bank.
* **Catatan Roya**: Keterangan pelunasan utang/penghapusan beban hak tanggungan.

---

## 3. Alur Kerja Aplikasi (Step-by-Step Verval Flow)

```mermaid
sequenceDiagram
    autonumber
    actor Petugas as Petugas Verval (Pihak Ke-3)
    participant HP as Terralink Companion (HP)
    participant Desktop as Terralink Desktop
    participant Web as Portal Web BPN

    Note over Petugas, Web: Tahap 1: Inisiasi Kontrol & Baca Data Sistem
    Petugas->>HP: Scan Halaman Identitas Buku Tanah fisik
    HP->>HP: Ekstrak Nomor Hak (OCR Google ML Kit)
    HP->>Desktop: Kirim Nomor Hak hasil scan
    Desktop->>Web: Cari & Muat data Nomor Hak di web BPN
    Web-->>Desktop: Tampilkan halaman detail dokumen di web
    Desktop->>Desktop: Scrape/Baca isian data digital yang ada saat ini

    Note over Petugas, Web: Tahap 2: Audit Lampiran & Catatan Fisik
    Petugas->>HP: Scan Lembar Lampiran Surat Ukur
    HP->>Desktop: Kirim Nomor SU, Tanggal SU, NIB, & Luas
    Petugas->>HP: Scan Lembar Catatan/Riwayat Buku Tanah
    HP->>Desktop: Kirim catatan riwayat peralihan/beban hak

    Note over Petugas, Web: Tahap 3: Pembandingan (Rekonsiliasi) & Koreksi
    Desktop->>Desktop: Bandingkan Data Fisik vs Data Web BPN
    Desktop->>Petugas: Tampilkan Panel Rekonsiliasi (Split-screen)
    Note over Desktop: - Hijau: Data Sama<br/>- Merah: Salah Ketik/Typo<br/>- Oranye: Data Kosong di Web
    Petugas->>Desktop: Konfirmasi koreksi data
    Desktop->>Web: Input koreksi secara selektif (hanya pada kolom yang tidak cocok)
    Note over Web: Data Tersimpan Sesuai Fisik Dokumen
```

---

## 4. Pola Ekstraksi & Pencocokan Data (Regex & Heuristik)

Sistem parsing pada aplikasi HP (Flutter) menggunakan aturan Regex berikut untuk menyaring teks mentah hasil scan kamera:

### 1. Pencocokan Surat Ukur (SU) Ter-attach
Pola pembacaan teks lampiran SU pada Buku Tanah fisik:
* **Regex Nomor SU**: `/(?:Surat\s*Ukur\s*No|SU\s*No)\.?\s*(\d{5})\/([A-Za-z\s]+)\/(\d{4})/i`
  * *Hasil tangkapan*: Nomor: `00123`, Wilayah: `Depok`, Tahun: `2015`.
* **Regex Luas**: `/(?:Luas|luasnya)\s*(?::|=)?\s*(\d+)\s*(?:m2|meter\s*persegi)/i`

### 2. Pencocokan Pemilik Aktif (Peralihan Hak)
Jika halaman catatan berisi teks peralihan hak (misal: jual beli):
* **Pola Teks**: *"Karena Jual Beli berdasarkan Akta... beralih kepada BUDI SANTOSO..."*
* **Heuristik Nama**: Mengambil baris nama setelah kata kunci *"beralih kepada"* atau *"menjadi milik"*.
* **Pencocokan Web**: Memeriksa apakah nama pemilik aktif terakhir di web BPN cocok dengan nama pemilik hasil peralihan hak terakhir di Buku Tanah fisik.

### 3. Deteksi Beban Hak (Hak Tanggungan & Roya)
* **Status HT Aktif**: Jika ditemukan kata kunci *"Hak Tanggungan No. XXX"* di halaman catatan tanpa adanya coretan atau catatan *"Roya"* di bawahnya.
* **Status HT Bersih (Roya)**: Jika ditemukan kata kunci *"Pencoretan"* atau *"Roya"* setelah catatan Hak Tanggungan.

---

## 5. Tampilan Panel Rekonsiliasi Desktop (User Interface Verval)

Pada browser Terralink Desktop, akan muncul panel samping (**Verval Audit Panel**) yang membandingkan kedua data:

| Nama Kolom | Data Web BPN (Digital) | Fisik Dokumen (Scan HP) | Status | Tindakan |
| :--- | :--- | :--- | :--- | :--- |
| **Nomor Hak** | `12.03.05.01.1.00245` | `12.03.05.01.1.00245` | ✅ Sesuai | Lewati |
| **Nama Pemilik** | `BUDI SANTOS` | `BUDI SANTOSO` | ⚠️ Typo Nama | Koreksi otomatis ke web |
| **Nomor SU** | `00123/2014` | `00123/DEPOK/2015` | ❌ Beda Tahun | Koreksi otomatis ke web |
| **Luas Tanah** | *Kosong* | `350 m2` | 📥 Belum Terisi | Isi otomatis ke web |
| **Status Beban**| Bebas | Hak Tanggungan Aktif | ❌ Tidak Sinkron| Flag untuk review manual |

---

## 6. Strategi Implementasi untuk Pihak Ketiga

Untuk mendukung kecepatan kerja kontraktor pihak ketiga secara massal, fitur berikut ditambahkan pada sistem Terralink Verval:

1. **Hotkey Pintas Verval (`Alt + V`)**:
   Membuka panel audit pembanding secara langsung untuk melihat ringkasan perbedaan data tanpa perlu menutup halaman web BPN utama.
2. **Auto-Tab Advance**:
   Setelah petugas menekan tombol konfirmasi koreksi, browser secara otomatis menyimpan, menutup tab saat ini, dan membuka tab berikutnya untuk antrean dokumen berikutnya.
3. **Log Laporan Harian (Verval Audit Log)**:
   Menghasilkan file laporan (CSV/Excel) lokal secara otomatis yang mencatat:
   * Berapa banyak Buku Tanah yang dicocokkan hari ini.
   * Berapa banyak dokumen yang memerlukan koreksi.
   * Riwayat koreksi data (Sebelum vs Sesudah) untuk laporan progres mingguan ke BPN.
