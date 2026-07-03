package com.bpn.terralink.companion;

import android.util.Log;
import org.json.JSONObject;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class OcrParser {
    private static final String TAG = "OcrParser";

    public static JSONObject parseText(String rawText, String docType) {
        JSONObject result = new JSONObject();
        try {
            // Clean up text a bit (normalize spaces)
            String cleanText = rawText.replace("\r", "\n").replaceAll("[ ]+", " ");
            Log.d(TAG, "Parsing document [" + docType + "] raw text:\n" + cleanText);

            if ("dokumen_hak".equals(docType)) {
                // Buku Tanah Parsing
                
                // 1. Serial Number (e.g. "Seri A 1234567" or "A1234567")
                Pattern seriPattern = Pattern.compile("Seri\\s*([A-Z])\\s*(\\d{5,7})|([A-Z])\\s*(\\d{6,7})", Pattern.CASE_INSENSITIVE);
                Matcher mSeri = seriPattern.matcher(cleanText);
                if (mSeri.find()) {
                    String letter = mSeri.group(1) != null ? mSeri.group(1) : mSeri.group(3);
                    String number = mSeri.group(2) != null ? mSeri.group(2) : mSeri.group(4);
                    result.put("seri", letter.toUpperCase() + " " + number);
                }

                // 2. DI 307 (e.g. "DI 307 / 123 / 2026" or "DI.307 : 123/2026")
                Pattern di307Pattern = Pattern.compile("307\\s*[:/\\.\\-]?\\s*(\\d+)\\s*(?:/\\s*)?(\\d{4})?", Pattern.CASE_INSENSITIVE);
                Matcher m307 = di307Pattern.matcher(cleanText);
                if (m307.find()) {
                    result.put("di307", m307.group(1));
                    if (m307.group(2) != null) {
                        result.put("tahun307", m307.group(2));
                    }
                }

                // 3. DI 208 (e.g. "DI 208 / 1234 / 2026")
                Pattern di208Pattern = Pattern.compile("208\\s*[:/\\.\\-]?\\s*(\\d+)\\s*(?:/\\s*)?(\\d{4})?", Pattern.CASE_INSENSITIVE);
                Matcher m208 = di208Pattern.matcher(cleanText);
                if (m208.find()) {
                    result.put("di208", m208.group(1));
                    if (m208.group(2) != null) {
                        result.put("tahun208", m208.group(2));
                    }
                }

                // 4. DI 202 (e.g. "DI 202 / 12 / 2026")
                Pattern di202Pattern = Pattern.compile("202\\s*[:/\\.\\-]?\\s*(\\d+)\\s*(?:/\\s*)?(\\d{4})?", Pattern.CASE_INSENSITIVE);
                Matcher m202 = di202Pattern.matcher(cleanText);
                if (m202.find()) {
                    result.put("di202", m202.group(1));
                    if (m202.group(2) != null) {
                        result.put("tahun202", m202.group(2));
                    }
                }

                // 5. SK (Surat Keputusan) (e.g. "SK. 12/KANTAH/2026" or "SK-12/2026")
                Pattern skPattern = Pattern.compile("SK\\s*[:/\\.\\-]?\\s*([^\\n]+)", Pattern.CASE_INSENSITIVE);
                Matcher mSk = skPattern.matcher(cleanText);
                if (mSk.find()) {
                    result.put("nomorSk", mSk.group(1).trim());
                }

                // 6. Luas (Area)
                Pattern luasPattern = Pattern.compile("luas\\s*[:\\-]?\\s*(\\d+)\\s*(?:m2|M2|meter|sqm)?", Pattern.CASE_INSENSITIVE);
                Matcher mLuas = luasPattern.matcher(cleanText);
                if (mLuas.find()) {
                    result.put("luas", mLuas.group(1));
                }

                // 7. Pemilik (heuristics for name after "Nama" or "Atas Nama")
                Pattern pemilikPattern = Pattern.compile("(?:Nama|Atas\\s*Nama|milik)\\s*[:\\-]?\\s*([^\\n\\(\\d]+)", Pattern.CASE_INSENSITIVE);
                Matcher mPemilik = pemilikPattern.matcher(cleanText);
                if (mPemilik.find()) {
                    result.put("pemilik", mPemilik.group(1).trim().toUpperCase());
                }

            } else if ("dokumen_pengukuran".equals(docType)) {
                // Surat Ukur / Dokumen Pengukuran Parsing

                // 1. NIB (e.g. "12.03.05.01.00245" or "NIB 1203050100245")
                Pattern nibPattern = Pattern.compile("(?:NIB)?\\s*(\\d{2})\\.?(\\d{2})\\.?(\\d{2})\\.?(\\d{2})\\.?(\\d{5})");
                Matcher mNib = nibPattern.matcher(cleanText);
                if (mNib.find()) {
                    String nib = mNib.group(1) + "." + mNib.group(2) + "." + mNib.group(3) + "." + mNib.group(4) + "." + mNib.group(5);
                    result.put("nib", nib);
                }

                // 2. DI 302
                Pattern di302Pattern = Pattern.compile("302\\s*[:/\\.\\-]?\\s*(\\d+)\\s*(?:/\\s*)?(\\d{4})?", Pattern.CASE_INSENSITIVE);
                Matcher m302 = di302Pattern.matcher(cleanText);
                if (m302.find()) {
                    result.put("di302", m302.group(1));
                    if (m302.group(2) != null) {
                        result.put("tahun302", m302.group(2));
                    }
                }

                // 3. DI 307
                Pattern di307Pattern = Pattern.compile("307\\s*[:/\\.\\-]?\\s*(\\d+)\\s*(?:/\\s*)?(\\d{4})?", Pattern.CASE_INSENSITIVE);
                Matcher m307 = di307Pattern.matcher(cleanText);
                if (m307.find()) {
                    result.put("di307", m307.group(1));
                    if (m307.group(2) != null) {
                        result.put("tahun307", m307.group(2));
                    }
                }

                // 4. Luas (Area)
                Pattern luasPattern = Pattern.compile("luas\\s*[:\\-]?\\s*(\\d+)\\s*(?:m2|M2|meter)?", Pattern.CASE_INSENSITIVE);
                Matcher mLuas = luasPattern.matcher(cleanText);
                if (mLuas.find()) {
                    result.put("luas", mLuas.group(1));
                }

            } else if ("tambah_pemilik".equals(docType)) {
                // Pemilik / KTP Parsing

                // 1. NIK / Nomor Identitas (16 digits)
                Pattern nikPattern = Pattern.compile("(?:NIK|KTP)?\\s*(\\d{16})", Pattern.CASE_INSENSITIVE);
                Matcher mNik = nikPattern.matcher(cleanText);
                if (mNik.find()) {
                    result.put("nik", mNik.group(1));
                }

                // 2. Nama
                Pattern namaPattern = Pattern.compile("Nama\\s*[:\\-]?\\s*([^\\n\\(\\d]+)", Pattern.CASE_INSENSITIVE);
                Matcher mNama = namaPattern.matcher(cleanText);
                if (mNama.find()) {
                    result.put("nama", mNama.group(1).trim().toUpperCase());
                }

                // 3. Alamat
                Pattern alamatPattern = Pattern.compile("Alamat\\s*[:\\-]?\\s*([^\\n]+)", Pattern.CASE_INSENSITIVE);
                Matcher mAlamat = alamatPattern.matcher(cleanText);
                if (mAlamat.find()) {
                    result.put("alamat", mAlamat.group(1).trim());
                }
            }

        } catch (Exception e) {
            Log.e(TAG, "OCR parsing error", e);
        }
        return result;
    }
}
