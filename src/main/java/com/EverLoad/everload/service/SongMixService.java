package com.everload.everload.service;

import com.everload.everload.model.SongMixPoints;
import com.everload.everload.repository.SongMixPointsRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;

/** Finds out once per song where it can be mixed with others, and remembers it. */
@Service
@RequiredArgsConstructor
public class SongMixService {

    private static final int REVISION = 3;
    /** Longer files are whole sessions, not songs. */
    static final int LONGEST_SECONDS = 15 * 60;
    private static final int PATIENCE_SECONDS = 90;

    private final NasService nasService;
    private final SongMixPointsRepository repository;
    private final ReentrantLock oneAtATime = new ReentrantLock(true);

    @Value("${everload.ffmpeg.path:ffmpeg}")
    private String ffmpegPath = "ffmpeg";

    public SongMixPoints points(Long pathId, String relativePath) throws IOException, InterruptedException {
        File file = nasService.resolveValidatedPath(pathId, relativePath).toFile();
        if (!file.isFile() || !file.canRead()) throw new IllegalArgumentException("Archivo no accesible");
        SongMixPoints known = known(pathId, relativePath, file);
        if (known != null) return known;
        // One song at a time: it must not slow down the music of the others.
        if (!oneAtATime.tryLock(PATIENCE_SECONDS, TimeUnit.SECONDS)) throw new IOException("Busy");
        try {
            known = known(pathId, relativePath, file);
            return known != null ? known : repository.save(listen(pathId, relativePath, file));
        } finally {
            oneAtATime.unlock();
        }
    }

    private SongMixPoints known(Long pathId, String relativePath, File file) {
        return repository.findByNasPathIdAndRelativePath(pathId, relativePath)
                .filter(saved -> saved.getRevision() == REVISION && saved.getLastModified() == file.lastModified()).orElse(null);
    }

    private SongMixPoints listen(Long pathId, String relativePath, File file) throws IOException {
        SongPulse pulse = decode(file);
        if (pulse.seconds() < 1) throw new IOException("The song could not be read");
        if (pulse.seconds() >= LONGEST_SECONDS - 1) throw new IllegalArgumentException("Demasiado larga");
        SongPulse.Points points = pulse.points();
        SongMixPoints saved = repository.findByNasPathIdAndRelativePath(pathId, relativePath).orElseGet(SongMixPoints::new);
        saved.setNasPathId(pathId);
        saved.setRelativePath(relativePath);
        saved.setLastModified(file.lastModified());
        saved.setRevision(REVISION);
        saved.setStartAt(points.start());
        saved.setEndAt(points.end());
        saved.setBpm(points.bpm());
        saved.setHeadBpm(points.head() == null ? 0 : points.head().bpm());
        saved.setHeadBar(points.head() == null ? 0 : points.head().bar());
        saved.setTailBpm(points.tail() == null ? 0 : points.tail().bpm());
        saved.setTailBar(points.tail() == null ? 0 : points.tail().bar());
        saved.setLevel(points.level());
        saved.setRiseBpm(points.rise() == null ? 0.0 : points.rise().bpm());
        saved.setRiseAt(points.rise() == null ? 0.0 : points.rise().bar());
        saved.setFallBpm(points.fall() == null ? 0.0 : points.fall().bpm());
        saved.setFallAt(points.fall() == null ? 0.0 : points.fall().bar());
        return saved;
    }

    /** Reads the song as plain mono sound without keeping it in memory. */
    SongPulse decode(File file) throws IOException {
        Process process = new ProcessBuilder(List.of(ffmpegPath, "-v", "error", "-nostdin", "-threads", "1",
                "-i", file.getAbsolutePath(), "-t", String.valueOf(LONGEST_SECONDS), "-vn", "-ac", "1",
                "-ar", String.valueOf(SongPulse.RATE), "-f", "s16le", "-"))
                .redirectError(ProcessBuilder.Redirect.DISCARD).start();
        CompletableFuture.delayedExecutor(PATIENCE_SECONDS, TimeUnit.SECONDS).execute(process::destroyForcibly);
        try (InputStream sound = process.getInputStream()) {
            return read(sound);
        } finally {
            process.destroyForcibly();
        }
    }

    static SongPulse read(InputStream sound) throws IOException {
        SongPulse pulse = new SongPulse();
        byte[] buffer = new byte[65_536];
        int count;
        while ((count = sound.readNBytes(buffer, 0, buffer.length)) > 1) {
            for (int i = 0; i + 1 < count; i += 2) pulse.add((short) ((buffer[i] & 0xff) | buffer[i + 1] << 8) / 32768.0);
        }
        return pulse;
    }
}
