package com.everload.everload.service;

import com.everload.everload.controller.SongMixController;
import com.everload.everload.model.MixMoment;
import com.everload.everload.model.SongMixPoints;
import com.everload.everload.repository.SongMixPointsRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Optional;
import java.util.Random;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class SongMixServiceTest {

    @TempDir Path dir;
    private final NasService nas = mock(NasService.class);
    private final SongMixPointsRepository repository = mock(SongMixPointsRepository.class);

    /** Silence, drums with a stronger first beat of each bar and a chord for each one, a quiet ending and silence again. */
    private static byte[] song(double bpm, double silence, double music, double quiet, double end) {
        int rate = SongPulse.RATE;
        double beat = 60 / bpm;
        Random random = new Random(7);
        byte[] bytes = new byte[2 * (int) ((silence + music + quiet + end) * rate)];
        for (int i = 0; i < bytes.length / 2; i++) {
            double time = (double) i / rate - silence;
            double value = 0;
            if (time >= 0 && time < music) {
                int number = (int) (time / beat);
                double since = time - number * beat;
                value = (number % 4 == 0 ? 0.8 : 0.4) * Math.exp(-since * 18) * Math.sin(2 * Math.PI * 60 * since)
                        + 0.15 * Math.exp(-since * 60) * (random.nextDouble() * 2 - 1)
                        + 0.03 * Math.sin(2 * Math.PI * new double[] {220, 262, 330, 294}[number / 4 % 4] * time);
            } else if (time >= music && time < music + quiet) {
                value = 0.004 * Math.sin(2 * Math.PI * 440 * time);
            }
            short sample = (short) (value * 32000);
            bytes[2 * i] = (byte) sample;
            bytes[2 * i + 1] = (byte) (sample >> 8);
        }
        return bytes;
    }

    private static SongPulse.Points listen(byte[] sound) throws IOException {
        return SongMixService.read(new ByteArrayInputStream(sound)).points();
    }

    /** Drums all along, with a strong part between two seconds. */
    private static byte[] withChorus(double bpm, double from, double to, double length) {
        int rate = SongPulse.RATE;
        double beat = 60 / bpm;
        byte[] bytes = new byte[2 * (int) (length * rate)];
        for (int i = 0; i < bytes.length / 2; i++) {
            double time = (double) i / rate;
            double since = time % beat;
            double value = 0.5 * Math.exp(-since * 18) * Math.sin(2 * Math.PI * 60 * since) + 0.02 * Math.sin(2 * Math.PI * 440 * time);
            if (time < from || time >= to) value *= 0.35;
            short sample = (short) (value * 32000);
            bytes[2 * i] = (byte) sample;
            bytes[2 * i + 1] = (byte) (sample >> 8);
        }
        return bytes;
    }

    @Test
    void findsWhereTheSongGetsGoingAndWhereItsStrongPartEnds() throws Exception {
        SongPulse.Points points = listen(withChorus(120, 32, 112, 180));
        assertEquals(32, points.rises().get(0).at(), 0.05);
        assertEquals(112, points.falls().get(0).at(), 0.05);
        assertEquals(120, points.falls().get(0).bpm(), 0.1);
        assertTrue(points.rises().get(0).notes().matches("\\d{12}"));
        SongPulse.Points flat = listen(withChorus(120, 0, 180, 180));
        assertTrue(flat.rises().isEmpty());
        assertTrue(flat.falls().isEmpty());
        byte[] half = withChorus(120, 0, 180, 180);
        for (int i = 0; i < half.length; i += 2) {
            int sample = (short) ((half[i] & 0xff) | half[i + 1] << 8) / 2;
            half[i] = (byte) sample;
            half[i + 1] = (byte) (sample >> 8);
        }
        assertEquals(6, flat.level() - listen(half).level(), 0.3);
    }

    /** Chords one after another, two seconds each, with some overtones. */
    private static byte[] chords(int[][] chords, double seconds) {
        byte[] bytes = new byte[2 * (int) (seconds * SongPulse.RATE)];
        for (int i = 0; i < bytes.length / 2; i++) {
            double time = (double) i / SongPulse.RATE;
            double value = 0;
            for (int note : chords[(int) (time / 2) % chords.length]) {
                double pitch = 130.81 * Math.pow(2, note / 12.0);
                value += 0.08 * Math.sin(2 * Math.PI * pitch * time) + 0.03 * Math.sin(4 * Math.PI * pitch * time);
            }
            short sample = (short) (value * 32000);
            bytes[2 * i] = (byte) sample;
            bytes[2 * i + 1] = (byte) (sample >> 8);
        }
        return bytes;
    }

    @Test
    void findsTheKeyOfTheSong() throws Exception {
        assertEquals(0, listen(chords(new int[][] {{0, 4, 7}, {5, 9, 12}, {7, 11, 14}, {0, 4, 7}}, 40)).tonality());
        assertEquals(21, listen(chords(new int[][] {{9, 12, 16}, {2, 5, 9}, {4, 7, 11}, {9, 12, 16}}, 40)).tonality());
        assertEquals(2, listen(chords(new int[][] {{2, 6, 9}, {7, 11, 14}, {9, 13, 16}, {2, 6, 9}}, 40)).tonality());
        assertEquals(-1, listen(new byte[2 * 20 * SongPulse.RATE]).tonality());
    }

    @Test
    void keepsTheMomentsOfASongInOneColumn() {
        MixMoment.Column column = new MixMoment.Column();
        List<MixMoment> moments = List.of(new MixMoment(120.5, 32.125, 7.5, "012345678909"));
        assertEquals(moments, column.convertToEntityAttribute(column.convertToDatabaseColumn(moments)));
        assertNull(column.convertToDatabaseColumn(null));
        assertTrue(column.convertToEntityAttribute(null).isEmpty());
        assertTrue(column.convertToEntityAttribute("{bad").isEmpty());
    }

    private static double away(double time, double from, double step) {
        double rest = Math.abs(time - from) % step;
        return Math.min(rest, step - rest);
    }

    @Test
    void findsTheMusicItsTempoAndItsBars() throws Exception {
        for (double bpm : new double[] {92, 124.3, 140}) {
            SongPulse.Points points = listen(song(bpm, 2.5, 150, 12, 3));
            assertEquals(2.5, points.start(), 0.3);
            assertEquals(152.5, points.end(), 0.8);
            assertEquals(bpm, points.bpm(), 0.2);
            for (SongPulse.Beat part : new SongPulse.Beat[] {points.head(), points.tail()}) {
                assertNotNull(part);
                assertEquals(bpm, part.bpm(), 0.1);
                assertTrue(away(part.bar(), 2.5, 240 / bpm) < 0.03, bpm + " → " + part);
            }
        }
    }

    @Test
    void aSongWithoutDrumsHasNoTempo() throws Exception {
        Random random = new Random(3);
        byte[] noise = new byte[2 * 60 * SongPulse.RATE];
        random.nextBytes(noise);
        SongPulse.Points points = listen(noise);
        assertNull(points.head());
        assertNull(points.tail());
        SongPulse.Points silence = listen(new byte[2 * 20 * SongPulse.RATE]);
        assertEquals(0, silence.bpm());
        assertEquals(20, silence.end(), 0.1);
    }

    private SongMixService service(int[] times) {
        return new SongMixService(nas, repository) {
            @Override SongPulse decode(File file) throws IOException {
                times[0]++;
                return read(new ByteArrayInputStream(song(120, 1, 40, 0, 1)));
            }
        };
    }

    @Test
    void eachSongIsHeardOnceUntilItsFileChanges() throws Exception {
        File file = Files.writeString(dir.resolve("a.mp3"), "x").toFile();
        when(nas.resolveValidatedPath(1L, "a.mp3")).thenReturn(file.toPath());
        SongMixPoints[] saved = new SongMixPoints[1];
        when(repository.findByNasPathIdAndRelativePath(1L, "a.mp3")).thenAnswer(call -> Optional.ofNullable(saved[0]));
        when(repository.save(any())).thenAnswer(call -> saved[0] = call.getArgument(0));
        int[] times = {0};
        SongMixController controller = new SongMixController(service(times));
        assertEquals(200, controller.mixPoints(1L, "a.mp3").getStatusCode().value());
        assertSame(saved[0], controller.mixPoints(1L, "a.mp3").getBody());
        assertEquals(1, times[0]);
        assertEquals(120, saved[0].getTailBpm(), 0.2);
        assertTrue(file.setLastModified(1_000_000_000_000L));
        controller.mixPoints(1L, "a.mp3");
        assertEquals(2, times[0]);
    }

    @Test
    void saysWhyThereAreNoPoints() throws Exception {
        SongMixController controller = new SongMixController(service(new int[1]));
        when(nas.resolveValidatedPath(1L, "../x")).thenThrow(new SecurityException());
        when(nas.resolveValidatedPath(1L, "gone.mp3")).thenReturn(dir.resolve("gone.mp3"));
        assertEquals(403, controller.mixPoints(1L, "../x").getStatusCode().value());
        assertEquals(400, controller.mixPoints(1L, "gone.mp3").getStatusCode().value());
        Path broken = Files.writeString(dir.resolve("b.mp3"), "x");
        when(nas.resolveValidatedPath(1L, "b.mp3")).thenReturn(broken);
        when(repository.findByNasPathIdAndRelativePath(any(), any())).thenReturn(Optional.empty());
        SongMixService unreadable = new SongMixService(nas, repository) {
            @Override SongPulse decode(File file) { return new SongPulse(); }
        };
        assertEquals(503, new SongMixController(unreadable).mixPoints(1L, "b.mp3").getStatusCode().value());
        verify(repository, never()).save(any());
    }
}
