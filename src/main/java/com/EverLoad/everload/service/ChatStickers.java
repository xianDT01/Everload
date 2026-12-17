package com.everload.everload.service;

import java.util.Map;

public final class ChatStickers {
    private ChatStickers() {}

    private static final Map<String, String> LABELS = Map.ofEntries(
            Map.entry("temazo", "TEMAZO"), Map.entry("play", "DALE PLAY"),
            Map.entry("repeat", "EN BUCLE"), Map.entry("brutal", "BRUTAL"),
            Map.entry("thanks", "GRACIAS"), Map.entry("top", "TOP"),
            Map.entry("lol", "LOL"), Map.entry("gg", "GG"),
            Map.entry("hello", "HOLA"), Map.entry("offline", "OFFLINE"),
            Map.entry("night", "BUENAS NOCHES"), Map.entry("letsgo", "VAMOS"),
            Map.entry("wow", "WOW"), Map.entry("ok", "TODO OK"),
            Map.entry("love", "LOVE IT"), Map.entry("vibes", "GOOD VIBES"));

    public static boolean contains(String id) { return id != null && LABELS.containsKey(id); }
    public static String preview(String id) { return contains(id) ? "Sticker: " + LABELS.get(id) : "Sticker"; }
}
