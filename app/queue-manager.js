// File: app/queue-manager.js
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const state = require('./state');
const { log } = require('./logger');

const queueFilePath = path.join(app.getPath('appData'), 'terralink', 'scanned-queue.json');

let scannedQueue = [];

function loadQueue() {
    try {
        if (fs.existsSync(queueFilePath)) {
            const data = fs.readFileSync(queueFilePath, 'utf-8');
            scannedQueue = JSON.parse(data);
            log(`[QUEUE] Loaded ${scannedQueue.length} scanned records.`);
        } else {
            scannedQueue = [];
            saveQueue();
        }
    } catch (e) {
        log('[QUEUE-ERROR] Failed to load queue:', e.message);
        scannedQueue = [];
    }
}

function saveQueue() {
    try {
        const dir = path.dirname(queueFilePath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(queueFilePath, JSON.stringify(scannedQueue, null, 2), 'utf-8');
    } catch (e) {
        log('[QUEUE-ERROR] Failed to save queue:', e.message);
    }
}

function getQueue() {
    return scannedQueue;
}

function addRecord(documentType, recordData) {
    // Generate a unique ID and a human-friendly label
    const id = `scan-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const timestamp = new Date().toISOString();
    
    let label = 'Scanned Document';
    if (documentType === 'dokumen_hak') {
        const seri = recordData.seri || recordData['bukutanahhat.seri'] || '-';
        label = `Buku Tanah (Seri: ${seri})`;
    } else if (documentType === 'dokumen_pengukuran') {
        const di302 = recordData.di302 || recordData.NomorDI302 || '-';
        label = `Surat Ukur (DI302: ${di302})`;
    } else if (documentType === 'tambah_pemilik') {
        const nama = recordData.nama || recordData.Nama || '-';
        label = `Pemilik (Nama: ${nama})`;
    }

    const newRecord = {
        id,
        type: documentType, // e.g. "dokumen_hak", "dokumen_pengukuran", "tambah_pemilik"
        label,
        timestamp,
        data: recordData
    };

    scannedQueue.unshift(newRecord); // Add to beginning of queue
    saveQueue();
    log(`[QUEUE] Added new record: ${label} [ID: ${id}]`);
    return newRecord;
}

function deleteRecord(id) {
    const initialLength = scannedQueue.length;
    scannedQueue = scannedQueue.filter(r => r.id !== id);
    if (scannedQueue.length !== initialLength) {
        saveQueue();
        log(`[QUEUE] Deleted record ID: ${id}`);
        return true;
    }
    return false;
}

// Map companion app simple fields to official profile field names
const mappings = {
    dokumen_hak: {
        'seri': 'bukutanahhat.seri',
        'di307': 'daftarisianbukutanah.di307',
        'tahun307': 'daftarisianbukutanah.tahun307',
        'tanggal307': 'daftarisianbukutanah.tanggal307',
        'di208': 'daftarisianbukutanah.di208',
        'tahun208': 'daftarisianbukutanah.tahun208',
        'tanggal208': 'daftarisianbukutanah.tanggal208',
        'di202': 'daftarisianbukutanah.di202',
        'tahun202': 'daftarisianbukutanah.tahun202',
        'tanggal202': 'daftarisianbukutanah.tanggal202',
        'nomorSk': 'suratkeputusan.nomorsk',
        'tanggalSk': 'suratkeputusan.tglsk',
        'penunjuk': 'bukutanahhat.penunjuk',
        'tanggalPembukuan': 'TanggalPembukuan',
        'pejabatPembukuan': 'PejabatPembukuan',
        'pegawaiPembukuan': 'PegawaiPembukuan',
        'tanggalPenerbitan': 'TanggalPenerbitan',
        'pejabatPenerbitan': 'PejabatPenerbitan',
        'pegawaiPenerbitan': 'PegawaiPenerbitan'
    },
    dokumen_pengukuran: {
        'seri': 'Seri',
        'tanggalPembukuan': 'TanggalPembukuan',
        'pejabatPembukuan': 'PejabatPembukuan',
        'pegawaiPembukuan': 'PegawaiPembukuan',
        'tanggalPenerbitan': 'TanggalPenerbitan',
        'pejabatPenerbitan': 'PejabatPenerbitan',
        'pegawaiPenerbitan': 'PegawaiPenerbitan',
        'di302': 'NomorDI302',
        'tahun302': 'TahunDI302',
        'tanggal302': 'TanggalDI302',
        'di303': 'NomorDI303',
        'tahun303': 'TahunDI303',
        'tanggal303': 'TanggalDI303',
        'di307': 'NomorDI307',
        'tahun307': 'TahunDI307',
        'tanggal307': 'TanggalDI307',
        'keadaanTanah': 'KeadaanTanah',
        'tandaBatas': 'TandaBatas',
        'penunjukan': 'Penunjukan',
        'halLain': 'HalLain'
    },
    tambah_pemilik: {
        'nama': 'Nama',
        'identitas': 'NomorIdentitas',
        'nik': 'NomorIdentitas',
        'kk': 'NomorKK',
        'gelarDepan': 'GelarDepan',
        'gelarBelakang': 'GelarBelakang',
        'tempatLahir': 'TempatLahir',
        'tanggalLahir': 'TanggalLahir',
        'ibuKandung': 'IbuKandung',
        'alamat': 'Alamat',
        'wargaNegara': 'WargaNegara',
        'jenisKelamin': 'JenisKelamin'
    }
};

async function integrateRecord(id, win) {
    const record = scannedQueue.find(r => r.id === id);
    if (!record) {
        log(`[QUEUE-ERROR] Record ${id} not found for integration.`);
        return false;
    }

    const { type, data } = record;
    if (!state.autoFillTemplate.profiles[type]) {
        log(`[QUEUE-ERROR] Target profile ${type} does not exist in template.`);
        return false;
    }

    // 1. Switch the active profile
    state.autoFillTemplate._activeProfile = type;

    // 2. Populate the profile's fields using mappings
    const profile = state.autoFillTemplate.profiles[type];
    const map = mappings[type] || {};

    // First, clear existing values (or set to empty)
    for (const key in profile) {
        if (!key.startsWith('_')) {
            profile[key].value = '';
        }
    }

    // Apply values from scanned data
    for (const rawKey in data) {
        // If the key is directly in the profile
        if (profile[rawKey]) {
            profile[rawKey].value = String(data[rawKey]);
        } else {
            // Otherwise, check mapped key
            const mappedKey = map[rawKey];
            if (mappedKey && profile[mappedKey]) {
                profile[mappedKey].value = String(data[rawKey]);
            }
        }
    }

    // 3. Save template to file
    try {
        const autofillPath = path.join(app.getPath('userData'), 'autofill-template.json');
        fs.writeFileSync(autofillPath, JSON.stringify(state.autoFillTemplate, null, 2), 'utf-8');
        log(`[QUEUE] Saved updated autofill template after integration of ${record.label}.`);
    } catch (e) {
        log('[QUEUE-ERROR] Failed to save template during integration:', e.message);
    }

    // 4. Update the renderer shell UI
    if (win && !win.isDestroyed()) {
        win.webContents.send('active-profile-changed', type);
    }

    // 5. Trigger autofill directly!
    const { fillActiveForm } = require('./autofill-manager');
    await fillActiveForm(win);
    log(`[QUEUE] Successfully integrated and auto-filled record: ${record.label}`);
    return true;
}

module.exports = {
    loadQueue,
    getQueue,
    addRecord,
    deleteRecord,
    integrateRecord
};
