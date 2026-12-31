package com.everload.everload.service;

import com.everload.everload.model.Download;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

@Service
public class NasYtDlpService {

    private static final Logger log = LoggerFactory.getLogger(NasYtDlpService.class);
    private static final String TEMP_BASE = "./downloads/ytdlp-nas/";

    @Value("${app.downloads.max-concurrent:3}")
    private int maxConcurrent;

    @Value("${everload.ytdlp.path:yt-dlp}")
    private String ytDlpPath;

    private final ConcurrentHashMap<String, YtDlpJob> jobs = new ConcurrentHashMap<>();
    private ExecutorService executor;

    private final NasService nasService;
    private final DownloadHistoryService downloadHistoryService;
    private final MusicService musicService;

    public NasYtDlpService(NasService nasService, DownloadHistoryService downloadHistoryService, MusicService musicService) {
        this.nasService = nasService;
        this.downloadHistoryService = downloadHistoryService;
        this.musicService = musicService;
    }

    @PostConstruct
    void init() {
        executor = Executors.newFixedThreadPool(maxConcurrent);
        new File(TEMP_BASE).mkdirs();
    }

    // ── Public API ────────────────────────────────────────────────────────────

    public synchronized String queue(String videoId, String title, Long nasPathId, String subPath, String format) {
        String jobId = UUID.randomUUID().toString();
        String safeTitle = (title != null && !title.isBlank()) ? title : videoId;
        java.util.Set<String> validFormats = java.util.Set.of("mp3","m4a","flac","opus","ogg","wav","aac");
        String safeFormat = (format != null && validFormats.contains(format.toLowerCase())) ? format.toLowerCase() : "mp3";
        String safeSub = (subPath != null) ? subPath : "";
        String username = downloadHistoryService.currentUsername();
        for (YtDlpJob existing : jobs.values()) {
            if (Objects.equals(existing.videoId, videoId) && existing.nasPathId == nasPathId &&
                    existing.subPath.equals(safeSub) && existing.format.equals(safeFormat) &&
                    Objects.equals(existing.username, username) &&
                    (existing.status == YtDlpJob.Status.QUEUED || existing.status == YtDlpJob.Status.RUNNING ||
                     (existing.status == YtDlpJob.Status.DONE && existing.resultPath != null &&
                      nasService.isTrackAvailable(nasPathId, existing.resultPath)))) return existing.jobId;
        }
        YtDlpJob job = new YtDlpJob(jobId, videoId, safeTitle, nasPathId, safeSub, safeFormat,
                username);
        jobs.put(jobId, job);
        executor.submit(() -> execute(job));
        log.info("Queued yt-dlp job {} video={} path={}/{}", jobId, videoId, nasPathId, safeSub);
        return jobId;
    }

    public String queueUrl(String url, String title, Long nasPathId, String subPath) {
        String jobId = UUID.randomUUID().toString();
        String safeTitle = (title != null && !title.isBlank()) ? title : "video";
        String safeSub = (subPath != null) ? subPath : "";
        YtDlpJob job = new YtDlpJob(jobId, null, safeTitle, nasPathId, safeSub, "video",
                downloadHistoryService.currentUsername());
        jobs.put(jobId, job);
        executor.submit(() -> executeVideoUrl(job, url));
        log.info("Queued yt-dlp URL job {} url={} path={}/{}", jobId, url, nasPathId, safeSub);
        return jobId;
    }

    public YtDlpJob getJob(String jobId) {
        return jobs.get(jobId);
    }

    public List<YtDlpJob> getActiveJobs() {
        long cutoff = System.currentTimeMillis() - 3_600_000L; // 1 hora
        return jobs.values().stream()
                .filter(j -> j.createdAt > cutoff)
                .sorted(Comparator.comparingLong((YtDlpJob j) -> j.createdAt).reversed())
                .toList();
    }

    // ── Execution ─────────────────────────────────────────────────────────────

    private void execute(YtDlpJob job) {
        job.status = YtDlpJob.Status.RUNNING;
        String tempDir = TEMP_BASE + "tmp-" + job.jobId + "/";
        new File(tempDir).mkdirs();
        try {
            String[] cmd = {
                YtDlpUpdater.current(ytDlpPath),
                "--js-runtimes", "node",
                "--ignore-errors",
                "--print", "after_move:filepath",
                "-x", "--audio-format", job.format, "--audio-quality", "0",
                "--embed-thumbnail",
                "--embed-metadata",
                "--parse-metadata", "%(title)s:%(meta_title)s",
                "--parse-metadata", "%(uploader)s:%(meta_artist)s",
                "--no-playlist",
                "-o", tempDir + "%(title)s.%(ext)s",
                "https://www.youtube.com/watch?v=" + job.videoId
            };

            ProcessBuilder pb = new ProcessBuilder(cmd);
            Process process = pb.start();

            // Parse progress % from stderr without blocking stdout
            Thread stderrThread = new Thread(() -> {
                try (BufferedReader r = new BufferedReader(new InputStreamReader(process.getErrorStream()))) {
                    String line;
                    while ((line = r.readLine()) != null) {
                        if (line.contains("nsig extraction failed")) continue;
                        YtDlpProgressParser.parse(line)
                                .ifPresent(progress -> job.progress = Math.min(progress, 94));
                    }
                } catch (IOException e) {
                    log.debug("Could not read yt-dlp progress for {}: {}", job.jobId, e.getMessage());
                }
            });
            stderrThread.start();

            // Final path from stdout
            String finalPath;
            try (BufferedReader out = new BufferedReader(new InputStreamReader(process.getInputStream()))) {
                finalPath = out.readLine();
            }
            int exit = process.waitFor();
            stderrThread.join(5000);

            if (exit != 0 || finalPath == null || finalPath.isBlank()) {
                fail(job, "yt-dlp falló (código " + exit + "). ¿El vídeo está disponible?");
                return;
            }

            File tmp = new File(finalPath.trim());
            if (!tmp.exists()) { fail(job, "Archivo no encontrado: " + finalPath); return; }

            // Escribe title/artist desde el título de YouTube si el archivo no tiene tags
            String songTitle = job.title;
            String songArtist = "";
            int dashIdx = songTitle.indexOf(" - ");
            if (dashIdx > 0) {
                songArtist = songTitle.substring(0, dashIdx).trim();
                songTitle  = songTitle.substring(dashIdx + 3).trim();
            }
            musicService.ensureMetadata(tmp, songTitle, songArtist);

            job.progress = 97;
            String saved = nasService.saveToNas(job.nasPathId, job.subPath, tmp.toPath(), tmp.getName());
            refreshLibrary(job.nasPathId, saved);
            downloadHistoryService.recordDownload(new Download(tmp.getName(), "music (NAS)", "YouTube", job.username));

            job.resultFilename = Path.of(saved).getFileName().toString();
            job.resultPath = saved;
            job.progress = 100;
            job.completedAt = System.currentTimeMillis();
            job.status = YtDlpJob.Status.DONE;
            log.info("✅ job {} → {}", job.jobId, saved);

        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            fail(job, "Descarga interrumpida");
            log.warn("NAS download interrupted for {}", job.jobId);
        } catch (Exception e) {
            fail(job, e.getMessage());
            log.error("❌ job {} failed: {}", job.jobId, e.getMessage());
        } finally {
            cleanup(tempDir);
        }
    }

    private void refreshLibrary(Long nasPathId, String savedPath) {
        try {
            musicService.startLibraryIndex(nasPathId);
        } catch (Exception indexError) {
            log.warn("No se pudo refrescar la biblioteca tras descargar {}: {}", savedPath, indexError.getMessage());
        }
    }

    private void executeVideoUrl(YtDlpJob job, String url) {
        job.status = YtDlpJob.Status.RUNNING;
        String tempDir = TEMP_BASE + "tmp-" + job.jobId + "/";
        new File(tempDir).mkdirs();
        try {
            String[] cmd = {
                YtDlpUpdater.current(ytDlpPath),
                "--js-runtimes", "node",
                "--print", "after_move:filepath",
                "-f", "bestvideo+bestaudio/best",
                "--merge-output-format", "mp4",
                "--embed-metadata",
                "-o", tempDir + "%(title)s.%(ext)s",
                url
            };

            ProcessBuilder pb = new ProcessBuilder(cmd);
            Process process = pb.start();

            Thread stderrThread = createProgressReader(process, job);
            stderrThread.start();

            String finalPath;
            try (BufferedReader out = new BufferedReader(new InputStreamReader(process.getInputStream()))) {
                finalPath = out.readLine();
            }
            int exit = process.waitFor();
            stderrThread.join(5000);

            if (exit != 0 || finalPath == null || finalPath.isBlank()) {
                fail(job, "yt-dlp falló (código " + exit + "). ¿El vídeo está disponible?");
                return;
            }

            File tmp = new File(finalPath.trim());
            if (!tmp.exists()) { fail(job, "Archivo no encontrado: " + finalPath); return; }

            job.progress = 97;
            String saved = nasService.saveToNas(job.nasPathId, job.subPath, tmp.toPath(), tmp.getName());
            downloadHistoryService.recordDownload(new Download(tmp.getName(), "video (NAS)", "Social", job.username));

            job.resultFilename = tmp.getName();
            job.resultPath = saved;
            job.progress = 100;
            job.completedAt = System.currentTimeMillis();
            job.status = YtDlpJob.Status.DONE;
            log.info("✅ url job {} → {}", job.jobId, saved);

        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            fail(job, "Descarga interrumpida");
            log.warn("NAS URL download interrupted for {}", job.jobId);
        } catch (Exception e) {
            fail(job, e.getMessage());
            log.error("❌ url job {} failed: {}", job.jobId, e.getMessage());
        } finally {
            cleanup(tempDir);
        }
    }

    private Thread createProgressReader(Process process, YtDlpJob job) {
        return new Thread(() -> {
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(process.getErrorStream()))) {
                String line;
                while ((line = reader.readLine()) != null) updateProgress(job, line);
            } catch (IOException e) {
                log.debug("Could not read yt-dlp progress for {}", job.jobId, e);
            }
        }, "yt-dlp-progress-" + job.jobId);
    }

    private void updateProgress(YtDlpJob job, String line) {
        YtDlpProgressParser.parse(line)
                .ifPresent(progress -> job.progress = Math.min(progress, 94));
    }

    private void fail(YtDlpJob job, String error) {
        job.error = error;
        job.status = YtDlpJob.Status.ERROR;
        job.completedAt = System.currentTimeMillis();
    }

    private void cleanup(String dir) {
        try {
            Path p = Path.of(dir);
            if (Files.exists(p)) {
                try (var paths = Files.walk(p)) {
                    paths.sorted(Comparator.reverseOrder()).map(Path::toFile).forEach(File::delete);
                }
            }
        } catch (IOException e) {
            log.debug("Could not fully clean temporary directory {}: {}", dir, e.getMessage());
        }
    }

    // ── Job model ─────────────────────────────────────────────────────────────

    public static class YtDlpJob {
        public enum Status { QUEUED, RUNNING, DONE, ERROR }

        public final String jobId;
        public final String videoId;
        public final String title;
        public final long nasPathId;
        public final String subPath;
        public final String format;
        @com.fasterxml.jackson.annotation.JsonIgnore
        public final String username;
        public volatile Status status = Status.QUEUED;
        public volatile int progress = 0;
        public volatile String error;
        public volatile String resultFilename;
        public volatile String resultPath;
        public final long createdAt = System.currentTimeMillis();
        public volatile long completedAt;

        public YtDlpJob(String jobId, String videoId, String title,
                        long nasPathId, String subPath, String format, String username) {
            this.jobId = jobId;
            this.videoId = videoId;
            this.title = title;
            this.nasPathId = nasPathId;
            this.subPath = subPath;
            this.format = format;
            this.username = username;
        }

        public YtDlpJob(String jobId, String videoId, String title,
                        long nasPathId, String subPath, String format) {
            this(jobId, videoId, title, nasPathId, subPath, format, null);
        }
    }
}
