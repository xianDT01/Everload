package com.everload.everload.service;

import java.io.ByteArrayOutputStream;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Checks and rebuilds the two RIFF formats Java cannot decode, keeping only the parts a sticker needs. */
final class StickerMedia {
    static final int MAX_FRAMES = 150;
    static final int MAX_SECONDS = 10;
    private StickerMedia() {}

    static boolean isWebp(byte[] data) { return isRiff(data, "WEBP"); }

    /** Animated WebP only; metadata (EXIF, XMP, colour profiles) is dropped. */
    static byte[] webp(byte[] data) {
        if (!isWebp(data)) throw new IllegalArgumentException("STICKER_FORMAT");
        ByteBuffer in = body(data);
        ByteArrayOutputStream out = new ByteArrayOutputStream(data.length);
        int width = 0;
        int height = 0;
        int frames = 0;
        boolean animation = false;
        while (in.remaining() >= 8) {
            String type = type(in);
            byte[] chunk = chunk(in);
            ByteBuffer view = ByteBuffer.wrap(chunk).order(ByteOrder.LITTLE_ENDIAN);
            switch (type) {
                case "VP8X" -> {
                    if (width != 0 || chunk.length != 10 || (chunk[0] & 2) == 0) throw new IllegalArgumentException("STICKER_FORMAT");
                    width = int24(chunk, 4) + 1;
                    height = int24(chunk, 7) + 1;
                    if (width > 512 || height > 512) throw new IllegalArgumentException("STICKER_DIMENSIONS");
                    chunk[0] &= 0x12; // animation and alpha
                    write(out, type, chunk);
                }
                case "ANIM" -> {
                    if (width == 0 || animation || chunk.length != 6) throw new IllegalArgumentException("STICKER_FORMAT");
                    animation = true;
                    write(out, type, chunk);
                }
                case "ANMF" -> {
                    if (!animation || chunk.length < 24) throw new IllegalArgumentException("STICKER_FORMAT");
                    if (++frames > MAX_FRAMES || int24(chunk, 0) * 2 + int24(chunk, 6) + 1 > width
                            || int24(chunk, 3) * 2 + int24(chunk, 9) + 1 > height) throw new IllegalArgumentException("STICKER_DIMENSIONS");
                    view.position(16);
                    boolean image = false;
                    while (view.remaining() >= 8) {
                        String inner = type(view);
                        chunk(view);
                        if (inner.equals("VP8 ") || inner.equals("VP8L")) image = true;
                        else if (!inner.equals("ALPH")) throw new IllegalArgumentException("STICKER_FORMAT");
                    }
                    if (!image || view.hasRemaining()) throw new IllegalArgumentException("STICKER_FORMAT");
                    write(out, type, chunk);
                }
                default -> { /* Any other chunk is metadata and is dropped. */ }
            }
        }
        if (frames == 0) throw new IllegalArgumentException("STICKER_FORMAT");
        return riff("WEBP", out);
    }

    /** Mono 16-bit PCM, which every browser plays and which cannot hide a costly codec. */
    static byte[] wav(byte[] data) {
        if (!isRiff(data, "WAVE")) throw new IllegalArgumentException("STICKER_SOUND_FORMAT");
        ByteBuffer in = body(data);
        ByteArrayOutputStream out = new ByteArrayOutputStream(data.length);
        int rate = 0;
        while (in.remaining() >= 8) {
            String type = type(in);
            byte[] chunk = chunk(in);
            if (type.equals("fmt ")) {
                if (rate != 0 || chunk.length < 16) throw new IllegalArgumentException("STICKER_SOUND_FORMAT");
                ByteBuffer format = ByteBuffer.wrap(chunk).order(ByteOrder.LITTLE_ENDIAN);
                rate = format.getInt(4);
                if (format.getShort(0) != 1 || format.getShort(2) != 1 || format.getShort(14) != 16 || rate < 8000 || rate > 24000
                        || format.getInt(8) != rate * 2 || format.getShort(12) != 2)
                    throw new IllegalArgumentException("STICKER_SOUND_FORMAT");
                write(out, type, Arrays.copyOf(chunk, 16));
            } else if (type.equals("data")) {
                if (rate == 0 || chunk.length < 2 || chunk.length % 2 != 0) throw new IllegalArgumentException("STICKER_SOUND_FORMAT");
                if (chunk.length > rate * 2 * MAX_SECONDS) throw new IllegalArgumentException("STICKER_SOUND_LENGTH");
                write(out, type, chunk);
                return riff("WAVE", out);
            }
        }
        throw new IllegalArgumentException("STICKER_SOUND_FORMAT");
    }

    private static boolean isRiff(byte[] data, String form) {
        return data.length >= 12 && new String(data, 0, 4, StandardCharsets.ISO_8859_1).equals("RIFF")
                && new String(data, 8, 4, StandardCharsets.ISO_8859_1).equals(form);
    }
    private static ByteBuffer body(byte[] data) {
        return ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN).position(12);
    }
    private static String type(ByteBuffer in) {
        byte[] type = new byte[4];
        in.get(type);
        return new String(type, StandardCharsets.ISO_8859_1);
    }
    private static byte[] chunk(ByteBuffer in) {
        int size = in.getInt();
        if (size < 0 || size > in.remaining()) throw new IllegalArgumentException("STICKER_FORMAT");
        byte[] chunk = new byte[size];
        in.get(chunk);
        if (size % 2 == 1 && in.hasRemaining()) in.get();
        return chunk;
    }
    private static int int24(byte[] data, int at) {
        return (data[at] & 255) | (data[at + 1] & 255) << 8 | (data[at + 2] & 255) << 16;
    }
    private static void write(ByteArrayOutputStream out, String type, byte[] chunk) {
        out.writeBytes(type.getBytes(StandardCharsets.ISO_8859_1));
        out.writeBytes(ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(chunk.length).array());
        out.writeBytes(chunk);
        if (chunk.length % 2 == 1) out.write(0);
    }
    private static byte[] riff(String form, ByteArrayOutputStream chunks) {
        return ByteBuffer.allocate(12 + chunks.size()).order(ByteOrder.LITTLE_ENDIAN)
                .put("RIFF".getBytes(StandardCharsets.ISO_8859_1)).putInt(4 + chunks.size())
                .put(form.getBytes(StandardCharsets.ISO_8859_1)).put(chunks.toByteArray()).array();
    }
}
