package com.everload.everload.service;

import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Random;

import static org.junit.jupiter.api.Assertions.*;

class PhotoSizesTest {

    private static byte[] picture(int width, int height, String format) throws IOException {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Random noise = new Random(width);
        for (int y = 0; y < height; y++)
            for (int x = 0; x < width; x++) image.setRGB(x, y, x < width / 2 ? 0xe01010 + noise.nextInt(16) : 0x1010e0 + noise.nextInt(16));
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        ImageIO.write(image, format, bytes);
        return bytes.toByteArray();
    }

    @Test void aBigCoverIsSentAtTheSizeItIsSeen() throws IOException {
        byte[] big = picture(1500, 1000, "png");
        PhotoSizes.Photo small = PhotoSizes.fit(big, 200, 800);
        assertEquals("image/jpeg", small.type());
        BufferedImage seen = ImageIO.read(new ByteArrayInputStream(small.bytes()));
        assertEquals(240, seen.getHeight());
        assertEquals(360, seen.getWidth());
        assertTrue(small.bytes().length < 40_000, "size " + small.bytes().length);
        assertTrue((seen.getRGB(40, 120) >> 16 & 0xff) > 180 && (seen.getRGB(320, 120) & 0xff) > 180, "keeps its colours");
        assertArrayEquals(small.bytes(), PhotoSizes.fit(big, 200, 800).bytes());
        assertNotEquals(small.etag(), PhotoSizes.fit(big, 800, 800).etag());
    }

    @Test void whatCannotBeMadeSmallerIsSentAsItIs() throws IOException {
        byte[] nonsense = new byte[20_000];
        assertSame(nonsense, PhotoSizes.fit(nonsense, 120, 800).bytes());
        byte[] tiny = picture(20, 20, "png");
        PhotoSizes.Photo same = PhotoSizes.fit(tiny, 120, 800);
        assertSame(tiny, same.bytes());
        assertEquals("image/png", same.type());
        byte[] big = picture(900, 900, "jpg");
        assertSame(big, PhotoSizes.fit(big, 5000, 800).bytes());
    }

    @Test void onlyAFewSizesExist() {
        assertEquals(120, PhotoSizes.sideFor(1));
        assertEquals(320, PhotoSizes.sideFor(241));
        assertEquals(0, PhotoSizes.sideFor(801));
    }
}
