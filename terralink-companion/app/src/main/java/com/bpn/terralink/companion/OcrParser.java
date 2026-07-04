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
            // Clean up text a bit (normalize spaces and newlines)
            String cleanText = rawText.replace("\r", "\n").replaceAll("[ ]+", " ");
            Log.d(TAG, "Parsing document [" + docType + "] raw text:\n" + cleanText);

            if ("dokumen_hak".equals(docType)) {
                // Buku Tanah Parsing Heuristics based on real BPN samples
                
                // 1. Serial Number (e.g. "Seri AP 924174", "Seri A 1234567" or vertical "AP 924174")
                Pattern seriPattern = Pattern.compile("(?:Seri|SERI)?\\s*([A-Z]{1,2})\\s*(\\d{5,7})", Pattern.CASE_INSENSITIVE);
                Matcher mSeri = seriPattern.matcher(cleanText);
                if (mSeri.find()) {
                    result.put("seri", mSeri.group(1).toUpperCase() + " " + mSeri.group(2));
                }

                // 2. DI 307 (e.g. "DAFTAR ISIAN 307 No. 490 /SIS /19 99")
                Pattern di307Pattern = Pattern.compile("307\\s*(?:No|No\\.?|Nomor)?\\s*[:/\\.\\-]?\\s*(\\d+)(?:\\s*/\\s*SIS)?(?:\\s*/\\s*(?:19|20)?(\\d{2}))?", Pattern.CASE_INSENSITIVE);
                Matcher m307 = di307Pattern.matcher(cleanText);
                if (m307.find()) {
                    result.put("di307", m307.group(1));
                    if (m307.group(2) != null) {
                        String yr = m307.group(2);
                        result.put("tahun307", yr.length() == 2 ? "19" + yr : yr);
                    }
                }

                // 3. DI 208 (e.g. "DAFTAR ISIAN 208 No. 490")
                Pattern di208Pattern = Pattern.compile("208\\s*(?:No|No\\.?|Nomor)?\\s*[:/\\.\\-]?\\s*(\\d+)(?:\\s*/\\s*(?:19|20)?(\\d{2,4}))?", Pattern.CASE_INSENSITIVE);
                Matcher m208 = di208Pattern.matcher(cleanText);
                if (m208.find()) {
                    result.put("di208", m208.group(1));
                    if (m208.group(2) != null) {
                        result.put("tahun208", m208.group(2));
                    }
                }

                // 4. DI 202 (e.g. "Daftar Isian 202 Tgl. 08-12-1999 No. BA/63/PAP/1999")
                Pattern di202Pattern = Pattern.compile("202\\s*(?:No|No\\.?|Nomor)?\\s*[:/\\.\\-]?\\s*([^\\n]+)", Pattern.CASE_INSENSITIVE);
                Matcher m202 = di202Pattern.matcher(cleanText);
                if (m202.find()) {
                    result.put("di202", m202.group(1).trim());
                }

                // 5. NIB (e.g. "NIB : 11.10.04.12.00920" or "NIB 11100412.00920")
                Pattern nibPattern = Pattern.compile("(?:NIB)?\\s*[:\\-]?\\s*(\\d{2})\\.?(\\d{2})\\.?(\\d{2})\\.?(\\d{2})\\.?(\\d{5})", Pattern.CASE_INSENSITIVE);
                Matcher mNib = nibPattern.matcher(cleanText);
                if (mNib.find()) {
                    String nib = mNib.group(1) + "." + mNib.group(2) + "." + mNib.group(3) + "." + mNib.group(4) + "." + mNib.group(5);
                    result.put("nib", nib);
                } else {
                    Pattern altNib = Pattern.compile("(?:NIB)?\\s*[:\\-]?\\s*(\\d{8})\\.?(\\d{5})", Pattern.CASE_INSENSITIVE);
                    Matcher mAltNib = altNib.matcher(cleanText);
                    if (mAltNib.find()) {
                        String rawNib = mAltNib.group(1) + mAltNib.group(2);
                        String formatted = rawNib.substring(0,2) + "." + rawNib.substring(2,4) + "." + rawNib.substring(4,6) + "." + rawNib.substring(6,8) + "." + rawNib.substring(8);
                        result.put("nib", formatted);
                    }
                }

                // 6. Luas (e.g. "Luas. 530 m2" or "Luas 530 m2 (lima ratus...")
                Pattern luasPattern = Pattern.compile("luas\\s*[:\\-]?\\s*(\\d+)\\s*(?:m2|M2|meter)?", Pattern.CASE_INSENSITIVE);
                Matcher mLuas = luasPattern.matcher(cleanText);
                if (mLuas.find()) {
                    result.put("luas", mLuas.group(1));
                }

                // 7. Pemilik (e.g. "NAMA PEMEGANG HAK Pardjiyem" or "Nama yang berhak MOCH FARCHAN SH")
                Pattern pemilikPattern = Pattern.compile("(?:NAMA PEMEGANG HAK|Nama yang berhak|milik)\\s*[:\\-]?\\s*([^\\n\\(\\d]+)", Pattern.CASE_INSENSITIVE);
                Matcher mPemilik = pemilikPattern.matcher(cleanText);
                if (mPemilik.find()) {
                    result.put("pemilik", mPemilik.group(1).trim().toUpperCase());
                }

                // 8. SK
                Pattern skPattern = Pattern.compile("(?:SK|Surat Keputusan)\\s*(?:Ketua)?\\s*(?:Panitia)?\\s*(?:Ajudikasi)?\\s*[:/\\.\\-]?\\s*([^\\n]+)", Pattern.CASE_INSENSITIVE);
                Matcher mSk = skPattern.matcher(cleanText);
                if (mSk.find()) {
                    result.put("nomorSk", mSk.group(1).trim());
                }

            } else if ("dokumen_pengukuran".equals(docType)) {
                // Surat Ukur / Dokumen Pengukuran Parsing Heuristics based on real BPN samples

                // 1. Surat Ukur Number (Nomor SU maps to di302 and tahun302!)
                // E.g. "SURAT UKUR Nomor: 0545/DEPOK/1999"
                Pattern suNumPattern = Pattern.compile("SURAT\\s*UKUR\\s*(?:Nomor|No\\.?)\\s*[:/\\.\\-]?\\s*(\\d+)\\s*/\\s*([^/\\n]+)\\s*/\\s*(\\d{4})", Pattern.CASE_INSENSITIVE);
                Matcher mSu = suNumPattern.matcher(cleanText);
                if (mSu.find()) {
                    result.put("di302", mSu.group(1));
                    result.put("tahun302", mSu.group(3));
                }

                // 2. NIB (e.g. "NIB: 11100412.00920" or "NIB : 11.10.04.12.00920")
                Pattern nibPattern = Pattern.compile("(?:NIB)?\\s*[:\\-]?\\s*(\\d{2})\\.?(\\d{2})\\.?(\\d{2})\\.?(\\d{2})\\.?(\\d{5})", Pattern.CASE_INSENSITIVE);
                Matcher mNib = nibPattern.matcher(cleanText);
                if (mNib.find()) {
                    String nib = mNib.group(1) + "." + mNib.group(2) + "." + mNib.group(3) + "." + mNib.group(4) + "." + mNib.group(5);
                    result.put("nib", nib);
                } else {
                    Pattern altNib = Pattern.compile("(?:NIB)?\\s*[:\\-]?\\s*(\\d{8})\\.?(\\d{5})", Pattern.CASE_INSENSITIVE);
                    Matcher mAltNib = altNib.matcher(cleanText);
                    if (mAltNib.find()) {
                        String rawNib = mAltNib.group(1) + mAltNib.group(2);
                        String formatted = rawNib.substring(0,2) + "." + rawNib.substring(2,4) + "." + rawNib.substring(4,6) + "." + rawNib.substring(6,8) + "." + rawNib.substring(8);
                        result.put("nib", formatted);
                    }
                }

                // 3. DI 307
                Pattern di307Pattern = Pattern.compile("307\\s*(?:No|No\\.?|Nomor)?\\s*[:/\\.\\-]?\\s*(\\d+)(?:\\s*/\\s*SIS)?(?:\\s*/\\s*(?:19|20)?(\\d{2,4}))?", Pattern.CASE_INSENSITIVE);
                Matcher m307 = di307Pattern.matcher(cleanText);
                if (m307.find()) {
                    result.put("di307", m307.group(1));
                    if (m307.group(2) != null) {
                        result.put("tahun307", m307.group(2));
                    }
                }

                // 4. Luas (e.g. "Luas: 530 m2" or "Luas : 530m2")
                Pattern luasPattern = Pattern.compile("luas\\s*[:\\-]?\\s*(\\d+)\\s*(?:m2|M2|meter)?", Pattern.CASE_INSENSITIVE);
                Matcher mLuas = luasPattern.matcher(cleanText);
                if (mLuas.find()) {
                    result.put("luas", mLuas.group(1));
                }

                // 5. Keadaan Tanah (e.g. "Keadaan Tanah : Sebidang tanah dipergunakan...")
                Pattern ktPattern = Pattern.compile("Keadaan\\s*Tanah\\s*[:\\-]?\\s*([^\\n]+)", Pattern.CASE_INSENSITIVE);
                Matcher mKt = ktPattern.matcher(cleanText);
                if (mKt.find()) {
                    result.put("keadaanTanah", mKt.group(1).trim());
                }

                // 6. Tanda Batas (e.g. "Tanda-tanda batas : Telah terpasang...")
                Pattern tbPattern = Pattern.compile("Tanda(?:-tanda)?\\s*batas\\s*[:\\-]?\\s*([^\\n]+)", Pattern.CASE_INSENSITIVE);
                Matcher mTb = tbPattern.matcher(cleanText);
                if (mTb.find()) {
                    result.put("tandaBatas", mTb.group(1).trim());
                }

            } else if ("tambah_pemilik".equals(docType)) {
                // Pemilik / KTP Parsing Heuristics
                
                // 1. NIK (16 digits)
                Pattern nikPattern = Pattern.compile("(?:NIK|KTP)?\\s*[:\\-]?\\s*(\\d{16})", Pattern.CASE_INSENSITIVE);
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
