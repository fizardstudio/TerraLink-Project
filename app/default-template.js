// File: app/default-template.js
// Context: Stores the default autofill schema and field mappings. Extracted from main.js to maintain clean architecture.
// Update: Added 'sso_login' profile for Auto-Inject Gaib.

const defaultTemplate = {
  _activeProfile: "dokumen_hak",
  _tabSearchHotkey: "Alt+c",
  _tabDeleteDuplicateDIHotkey: "Alt+d",
  _tabNextHotkey: "Ctrl+Tab",
  _tabPrevHotkey: "Ctrl+Shift+Tab",
  profiles: {
    "dokumen_hak": {
      "bukutanahhat.seri": { "value": "", "mode": "save" },
      "pendaftaranpertama.nomorpermohonan": { "value": "", "mode": "save" },
      "pendaftaranpertama.tahunpermohonan": { "value": "", "mode": "save" },
      "pendaftaranpertama.tanggalpermohonan": { "value": "", "mode": "save" },
      "daftarisianbukutanah.di307": { "value": "", "mode": "save" },
      "daftarisianbukutanah.tahun307": { "value": "", "mode": "save" },
      "daftarisianbukutanah.tanggal307": { "value": "", "mode": "save" },
      "daftarisianbukutanah.di208": { "value": "", "mode": "save" },
      "daftarisianbukutanah.tahun208": { "value": "", "mode": "save" },
      "daftarisianbukutanah.tanggal208": { "value": "", "mode": "save" },
      "lstasalhak": { "value": "", "mode": "save" },
      "daftarisianbukutanah.di202": { "value": "", "mode": "save" },
      "daftarisianbukutanah.tahun202": { "value": "", "mode": "save" },
      "daftarisianbukutanah.tanggal202": { "value": "", "mode": "save" },
      "suratkeputusan.nomorsk": { "value": "", "mode": "save" },
      "suratkeputusan.tglsk": { "value": "", "mode": "save" },
      "bukutanahhat.penunjuk": { "value": "", "mode": "save", "inputType": "textarea" },
      "TanggalPembukuan": { "value": "", "mode": "save" },
      "AtasNamaPembukuan": { "value": "false", "mode": "save" },
      "AnPembukuan": { "value": "0", "mode": "save" },
      "PejabatPembukuan": { "value": "", "mode": "save" },
      "PegawaiPembukuan": { "value": "", "mode": "save" },
      "TanggalPenerbitan": { "value": "", "mode": "save" },
      "AtasNamaPenerbitan": { "value": "0", "mode": "save" },
      "AnPenerbitan": { "value": "0", "mode": "save" },
      "PejabatPenerbitan": { "value": "", "mode": "save" },
      "PegawaiPenerbitan": { "value": "", "mode": "save" }
    },
    "dokumen_pengukuran": {
      "TanggalPembukuan": { "value": "", "mode": "save" },
      "AtasNamaPembukuan": { "value": "0", "mode": "save" },
      "AnPembukuan": { "value": "0", "mode": "save" },
      "PejabatPembukuan": { "value": "", "mode": "save" },
      "PegawaiPembukuan": { "value": "", "mode": "save" },
      "TanggalPenerbitan": { "value": "", "mode": "save" },
      "AtasNamaPenerbitan": { "value": "0", "mode": "save" },
      "AnPenerbitan": { "value": "0", "mode": "save" },
      "PejabatPenerbitan": { "value": "", "mode": "save" },
      "PegawaiPenerbitan": { "value": "", "mode": "save" },
      "Seri": { "value": "", "mode": "save" },
      "TipePenomoran": { "value": "0", "mode": "save", "inputType": "select-trigger" },
      "TanggalPenomoran": { "value": "", "mode": "save" },
      "NomorDI302": { "value": "", "mode": "save" },
      "TahunDI302": { "value": "", "mode": "save" },
      "TanggalDI302": { "value": "", "mode": "save" },
      "NomorDI303": { "value": "", "mode": "save" },
      "TahunDI303": { "value": "", "mode": "save" },
      "TanggalDI303": { "value": "", "mode": "save" },
      "NomorDI307": { "value": "", "mode": "save" },
      "TahunDI307": { "value": "", "mode": "save" },
      "TanggalDI307": { "value": "", "mode": "save" },
      "KeadaanTanah": { "value": "", "mode": "save", "inputType": "textarea" },
      "TandaBatas": { "value": "", "mode": "save", "inputType": "textarea" },
      "Penunjukan": { "value": "", "mode": "save", "inputType": "textarea" },
      "HalLain": { "value": "", "mode": "save", "inputType": "textarea" }
    },
    "tambah_pemilik": {
      "TipeBuktiId": { "value": "1", "mode": "save" },
      "WargaNegara": { "value": "Republik Indonesia", "mode": "save" },
      "JenisKelamin": { "value": "", "mode": "save" }, 
      "TipePekerjaanId": { "value": "", "mode": "save" },
      "NomorIdentitas": { "value": "", "mode": "save" },
      "NomorKK": { "value": "", "mode": "save" },
      "GelarDepan": { "value": "", "mode": "save" },
      "Nama": { "value": "", "mode": "save" },
      "GelarBelakang": { "value": "", "mode": "save" },
      "TempatLahir": { "value": "", "mode": "save" },
      "TanggalLahir": { "value": "", "mode": "save" },
      "IbuKandung": { "value": "", "mode": "save" },
      "Kota": { "value": "", "mode": "save" },
      "Alamat": { "value": "", "mode": "save", "inputType": "textarea" }
    },
    "formSK": {
      "idTipeSKBaru": { "value": "SK1", "mode": "save" },
      "Nomor": { "value": "", "mode": "save" },
      "TanggalInputSK": { "value": "", "mode": "save" },
      "PembuatDokumen": { "value": "", "mode": "save" },
      "idKantorSKBaru": { "value": "KANTAH", "mode": "save" },
      "Periode": { "value": "", "mode": "save" },
      "idTipehakSKBaru": { "value": "1", "mode": "save" }
    },
    "alas_hak": {
      "newtpalashak": { "value": "", "mode": "save", "inputType": "select-trigger" },
      "Nomor": { "value": "", "mode": "save" },
      "Pembuat": { "value": "", "mode": "save" },
      "tglalashak": { "value": "", "mode": "save" }
    },
    // --- BRANKAS SSO LOGIN ---
    "sso_login": {
      "username": { "value": "USERNAME_ABANG", "mode": "save" },
      "password": { "value": "PASSWORD_ABANG", "mode": "save" }
    }
  }
};

module.exports = defaultTemplate;