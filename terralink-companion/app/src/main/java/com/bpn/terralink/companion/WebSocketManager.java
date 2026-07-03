package com.bpn.terralink.companion;

import android.os.Build;
import android.util.Log;
import org.java_websocket.client.WebSocketClient;
import org.java_websocket.handshake.ServerHandshake;
import org.json.JSONObject;
import java.net.URI;

public class WebSocketManager {
    private static final String TAG = "WebSocketManager";
    private static WebSocketManager instance;
    
    private WebSocketClient client;
    private PairingConfig currentConfig;
    private boolean isAuthenticated = false;
    private ConnectionListener listener;
    
    public interface ConnectionListener {
        void onConnectionStateChanged(boolean connected, String message);
        void onError(Exception ex);
    }
    
    private WebSocketManager() {}
    
    public static synchronized WebSocketManager getInstance() {
        if (instance == null) {
            instance = new WebSocketManager();
        }
        return instance;
    }
    
    public void setConnectionListener(ConnectionListener listener) {
        this.listener = listener;
    }
    
    public boolean isConnected() {
        return client != null && client.isOpen() && isAuthenticated;
    }
    
    public void connect(final PairingConfig config) {
        this.currentConfig = config;
        disconnect();
        
        try {
            String url = "ws://" + config.ip + ":" + config.port;
            Log.d(TAG, "Connecting to: " + url);
            
            if (listener != null) {
                listener.onConnectionStateChanged(false, "Menghubungkan...");
            }
            
            client = new WebSocketClient(new URI(url)) {
                @Override
                public void onOpen(ServerHandshake handshakedata) {
                    Log.d(TAG, "Socket open. Sending auth handshake...");
                    sendAuthHandshake();
                }

                @Override
                public void onMessage(String message) {
                    Log.d(TAG, "Received message: " + message);
                    try {
                        JSONObject json = new JSONObject(message);
                        String type = json.optString("type");
                        
                        if ("auth_response".equals(type)) {
                            boolean success = json.optBoolean("success", false);
                            String msg = json.optString("message", "");
                            if (success) {
                                isAuthenticated = true;
                                if (listener != null) {
                                    listener.onConnectionStateChanged(true, "Terhubung: " + msg);
                                }
                            } else {
                                isAuthenticated = false;
                                if (listener != null) {
                                    listener.onConnectionStateChanged(false, "Gagal pairing: " + msg);
                                }
                                close();
                            }
                        } else if ("disconnect".equals(type)) {
                            isAuthenticated = false;
                            if (listener != null) {
                                listener.onConnectionStateChanged(false, "Koneksi diputus oleh desktop");
                            }
                        }
                    } catch (Exception e) {
                        Log.e(TAG, "Error parsing message", e);
                    }
                }

                @Override
                public void onClose(int code, String reason, boolean remote) {
                    Log.d(TAG, "Socket closed: " + reason);
                    isAuthenticated = false;
                    if (listener != null) {
                        listener.onConnectionStateChanged(false, "Terputus dari desktop");
                    }
                }

                @Override
                public void onError(Exception ex) {
                    Log.e(TAG, "Socket error", ex);
                    isAuthenticated = false;
                    if (listener != null) {
                        listener.onError(ex);
                    }
                }
            };
            
            client.connect();
            
        } catch (Exception e) {
            Log.e(TAG, "Connection initiation failed", e);
            if (listener != null) {
                listener.onError(e);
            }
        }
    }
    
    private void sendAuthHandshake() {
        if (client == null || !client.isOpen() || currentConfig == null) return;
        try {
            JSONObject auth = new JSONObject();
            auth.put("type", "auth");
            auth.put("token", currentConfig.token);
            auth.put("deviceName", Build.MANUFACTURER + " " + Build.MODEL);
            
            client.send(auth.toString());
            Log.d(TAG, "Auth handshake sent: " + auth.toString());
        } catch (Exception e) {
            Log.e(TAG, "Failed to create auth handshake payload", e);
        }
    }
    
    public void sendScanResult(String docType, JSONObject payload) {
        if (!isConnected()) return;
        try {
            JSONObject msg = new JSONObject();
            msg.put("type", "scan_result");
            
            // Put profile and data inside payload
            JSONObject dataWithProfile = new JSONObject();
            dataWithProfile.put("profile", docType);
            
            // Merge all keys from verified fields
            java.util.Iterator<String> keys = payload.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                dataWithProfile.put(key, payload.get(key));
            }
            
            msg.put("payload", dataWithProfile);
            
            client.send(msg.toString());
            Log.d(TAG, "Scan data sent successfully: " + msg.toString());
        } catch (Exception e) {
            Log.e(TAG, "Failed to send scan result", e);
        }
    }
    
    public void disconnect() {
        isAuthenticated = false;
        if (client != null) {
            try {
                client.close();
            } catch (Exception e) {}
            client = null;
        }
    }
}
