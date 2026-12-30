package com.everload.everload.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.concurrent.Semaphore;

/**
 * Sends each photo at about the size it is seen: a cover of 2 MB in a list of small squares makes every page
 * slow outside home. The copies are kept on disk by the content of the photo, so a new photo never gets an old copy.
 */
public final class PhotoSizes {

    /** The only sizes there are, so that nobody can fill the disk by asking for every possible one. */
    private static final int[] SIDES = {120, 240, 320, 500, 800};
    private static final int LIGHT_ENOUGH = 12 * 1024;
    private static final long MAX_PIXELS = 40_000_000L;
    private static final long KEPT_MS = 60L * 86_400_000L;
    private static final Path DIR = Path.of("./data/photo-cache");
    /** A page asks for hundreds at once; more than two at a time would leave no processor for the music. */
    private static final Semaphore WORKERS = new Semaphore(2);
    private static final Logger log = LoggerFactory.getLogger(PhotoSizes.class);

    private PhotoSizes() {}

    public record Photo(byte[] bytes, String type, String etag) {}

    /** The photo with its short side at the first size from [wanted] on, or as it is when that would not help. */
    public static Photo fit(byte[] original, Integer wanted, int usual) {
        int side = sideFor(wanted == null || wanted <= 0 ? usual : wanted);
        String id = hash(original);
        byte[] smaller = side == 0 || original.length <= LIGHT_ENOUGH ? null : smallCopy(original, id, side);
        return smaller == null ? new Photo(original, typeOf(original), '"' + id + '"')
                : new Photo(smaller, "image/jpeg", '"' + id + '-' + side + '"');
    }

    static int sideFor(int wanted) {
        for (int side : SIDES) if (side >= wanted) return side;
        return 0;
    }

    private static byte[] smallCopy(byte[] original, String id, int side) {
        Path saved = DIR.resolve(id + "_" + side + ".jpg");
        try {
            if (Files.exists(saved)) return Files.readAllBytes(saved);
            WORKERS.acquire();
            try {
                if (Files.exists(saved)) return Files.readAllBytes(saved);
                byte[] small = shrink(original, side);
                if (small == null || small.length >= original.length) return null;
                save(saved, small);
                return small;
            } finally {
                WORKERS.release();
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (IOException | RuntimeException e) {
            log.debug("Photo sent at its original size: {}", e.getMessage());
        }
        return null;
    }

    private static void save(Path target, byte[] bytes) {
        try {
            Files.createDirectories(DIR);
            Path temporary = Files.createTempFile(DIR, "photo", ".tmp");
            Files.write(temporary, bytes);
            Files.move(temporary, target, StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            log.debug("Small photo could not be kept: {}", e.getMessage());
        }
    }

    /** Null when this kind of image cannot be read here (WebP) or is too big to open safely. */
    static byte[] shrink(byte[] original, int side) throws IOException {
        try (ImageInputStream input = ImageIO.createImageInputStream(new ByteArrayInputStream(original))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) return null;
            ImageReader reader = readers.next();
            try {
                reader.setInput(input, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if ((long) width * height > MAX_PIXELS || "gif".equalsIgnoreCase(reader.getFormatName())) return null;
                ImageReadParam param = reader.getDefaultReadParam();
                int skip = Math.max(1, Math.min(width, height) / (side * 2));
                param.setSourceSubsampling(skip, skip, 0, 0);
                BufferedImage image = reader.read(0, param);
                double scale = Math.min(1.0, (double) side / Math.min(image.getWidth(), image.getHeight()));
                return jpeg(average(image, Math.max(1, (int) Math.round(image.getWidth() * scale)),
                        Math.max(1, (int) Math.round(image.getHeight() * scale))));
            } finally {
                reader.dispose();
            }
        }
    }

    /** Each new pixel is the average of the ones it replaces; transparent parts end up on black. */
    private static BufferedImage average(BufferedImage image, int width, int height) {
        BufferedImage small = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        int sourceWidth = image.getWidth();
        int[] line = new int[width];
        for (int y = 0; y < height; y++) {
            int top = (int) ((long) y * image.getHeight() / height);
            int rows = Math.max(1, (int) ((long) (y + 1) * image.getHeight() / height) - top);
            int[] pixels = image.getRGB(0, top, sourceWidth, rows, null, 0, sourceWidth);
            for (int x = 0; x < width; x++) {
                int left = (int) ((long) x * sourceWidth / width);
                int right = Math.max(left + 1, (int) ((long) (x + 1) * sourceWidth / width));
                line[x] = averageOf(pixels, sourceWidth, rows, left, right);
            }
            small.setRGB(0, y, width, 1, line, 0, width);
        }
        return small;
    }

    private static int averageOf(int[] pixels, int lineLength, int rows, int left, int right) {
        long red = 0;
        long green = 0;
        long blue = 0;
        for (int row = 0; row < rows; row++) {
            for (int column = left; column < right; column++) {
                int pixel = pixels[row * lineLength + column];
                int alpha = pixel >>> 24;
                red += (long) (pixel >> 16 & 0xff) * alpha;
                green += (long) (pixel >> 8 & 0xff) * alpha;
                blue += (long) (pixel & 0xff) * alpha;
            }
        }
        long total = 255L * rows * (right - left);
        return (int) (red / total) << 16 | (int) (green / total) << 8 | (int) (blue / total);
    }

    private static byte[] jpeg(BufferedImage image) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ImageOutputStream output = ImageIO.createImageOutputStream(bytes)) {
            writer.setOutput(output);
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(0.82f);
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return bytes.toByteArray();
    }

    private static String typeOf(byte[] bytes) {
        if (bytes.length > 4 && bytes[0] == (byte) 0x89 && bytes[1] == 0x50) return "image/png";
        if (bytes.length > 4 && bytes[0] == 'G' && bytes[1] == 'I' && bytes[2] == 'F') return "image/gif";
        if (bytes.length > 12 && bytes[0] == 'R' && bytes[1] == 'I' && bytes[8] == 'W' && bytes[9] == 'E') return "image/webp";
        return "image/jpeg";
    }

    private static String hash(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)).substring(0, 24);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Copies nobody made again for two months are thrown away; if they are needed, they are made once more. */
    static void clean() {
        if (!Files.isDirectory(DIR)) return;
        long limit = System.currentTimeMillis() - KEPT_MS;
        try (var files = Files.list(DIR)) {
            for (Path file : files.toList()) {
                if (Files.getLastModifiedTime(file).toMillis() < limit) Files.deleteIfExists(file);
            }
        } catch (IOException e) {
            log.debug("Small photos could not be cleaned: {}", e.getMessage());
        }
    }
}
