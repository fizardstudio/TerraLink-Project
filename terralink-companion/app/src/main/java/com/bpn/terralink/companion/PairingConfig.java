package com.bpn.terralink.companion;

public class PairingConfig {
    public String ip = "";
    public int port = 8888;
    public String token = "";
    
    public PairingConfig() {}
    
    public PairingConfig(String ip, int port, String token) {
        this.ip = ip;
        this.port = port;
        this.token = token;
    }

    public boolean isValid() {
        return ip != null && !ip.trim().isEmpty() && port > 0 && token != null && !token.trim().isEmpty();
    }
}
