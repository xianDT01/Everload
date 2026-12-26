package com.everload.everload.service;

import com.everload.everload.service.NasYtDlpService.YtDlpJob;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedConstruction;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.ExecutorService;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockConstruction;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** The download itself, with yt-dlp replaced and run in the thread of the test. */
class NasYtDlpRunTest {
    @TempDir Path dir;
    private final NasService nas = mock(NasService.class);
    private final DownloadHistoryService history = mock(DownloadHistoryService.class);
    private final MusicService music = mock(MusicService.class);
    private final NasYtDlpService service = new NasYtDlpService(nas, history, music);

    @BeforeEach void sameThread() {
        ExecutorService now = mock(ExecutorService.class);
        doAnswer(call -> { call.getArgument(0, Runnable.class).run(); return null; }).when(now).submit(any(Runnable.class));
        ReflectionTestUtils.setField(service, "executor", now);
        ReflectionTestUtils.setField(service, "ytDlpPath", "yt-dlp");
    }

    @Test void aSongIsTaggedSavedAndIndexed() throws Exception {
        Path file = Files.writeString(dir.resolve("Ana - Uno.mp3"), "audio");
        when(nas.saveToNas(3L, "Pop", file, "Ana - Uno.mp3")).thenReturn("Pop/Ana - Uno.mp3");
        doThrow(new IllegalStateException("ocupado")).when(music).startLibraryIndex(3L);

        YtDlpJob job = song(file.toString(), 0);

        assertEquals(YtDlpJob.Status.DONE, job.status);
        assertEquals("Pop/Ana - Uno.mp3", job.resultPath);
        assertEquals("Ana - Uno.mp3", job.resultFilename);
        assertEquals(100, job.progress);
        verify(music).ensureMetadata(file.toFile(), "Uno", "Ana");
        verify(history).recordDownload(any());
    }

    @Test void aVideoIsSavedWithoutTouchingTheMusicLibrary() throws Exception {
        Path file = Files.writeString(dir.resolve("clip.mp4"), "video");
        when(nas.saveToNas(eq(3L), eq(""), eq(file), any())).thenReturn("clip.mp4");

        YtDlpJob job = run(file.toString(), 0, () -> service.queueUrl("https://example.test/v", "Clip", 3L, null));

        assertEquals(YtDlpJob.Status.DONE, job.status);
        assertEquals("clip.mp4", job.resultPath);
        verify(music, never()).startLibraryIndex(any());
    }

    @Test void theReasonOfAFailureReachesTheUser() throws Exception {
        assertFailed("código 1", song("", 1));
        assertFailed("código 1", video("", 1));
        assertFailed("Archivo no encontrado", song(dir.resolve("nada.mp3").toString(), 0));
        assertFailed("Archivo no encontrado", video(dir.resolve("nada.mp4").toString(), 0));
        Path file = Files.writeString(dir.resolve("x.mp3"), "audio");
        when(nas.saveToNas(any(), any(), any(), any())).thenThrow(new NasOperationException("sin espacio", null));
        assertFailed("sin espacio", song(file.toString(), 0));
        assertFailed("sin espacio", video(file.toString(), 0));
        verify(history, never()).recordDownload(any());
    }

    @Test void stoppingTheServerMarksTheDownloadAsInterrupted() throws Exception {
        assertFailed("interrumpida", song("x", -99));
        assertTrue(Thread.interrupted());
        assertFailed("interrumpida", video("x", -99));
        assertTrue(Thread.interrupted());
    }

    private static void assertFailed(String reason, YtDlpJob job) {
        assertEquals(YtDlpJob.Status.ERROR, job.status);
        assertTrue(job.error.contains(reason), job.error);
    }

    private YtDlpJob song(String printed, int exit) throws Exception {
        return run(printed, exit, () -> service.queue("video" + System.nanoTime(), "Ana - Uno", 3L, "Pop", "mp3"));
    }

    private YtDlpJob video(String printed, int exit) throws Exception {
        return run(printed, exit, () -> service.queueUrl("https://example.test/v", "Clip", 3L, null));
    }

    private YtDlpJob run(String printed, int exit, java.util.function.Supplier<String> start) throws Exception {
        Process process = mock(Process.class);
        when(process.getInputStream()).thenReturn(text(printed));
        when(process.getErrorStream()).thenReturn(text("nsig extraction failed\n[download] 40.0% of 3MiB"));
        if (exit == -99) when(process.waitFor()).thenThrow(new InterruptedException("fin"));
        else when(process.waitFor()).thenReturn(exit);
        try (MockedConstruction<ProcessBuilder> ignored = mockConstruction(ProcessBuilder.class,
                (builder, context) -> when(builder.start()).thenReturn(process))) {
            return service.getJob(start.get());
        }
    }

    private static InputStream text(String value) { return new ByteArrayInputStream(value.getBytes(StandardCharsets.UTF_8)); }
}
