package com.bpn.terralink.companion;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Bundle;
import android.os.Vibrator;
import android.util.Log;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.Preview;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScannerOptions;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.common.InputImage;
import org.json.JSONObject;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends AppCompatActivity implements WebSocketManager.ConnectionListener {
    private static final String TAG = "MainActivity";
    private static final int CAMERA_PERMISSION_CODE = 100;

    private PreviewView previewView;
    private TextView statusText;
    private EditText ipInput, portInput, tokenInput;
    private Button btnConnect, btnScanDoc;

    private ExecutorService cameraExecutor;
    private BarcodeScanner qrScanner;
    private ProcessCameraProvider cameraProvider;
    private boolean isQrScanningActive = true;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        previewView = findViewById(R.id.previewView);
        statusText = findViewById(R.id.statusText);
        ipInput = findViewById(R.id.ipInput);
        portInput = findViewById(R.id.portInput);
        tokenInput = findViewById(R.id.tokenInput);
        btnConnect = findViewById(R.id.btnConnect);
        btnScanDoc = findViewById(R.id.btnScanDoc);

        cameraExecutor = Executors.newSingleThreadExecutor();

        // Initialize ML Kit Barcode Scanner
        BarcodeScannerOptions options = new BarcodeScannerOptions.Builder()
                .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
                .build();
        qrScanner = BarcodeScanning.getClient(options);

        // Bind Connection Listener
        WebSocketManager.getInstance().setConnectionListener(this);

        btnConnect.setOnClickListener(v -> {
            String ip = ipInput.getText().toString().trim();
            String portStr = portInput.getText().toString().trim();
            String token = tokenInput.getText().toString().trim();

            if (ip.isEmpty() || portStr.isEmpty() || token.isEmpty()) {
                Toast.makeText(this, "Harap lengkapi semua kolom manual!", Toast.LENGTH_SHORT).show();
                return;
            }

            int port = Integer.parseInt(portStr);
            PairingConfig config = new PairingConfig(ip, port, token);
            WebSocketManager.getInstance().connect(config);
        });

        btnScanDoc.setOnClickListener(v -> {
            if (WebSocketManager.getInstance().isConnected()) {
                Intent intent = new Intent(this, ScannerActivity.class);
                startActivity(intent);
            } else {
                Toast.makeText(this, "HP belum terhubung ke desktop!", Toast.LENGTH_SHORT).show();
            }
        });

        // Request camera permission
        checkCameraPermission();
    }

    private void checkCameraPermission() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_DENIED) {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.CAMERA}, CAMERA_PERMISSION_CODE);
        } else {
            startCamera();
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == CAMERA_PERMISSION_CODE) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                startCamera();
            } else {
                Toast.makeText(this, "Izin kamera ditolak. QR Code scanner tidak bisa digunakan.", Toast.LENGTH_LONG).show();
            }
        }
    }

    private void startCamera() {
        ListenableFuture<ProcessCameraProvider> cameraProviderFuture = ProcessCameraProvider.getInstance(this);
        cameraProviderFuture.addListener(() -> {
            try {
                cameraProvider = cameraProviderFuture.get();
                bindCameraUseCases();
            } catch (Exception e) {
                Log.e(TAG, "Failed to get camera provider", e);
            }
        }, ContextCompat.getMainExecutor(this));
    }

    private void bindCameraUseCases() {
        if (cameraProvider == null) return;

        Preview preview = new Preview.Builder().build();
        preview.setSurfaceProvider(previewView.getSurfaceProvider());

        CameraSelector cameraSelector = CameraSelector.DEFAULT_BACK_CAMERA;

        // Image Analysis for QR Code
        ImageAnalysis imageAnalysis = new ImageAnalysis.Builder()
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .build();

        imageAnalysis.setAnalyzer(cameraExecutor, new ImageAnalysis.Analyzer() {
            @Override
            public void analyze(@NonNull ImageProxy imageProxy) {
                if (!isQrScanningActive) {
                    imageProxy.close();
                    return;
                }

                @SuppressWarnings("UnsafeOptInUsageError")
                android.media.Image mediaImage = imageProxy.getImage();
                if (mediaImage != null) {
                    InputImage image = InputImage.fromMediaImage(mediaImage, imageProxy.getImageInfo().getRotationDegrees());
                    qrScanner.process(image)
                            .addOnSuccessListener(barcodes -> {
                                for (Barcode barcode : barcodes) {
                                    String rawValue = barcode.getRawValue();
                                    if (rawValue != null) {
                                        processQrCodePayload(rawValue);
                                        break;
                                    }
                                }
                            })
                            .addOnFailureListener(e -> Log.e(TAG, "QR scan failed", e))
                            .addOnCompleteListener(task -> imageProxy.close());
                } else {
                    imageProxy.close();
                }
            }
        });

        try {
            cameraProvider.unbindAll();
            cameraProvider.bindToLifecycle(this, cameraSelector, preview, imageAnalysis);
        } catch (Exception e) {
            Log.e(TAG, "Use case binding failed", e);
        }
    }

    private void processQrCodePayload(String payload) {
        try {
            Log.d(TAG, "QR Payload detected: " + payload);
            JSONObject json = new JSONObject(payload);
            
            // Validate expected Terralink keys
            final String ip = json.getString("ip");
            final int port = json.getInt("port");
            final String token = json.getString("token");
            final String app = json.optString("app");

            if ("Terralink".equals(app) || json.has("token")) {
                isQrScanningActive = false; // Temporarily stop scanning to prevent multiple triggers
                
                runOnUiThread(() -> {
                    ipInput.setText(ip);
                    portInput.setText(String.valueOf(port));
                    tokenInput.setText(token);
                    
                    // Vibrate and sound beep
                    try {
                        Vibrator vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                        if (vibrator != null) vibrator.vibrate(100);
                        ToneGenerator toneGen = new ToneGenerator(AudioManager.STREAM_MUSIC, 100);
                        toneGen.startTone(ToneGenerator.TONE_PROP_BEEP, 150);
                    } catch (Exception e) {}
                    
                    Toast.makeText(this, "QR Code terdeteksi! Menghubungkan...", Toast.LENGTH_SHORT).show();
                    
                    // Trigger connection
                    PairingConfig config = new PairingConfig(ip, port, token);
                    WebSocketManager.getInstance().connect(config);
                });
            }
        } catch (Exception e) {
            // Not a valid Terralink QR config, ignore it
            Log.w(TAG, "Invalid QR code format parsed: " + e.getMessage());
        }
    }

    @Override
    public void onConnectionStateChanged(boolean connected, String message) {
        runOnUiThread(() -> {
            statusText.setText(connected ? "Terhubung" : "Terputus");
            statusText.setTextColor(connected ? 0xFF4cd964 : 0xFFff6b8b);
            statusText.setBackgroundColor(connected ? 0x1a4cd964 : 0x1aff6b8b);
            
            btnScanDoc.setEnabled(connected);
            
            if (connected) {
                Toast.makeText(this, "Sukses terhubung ke Terralink Desktop!", Toast.LENGTH_SHORT).show();
            } else {
                isQrScanningActive = true; // Reactivate QR scanner on disconnect
            }
        });
    }

    @Override
    public void onError(Exception ex) {
        runOnUiThread(() -> {
            statusText.setText("Error");
            statusText.setTextColor(0xFFff6b8b);
            statusText.setBackgroundColor(0x1aff6b8b);
            btnScanDoc.setEnabled(false);
            isQrScanningActive = true; // Reactivate
            Toast.makeText(this, "Gagal terhubung: " + ex.getMessage(), Toast.LENGTH_LONG).show();
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        isQrScanningActive = true;
        if (WebSocketManager.getInstance().isConnected()) {
            onConnectionStateChanged(true, "Terhubung");
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        cameraExecutor.shutdown();
        WebSocketManager.getInstance().disconnect();
    }
}
