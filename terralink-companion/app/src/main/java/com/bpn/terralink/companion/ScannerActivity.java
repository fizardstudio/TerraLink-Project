package com.bpn.terralink.companion;

import android.graphics.Bitmap;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Bundle;
import android.os.Vibrator;
import android.util.Log;
import android.view.View;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ImageCapture;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.Preview;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class ScannerActivity extends AppCompatActivity {
    private static final String TAG = "ScannerActivity";

    private PreviewView scannerPreviewView;
    private Spinner spinnerDocType;
    private LinearLayout fieldsContainer;
    private Button btnCaptureOcr, btnCancelScanner, btnSendDesktop;

    private ExecutorService cameraExecutor;
    private ImageCapture imageCapture;
    private TextRecognizer textRecognizer;
    
    private String selectedDocType = "dokumen_hak"; // default to Buku Tanah
    private final Map<String, EditText> formFieldsMap = new HashMap<>();

    // Map profile keys to human-friendly field labels
    private final Map<String, String[]> docFieldsMap = new HashMap<>();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_scanner);

        scannerPreviewView = findViewById(R.id.scannerPreviewView);
        spinnerDocType = findViewById(R.id.spinnerDocType);
        fieldsContainer = findViewById(R.id.fieldsContainer);
        btnCaptureOcr = findViewById(R.id.btnCaptureOcr);
        btnCancelScanner = findViewById(R.id.btnCancelScanner);
        btnSendDesktop = findViewById(R.id.btnSendDesktop);

        cameraExecutor = Executors.newSingleThreadExecutor();
        textRecognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);

        // Define document fields to show in form
        docFieldsMap.put("dokumen_hak", new String[]{"seri", "di307", "tahun307", "di208", "tahun208", "di202", "tahun202", "nomorSk", "luas", "pemilik"});
        docFieldsMap.put("dokumen_pengukuran", new String[]{"nib", "di302", "tahun302", "di307", "tahun307", "luas", "keadaanTanah", "tandaBatas"});
        docFieldsMap.put("tambah_pemilik", new String[]{"nama", "nik", "alamat"});

        setupDocTypeSpinner();
        
        btnCaptureOcr.setOnClickListener(v -> captureAndRecognizeText());
        btnCancelScanner.setOnClickListener(v -> finish());
        
        btnSendDesktop.setOnClickListener(v -> sendDataToDesktop());

        startCamera();
    }

    private void setupDocTypeSpinner() {
        List<String> options = new ArrayList<>();
        options.add("Buku Tanah (dokumen_hak)");
        options.add("Surat Ukur (dokumen_pengukuran)");
        options.add("Data Pemilik (tambah_pemilik)");

        ArrayAdapter<String> adapter = new ArrayAdapter<>(this, android.R.layout.simple_spinner_item, options);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        spinnerDocType.setAdapter(adapter);

        spinnerDocType.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                if (position == 0) selectedDocType = "dokumen_hak";
                else if (position == 1) selectedDocType = "dokumen_pengukuran";
                else selectedDocType = "tambah_pemilik";
                
                rebuildFormFields(null); // rebuild form empty or with old values
            }

            @Override
            public void onNothingSelected(AdapterView<?> parent) {}
        });
    }

    private void rebuildFormFields(JSONObject values) {
        fieldsContainer.removeAllViews();
        formFieldsMap.clear();

        String[] fields = docFieldsMap.get(selectedDocType);
        if (fields == null) return;

        for (String fieldKey : fields) {
            // Label
            TextView label = new TextView(this);
            label.setText(fieldKey.substring(0, 1).toUpperCase() + fieldKey.substring(1));
            label.setTextColor(getResources().getColor(R.color.accent_blue));
            label.setTextSize(11);
            label.setPadding(0, 8, 0, 4);
            fieldsContainer.addView(label);

            // Input Field
            EditText editText = new EditText(this);
            editText.setBackgroundResource(R.drawable.edittext_border);
            editText.setTextColor(getResources().getColor(R.color.white));
            editText.setTextSize(14);
            editText.setPadding(12, 10, 12, 10);
            
            // Populate if value exists
            if (values != null && values.has(fieldKey)) {
                editText.setText(values.optString(fieldKey));
            }
            
            fieldsContainer.addView(editText);
            formFieldsMap.put(fieldKey, editText);
        }
    }

    private void startCamera() {
        ListenableFuture<ProcessCameraProvider> cameraProviderFuture = ProcessCameraProvider.getInstance(this);
        cameraProviderFuture.addListener(() -> {
            try {
                ProcessCameraProvider cameraProvider = cameraProviderFuture.get();
                
                Preview preview = new Preview.Builder().build();
                preview.setSurfaceProvider(scannerPreviewView.getSurfaceProvider());

                imageCapture = new ImageCapture.Builder()
                        .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
                        .build();

                CameraSelector cameraSelector = CameraSelector.DEFAULT_BACK_CAMERA;

                cameraProvider.unbindAll();
                cameraProvider.bindToLifecycle(this, cameraSelector, preview, imageCapture);

            } catch (Exception e) {
                Log.e(TAG, "Failed to bind camera view", e);
            }
        }, ContextCompat.getMainExecutor(this));
    }

    private void captureAndRecognizeText() {
        if (imageCapture == null) return;

        btnCaptureOcr.setEnabled(false);
        btnCaptureOcr.setText("Memproses...");

        imageCapture.takePicture(cameraExecutor, new ImageCapture.OnImageCapturedCallback() {
            @Override
            public void onCaptureSuccess(@NonNull ImageProxy imageProxy) {
                try {
                    @SuppressWarnings("UnsafeOptInUsageError")
                    android.media.Image mediaImage = imageProxy.getImage();
                    if (mediaImage != null) {
                        InputImage image = InputImage.fromMediaImage(mediaImage, imageProxy.getImageInfo().getRotationDegrees());
                        
                        textRecognizer.process(image)
                                .addOnSuccessListener(visionText -> {
                                    String rawText = visionText.getText();
                                    JSONObject parsedData = OcrParser.parseText(rawText, selectedDocType);
                                    
                                    runOnUiThread(() -> {
                                        // Vibrate and sound alert on success
                                        try {
                                            Vibrator vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                                            if (vibrator != null) vibrator.vibrate(100);
                                            ToneGenerator toneGen = new ToneGenerator(AudioManager.STREAM_MUSIC, 100);
                                            toneGen.startTone(ToneGenerator.TONE_PROP_BEEP, 100);
                                        } catch (Exception e) {}
                                        
                                        rebuildFormFields(parsedData);
                                        Toast.makeText(ScannerActivity.this, "Teks berhasil dipindai!", Toast.LENGTH_SHORT).show();
                                    });
                                })
                                .addOnFailureListener(e -> {
                                    Log.e(TAG, "Text recognition failed", e);
                                    runOnUiThread(() -> Toast.makeText(ScannerActivity.this, "Gagal mengenali teks.", Toast.LENGTH_SHORT).show());
                                })
                                .addOnCompleteListener(task -> {
                                    imageProxy.close();
                                    runOnUiThread(() -> {
                                        btnCaptureOcr.setEnabled(true);
                                        btnCaptureOcr.setText("Pindai Teks");
                                    });
                                });
                    } else {
                        imageProxy.close();
                        runOnUiThread(() -> {
                            btnCaptureOcr.setEnabled(true);
                            btnCaptureOcr.setText("Pindai Teks");
                        });
                    }
                } catch (Exception e) {
                    imageProxy.close();
                    Log.e(TAG, "Failed processing captured frame", e);
                    runOnUiThread(() -> {
                        btnCaptureOcr.setEnabled(true);
                        btnCaptureOcr.setText("Pindai Teks");
                    });
                }
            }

            @Override
            public void onError(@NonNull androidx.camera.core.ImageCaptureException exception) {
                Log.e(TAG, "Image capture failed", exception);
                runOnUiThread(() -> {
                    btnCaptureOcr.setEnabled(true);
                    btnCaptureOcr.setText("Pindai Teks");
                    Toast.makeText(ScannerActivity.this, "Gagal menangkap gambar.", Toast.LENGTH_SHORT).show();
                });
            }
        });
    }

    private void sendDataToDesktop() {
        if (!WebSocketManager.getInstance().isConnected()) {
            Toast.makeText(this, "HP Terputus dari Desktop. Tidak bisa mengirim data.", Toast.LENGTH_LONG).show();
            return;
        }

        try {
            JSONObject payload = new JSONObject();
            boolean hasData = false;

            for (Map.Entry<String, EditText> entry : formFieldsMap.entrySet()) {
                String val = entry.getValue().getText().toString().trim();
                payload.put(entry.getKey(), val);
                if (!val.isEmpty()) hasData = true;
            }

            if (!hasData) {
                Toast.makeText(this, "Harap isi minimal satu kolom sebelum mengirim!", Toast.LENGTH_SHORT).show();
                return;
            }

            // Transmit data to desktop WebSocket
            WebSocketManager.getInstance().sendScanResult(selectedDocType, payload);
            
            // Success audio feedback
            try {
                ToneGenerator toneGen = new ToneGenerator(AudioManager.STREAM_MUSIC, 100);
                toneGen.startTone(ToneGenerator.TONE_CDMA_PIP, 200);
            } catch (Exception e) {}

            Toast.makeText(this, "Data berhasil terkirim ke Terralink Desktop!", Toast.LENGTH_SHORT).show();
            
            // Clear fields (empty data) to prevent filling up phone and to prepare for next scan
            rebuildFormFields(null);

        } catch (Exception e) {
            Toast.makeText(this, "Gagal memaketkan data: " + e.getMessage(), Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        cameraExecutor.shutdown();
    }
}
