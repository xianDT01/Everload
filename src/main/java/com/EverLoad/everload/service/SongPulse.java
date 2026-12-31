package com.everload.everload.service;

import com.everload.everload.model.MixMoment;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;

/**
 * Listens to a song as a DJ would before mixing it: where the music really starts and ends, how fast it goes and
 * where its bars fall. It keeps two numbers per instant instead of the sound, so long songs need little memory.
 */
final class SongPulse {

    /** Rate the songs are decoded at: enough for drums. */
    static final int RATE = 11025;
    private static final int HOP = 64;
    private static final double FPS = (double) RATE / HOP;
    private static final int BLOCK = 43; // A quarter of a second.
    private static final double SLOWEST = 65;
    private static final double FASTEST = 190;
    private static final double WINDOW_SECONDS = 45;
    private static final double LONGEST_INTRO = 15;
    private static final double LONGEST_OUTRO = 45;
    /** The part of a song that is heard when it is not played whole lasts at least this. */
    private static final double SHORTEST_PART = 60;
    /** Decibels, adding the ones of the bass, that a part has to change by to be another one. */
    private static final double CLEAR_CHANGE = 3;
    /** Moments to enter and to leave a song that are offered at most, and beats that separate them at least. */
    private static final int MOMENTS = 5;
    private static final int APART = 32;

    /** Tempo of a part of the song and the second in which one of its bars starts. */
    record Beat(double bpm, double bar) {}
    /**
     * [head] and [tail] are null when that part has no clear pulse. In [rises] the song gets going and in [falls] a
     * strong part ends, to go from song to song without hearing them whole; the clearest ones come first.
     * [level] is how loud it feels, in decibels. [tonality] goes from 0, C major, to 23, B minor; -1 when it has none.
     */
    record Points(double start, double end, double bpm, Beat head, Beat tail, List<MixMoment> rises, List<MixMoment> falls,
                  double level, int tonality) {}

    /** Weight of the accent of the drums next to the changes of chord. */
    private static final double KICK = 1;
    /** Notes that are followed to know when the harmony changes, from a low A. */
    private static final int NOTES = 36;
    /** How long each note rings: enough to tell it from its neighbours. */
    private static final double CLOSE = 0.9985;
    /** The notes below this one are too close together to be told apart. */
    private static final int LOWEST = 7;
    /** How much each note is usually heard in a major and in a minor key, from its first one. */
    private static final double[] MAJOR = {5, 2, 3.5, 2, 4.5, 4, 2, 4.5, 2, 3.5, 1.5, 4};
    private static final double[] MINOR = {5, 2, 3.5, 4.5, 2, 4, 2, 4.5, 3.5, 2, 3.5, 2};
    /** What moving a cut one bar away costs. */
    private static final double WANDER = 0.15;
    /** Instants per picture of the notes. */
    private static final int PICTURE = 8;

    private final double[] turn = new double[NOTES];
    private final double[] near = new double[NOTES];
    private final double[] far = new double[NOTES];
    private final double[] noteSum = new double[NOTES];
    private float[][] pictures = new float[4096][];
    private float[] energy = new float[32_768];
    private float[] bass = new float[32_768];
    private int frames;
    private int inFrame;
    private double low;
    private double sum;
    private double lowSum;

    SongPulse() {
        for (int i = 0; i < NOTES; i++) turn[i] = 2 * CLOSE * Math.cos(2 * Math.PI * 55 * Math.pow(2, i / 12.0) / RATE);
    }

    void add(double sample) {
        for (int i = 0; i < NOTES; i++) {
            double now = sample + turn[i] * near[i] - CLOSE * CLOSE * far[i];
            far[i] = near[i];
            near[i] = now;
            noteSum[i] += now * now;
        }
        low += (sample - low) * 0.08;
        sum += sample * sample;
        lowSum += low * low;
        if (++inFrame < HOP) return;
        if (frames == energy.length) {
            energy = Arrays.copyOf(energy, frames * 2);
            bass = Arrays.copyOf(bass, frames * 2);
        }
        energy[frames] = (float) (sum / HOP);
        bass[frames++] = (float) (lowSum / HOP);
        inFrame = 0;
        if (frames % PICTURE == 0) picture(frames / PICTURE - 1);
        sum = 0;
        lowSum = 0;
    }

    private void picture(int index) {
        if (index == pictures.length) pictures = Arrays.copyOf(pictures, index * 2);
        float[] now = new float[NOTES];
        for (int i = 0; i < NOTES; i++) {
            now[i] = (float) Math.log(1e-3 + noteSum[i]);
            noteSum[i] = 0;
        }
        pictures[index] = now;
    }

    double seconds() { return frames / FPS; }

    Points points() {
        double[] edges = edges();
        float[] lowGrowth = growth(bass);
        float[] growth = growth(energy);
        for (int i = 0; i < growth.length; i++) growth[i] += 1.5f * lowGrowth[i];
        center(growth);
        double middle = seconds() / 2;
        double bpm = tempo(part(growth, middle - 45, middle + 45));
        int tonality = tonality(chroma(edges[0], edges[1]));
        if (bpm == 0) return new Points(edges[0], edges[1], 0, null, null, List.of(), List.of(), level(), tonality);
        Beat head = beat(growth, lowGrowth, bpm, edges[0], Math.min(edges[1], edges[0] + WINDOW_SECONDS), edges[0], null);
        double from = Math.max(edges[0], edges[1] - WINDOW_SECONDS);
        Beat tail = beat(growth, lowGrowth, bpm, from, edges[1], from, null);
        Bars bars = bars(growth, lowGrowth, bpm, edges);
        double rounded = Math.round(bpm * 10) / 10.0;
        if (bars == null) return new Points(edges[0], edges[1], rounded, head, tail, List.of(), List.of(), level(), tonality);
        if (head != null) {
            double bar = nearestBar(bars, edges[0] + 10);
            Beat known = beat(growth, lowGrowth, bpm, edges[0], Math.min(edges[1], edges[0] + WINDOW_SECONDS), edges[0], bar);
            head = onBar(known == null ? head : known, bar, edges[0]);
        }
        if (tail != null) {
            double bar = nearestBar(bars, (from + edges[1]) / 2);
            Beat known = beat(growth, lowGrowth, bpm, from, edges[1], from, bar);
            tail = onBar(known == null ? tail : known, bar, from);
        }
        double length = edges[1] - edges[0];
        List<MixMoment> rises = changes(bars, edges[0] + 8, edges[0] + length * 0.45, 1);
        double heard = (rises.isEmpty() ? edges[0] : rises.get(0).at()) + SHORTEST_PART;
        List<MixMoment> falls = changes(bars, Math.max(heard, edges[0] + length * 0.4), edges[0] + length * 0.85, -1);
        return new Points(edges[0], edges[1], rounded, head, tail, rises, falls, level(), tonality);
    }

    // ── Where the music is ──

    private double[] edges() {
        int count = frames / BLOCK;
        double[] loud = new double[count];
        for (int i = 0; i < count; i++) {
            double total = 0;
            for (int j = 0; j < BLOCK; j++) total += energy[i * BLOCK + j];
            loud[i] = 10 * Math.log10(total / BLOCK + 1e-10);
        }
        double[] heard = Arrays.stream(loud).filter(value -> value > -60).sorted().toArray();
        if (heard.length == 0) return new double[] {0, seconds()};
        double usual = heard[heard.length / 2];
        int first = 0;
        while (loud[first] <= -60) first++;
        int last = count - 1;
        while (loud[last] <= -60) last--;

        // Very soft beginnings and long quiet endings are left out, but only up to a point: they are also music.
        double step = BLOCK / FPS;
        int start = first;
        while (start < last && loud[start] < usual - 20) start++;
        if ((start - first) * step > LONGEST_INTRO) start = first;
        int end = last;
        while (end > start && loud[end] < usual - 14) end--;
        end = Math.max(end, Math.max(last - (int) (LONGEST_OUTRO / step), (int) (count * 0.6)));
        return new double[] {start * step, Math.min(seconds(), (Math.min(end, last) + 1) * step)};
    }

    // ── Tempo ──

    /** How much the sound grows at each instant: drums and attacks stand out. */
    private float[] growth(float[] power) {
        float[] result = new float[frames];
        double before = 0;
        for (int i = 0; i < frames; i++) {
            double now = Math.log(1 + 1000.0 * power[i]);
            if (i > 0) result[i] = (float) Math.max(0, now - before);
            before = now;
        }
        return result;
    }

    private static void center(float[] values) {
        double total = 0;
        for (float value : values) total += value;
        float mean = (float) (total / Math.max(1, values.length));
        for (int i = 0; i < values.length; i++) values[i] -= mean;
    }

    private static float[] part(float[] values, double from, double to) {
        int start = Math.max(0, Math.min(values.length, (int) Math.round(from * FPS)));
        return Arrays.copyOfRange(values, start, Math.max(start, Math.min(values.length, (int) Math.round(to * FPS))));
    }

    private static double at(float[] values, double position) {
        int whole = (int) position;
        if (whole < 0 || whole + 1 >= values.length) return 0;
        return values[whole] + (values[whole + 1] - values[whole]) * (position - whole);
    }

    /** Likeness of the song with itself some frames later. */
    private static double likeness(float[] growth, double lag) {
        int whole = (int) lag;
        double rest = lag - whole;
        int end = growth.length - whole - 1;
        if (end <= 0) return 0;
        double total = 0;
        for (int i = 0; i < end; i++) total += growth[i] * (growth[i + whole] * (1 - rest) + growth[i + whole + 1] * rest);
        return total / end;
    }

    /** Beats per minute, or 0 when there is no clear pulse. */
    private static double tempo(float[] growth) {
        double own = likeness(growth, 0);
        if (growth.length < 6 * FPS || own < 1e-6) return 0;
        float[] table = new float[(int) Math.ceil(4 * 60 * FPS / SLOWEST) + 2];
        for (int lag = 0; lag < table.length; lag++) table[lag] = (float) likeness(growth, lag);
        double best = 0;
        double bestScore = 0;
        for (double bpm = SLOWEST; bpm <= FASTEST; bpm += 0.5) {
            double beat = 60 * FPS / bpm;
            double octaves = Math.log(bpm / 120) / Math.log(2);
            double score = (at(table, beat) + at(table, beat * 2) + 0.5 * at(table, beat * 3) + at(table, beat * 4)) / 3.5
                    * Math.exp(-0.9 * octaves * octaves);
            if (score > bestScore) { bestScore = score; best = bpm; }
        }
        return bestScore < own * 0.04 ? 0 : refine(growth, best, 1.5);
    }

    /** Many beats later a small error grows, so there the tempo can be read with decimals. */
    private static double refine(float[] growth, double bpm, double reach) {
        double own = likeness(growth, 0);
        double[][] rounds = {{8, reach, 0.1}, {32, 0.4, 0.02}};
        double best = bpm;
        for (double[] round : rounds) {
            double center = best;
            double bestScore = own * 0.03;
            for (double candidate = center - round[1]; candidate <= center + round[1]; candidate += round[2]) {
                double score = likeness(growth, round[0] * 60 * FPS / candidate);
                if (score > bestScore) { bestScore = score; best = candidate; }
            }
        }
        return best;
    }

    // ── Bars ──

    /**
     * Fits a regular pulse to a part of the song; null when it does not have one. When the second [known] of a beat is
     * given it looks only around it: by itself, a part could be counted from halfway between two beats.
     */
    private static Beat beat(float[] growth, float[] lowGrowth, double bpm, double from, double to, double after, Double known) {
        float[] here = part(growth, from, to);
        float[] lowHere = part(lowGrowth, from, to);
        if (here.length < 12 * FPS) return null;
        double local = refine(here, bpm, Math.min(3, bpm * 0.02));
        double beat = 60 * FPS / local;
        double phase = 0;
        double best = Double.NEGATIVE_INFINITY;
        double first = known == null ? 0 : ((known - from) * FPS - beat * 0.2) % beat;
        double last = known == null ? beat : first + beat * 0.4;
        for (double candidate = first; candidate < last; candidate += 0.5) {
            double score = comb(here, candidate, beat);
            if (score > best) { best = score; phase = candidate; }
        }
        double deviation = Math.sqrt(likeness(here, 0));
        if (best < deviation * 0.5) return null;

        // The bar is likely to start on the beat with the strongest kick.
        double barPhase = phase;
        double kick = Double.NEGATIVE_INFINITY;
        for (int i = 0; i < 4; i++) {
            double score = comb(lowHere, phase + i * beat, beat * 4);
            if (score > kick * 1.02 || i == 0) { kick = score; barPhase = phase + i * beat; }
        }
        double bar = Math.round(from * FPS) / FPS + barPhase / FPS;
        double length = 240 / local;
        while (bar - length >= after) bar -= length;
        return new Beat(Math.round(local * 100) / 100.0, Math.round(bar * 1000) / 1000.0);
    }

    /** Loudness of the louder half of the song. The bass counts less, as for the ear. */
    private double level() {
        double[] blocks = new double[frames / BLOCK];
        for (int i = 0; i < blocks.length; i++) {
            for (int j = i * BLOCK; j < (i + 1) * BLOCK; j++) blocks[i] += Math.max(0, energy[j] - 0.7 * bass[j]) / BLOCK;
        }
        Arrays.sort(blocks);
        double loud = Arrays.stream(blocks, blocks.length / 2, blocks.length).average().orElse(0);
        return Math.round(100 * Math.log10(loud + 1e-7)) / 10.0;
    }

    /** Seconds of every beat of the song, following small changes of tempo. */
    private double[] beats(float[] growth, double bpm, double start, double end) {
        double middle = 0;
        Beat pulse = null;
        // Breaks without drums are not a good place to begin counting.
        for (double place : new double[] {0.5, 0.35, 0.65, 0.25, 0.75, 0.15, 0.85}) {
            middle = start + (end - start) * place;
            pulse = pulse(growth, growth, bpm, middle, null);
            if (pulse != null) break;
        }
        if (pulse == null) return new double[0];
        double step = 60 / pulse.bpm();
        double anchor = pulse.bar() + Math.round((middle - pulse.bar()) / step) * step;
        int before = (int) Math.max(0, (anchor - start) / step);
        int after = (int) Math.max(0, (end - anchor) / step);
        double[] result = new double[before + after + 1];
        result[before] = anchor;
        for (int i = before + 1; i < result.length; i++) result[i] = near(growth, result[i - 1] + step, step);
        for (int i = before - 1; i >= 0; i--) result[i] = near(growth, result[i + 1] - step, step);
        return result;
    }

    private static double near(float[] growth, double expected, double step) {
        double best = 0;
        double place = 0;
        double reach = step * 0.08;
        for (double move = -reach; move <= reach; move += 1 / FPS) {
            double value = at(growth, (expected + move) * FPS) * (1 - 0.5 * Math.abs(move) / reach);
            if (value > best) { best = value; place = move; }
        }
        return expected + place * 0.15;
    }

    /** Which of every four beats is the first of the bar around a moment of the song. */
    private int firstOfBar(double[] beats, float[][] sound, float[] lowGrowth, double moment) {
        int here = 0;
        while (here < beats.length - 1 && beats[here] < moment) here++;
        // The whole song says it best, but some have a shorter bar somewhere.
        double[] all = evidence(beats, sound, lowGrowth, 0, beats.length);
        double[] around = evidence(beats, sound, lowGrowth, here - 64, here + 64);
        int best = 0;
        for (int i = 1; i < 4; i++) if (all[i] + around[i] > all[best] + around[best]) best = i;
        return best;
    }

    /** How much each of the four beats looks like the first: chords and parts of the song change on it. */
    private double[] evidence(double[] beats, float[][] sound, float[] lowGrowth, int from, int to) {
        double[] total = new double[4];
        for (int clue = 0; clue < 6; clue++) {
            double[] score = new double[4];
            double whole = 0;
            for (int i = Math.max(from, 8); i < Math.min(to, beats.length - 9); i++) {
                double value = switch (clue) {
                    case 3 -> Math.pow(distance(sound, i, 8), 2);
                    case 4 -> peak(lowGrowth, beats[i]);
                    case 5 -> Math.pow(loudness(beats[i], beats[i + 8]) - loudness(beats[i - 8], beats[i]), 2);
                    default -> distance(sound, i, 1 << clue);
                };
                score[i % 4] += value;
                whole += value;
            }
            for (int i = 0; i < 4; i++) total[i] += (clue == 4 ? KICK : 1) * score[i] / (whole + 1e-9);
        }
        return total;
    }

    private static double peak(float[] values, double time) {
        double best = 0;
        for (int i = -4; i <= 4; i++) best = Math.max(best, at(values, time * FPS + i));
        return best;
    }

    private float[] notes(double from, double to) {
        float[] result = new float[NOTES];
        double start = Math.max(0, from * FPS / PICTURE);
        int complete = frames / PICTURE;
        double end = Math.min(complete, to * FPS / PICTURE);
        for (int i = (int) start; i < end; i++) {
            // The pictures at both ends only belong in part to these seconds.
            float share = (float) ((Math.min(end, i + 1.0) - Math.max(start, i)) / (end - start));
            for (int n = 0; n < NOTES; n++) result[n] += pictures[i][n] * share;
        }
        float mean = 0;
        for (float value : result) mean += value / NOTES;
        for (int n = 0; n < NOTES; n++) result[n] -= mean;
        return result;
    }

    /** How different the notes of some beats are from the ones just before. */
    private static double distance(float[][] sound, int beat, int beats) {
        double total = 0;
        for (int n = 0; n < NOTES; n++) {
            double difference = 0;
            for (int i = 0; i < beats; i++) difference += (sound[beat + i][n] - sound[beat - 1 - i][n]) / beats;
            total += difference * difference;
        }
        return Math.sqrt(total);
    }

    // ── Parts of the song ──

    /** Loudness between two seconds, where the bass counts as much as the whole. */
    private double loudness(double from, double to) {
        int start = Math.max(0, (int) Math.round(from * FPS));
        int end = Math.min(frames, (int) Math.round(to * FPS));
        double all = 0;
        double deep = 0;
        for (int i = start; i < end; i++) { all += energy[i]; deep += bass[i]; }
        int count = Math.max(1, end - start);
        return 10 * Math.log10(all / count + 1e-7) + 10 * Math.log10(deep / count + 1e-7);
    }

    /** The bars between two seconds where the song grows the most ([sign] 1) or falls the most (-1). */
    private List<MixMoment> changes(Bars bars, double from, double to, int sign) {
        record Change(int beat, double score, double difference) {}
        double beat = 60 / bars.bpm();
        double usual = loudness(0, seconds());
        double[] beats = bars.beats();
        List<Change> all = new ArrayList<>();
        for (int i = 0; i < beats.length; i++) {
            if (beats[i] < from || beats[i] > to) continue;
            double before = loudness(beats[i] - 16 * beat, beats[i]);
            double after = loudness(beats[i], beats[i] + 16 * beat);
            double difference = sign * (after - before);
            // Between two changes alike, the one next to the strongest part of the song.
            double score = difference + 0.5 * ((sign > 0 ? after : before) - usual);
            if (difference >= CLEAR_CHANGE) all.add(new Change(i, score, difference));
        }
        all.sort(Comparator.comparingDouble(Change::score).reversed());
        List<Change> best = new ArrayList<>();
        List<MixMoment> moments = new ArrayList<>();
        for (Change change : all) {
            if (moments.size() == MOMENTS) break;
            if (best.stream().anyMatch(other -> Math.abs(other.beat() - change.beat()) < APART)) continue;
            best.add(change);
            Beat exact = exact(bars, phrase(bars, change.beat()));
            if (exact == null) continue;
            moments.add(new MixMoment(exact.bpm(), exact.bar(), Math.round(change.score() * 10) / 10.0,
                    text(chroma(exact.bar() - 16 * beat, exact.bar() + 16 * beat))));
        }
        return moments;
    }

    /** The bar near a beat in which a phrase starts: music is made of groups of four bars, and cutting one sounds wrong. */
    private double phrase(Bars bars, int beat) {
        double[] beats = bars.beats();
        int first = firstOfBar(beats, bars.sound(), bars.lowGrowth(), beats[beat]);
        double[] all = phrases(bars, first, 0, beats.length);
        double[] around = phrases(bars, first, beat - 128, beat + 128);
        double best = Double.NEGATIVE_INFINITY;
        double place = beats[beat];
        for (int i = first; i < beats.length; i += 4) {
            int away = Math.abs(i - beat);
            if (away > 8) continue;
            double score = all[i / 4 % 4] + around[i / 4 % 4] - WANDER * away / 4.0;
            if (score > best) { best = score; place = beats[i]; }
        }
        return place;
    }

    /** How much each of the four bars of a phrase looks like the first: the parts of the song change on it. */
    private double[] phrases(Bars bars, int first, int from, int to) {
        double[] beats = bars.beats();
        double[] total = new double[4];
        for (int clue = 0; clue < 3; clue++) {
            double[] score = new double[4];
            double whole = 0;
            for (int i = first; i < Math.min(to, beats.length - 17); i += 4) {
                if (i < Math.max(from, 16)) continue;
                double value = switch (clue) {
                    case 0 -> Math.pow(loudness(beats[i], beats[i + 16]) - loudness(beats[i - 16], beats[i]), 2);
                    case 1 -> Math.pow(loudness(beats[i], beats[i + 4]) - loudness(beats[i - 4], beats[i]), 2);
                    default -> Math.pow(distance(bars.sound(), i, 16), 2);
                };
                score[i / 4 % 4] += value;
                whole += value;
            }
            for (int i = 0; i < 4; i++) total[i] += score[i] / (whole + 1e-9);
        }
        return total;
    }

    // ── Harmony ──

    /** How much each note stands out between two seconds, from C to B. */
    private double[] chroma(double from, double to) {
        double[] result = new double[12];
        int end = Math.min(frames / PICTURE, (int) (to * FPS / PICTURE));
        for (int i = Math.max(0, (int) (from * FPS / PICTURE)); i < end; i++) {
            for (int n = LOWEST; n < NOTES; n++) {
                // Drums are in all the notes at once: only what rises above its neighbours is a note.
                double around = 0;
                int count = 0;
                for (int j = Math.max(0, n - 3); j <= Math.min(NOTES - 1, n + 3); j++) if (j != n) { around += pictures[i][j]; count++; }
                result[(n + 9) % 12] += Math.max(0, pictures[i][n] - around / count);
            }
        }
        return result;
    }

    private static String text(double[] chroma) {
        double most = Math.max(1e-9, Arrays.stream(chroma).max().orElse(0));
        StringBuilder text = new StringBuilder();
        for (double value : chroma) text.append(Math.round(9 * value / most));
        return text.toString();
    }

    /** The scale whose usual notes are most like the ones of the song. */
    private static int tonality(double[] chroma) {
        int best = -1;
        double bestScore = 0.4;
        for (int key = 0; key < 24; key++) {
            double[] usual = new double[12];
            for (int i = 0; i < 12; i++) usual[(i + key) % 12] = (key < 12 ? MAJOR : MINOR)[i];
            double score = correlation(chroma, usual);
            if (score > bestScore) { bestScore = score; best = key; }
        }
        return best;
    }

    private static double correlation(double[] a, double[] b) {
        double meanA = Arrays.stream(a).average().orElse(0);
        double meanB = Arrays.stream(b).average().orElse(0);
        double both = 0;
        double ownA = 1e-12;
        double ownB = 1e-12;
        for (int i = 0; i < a.length; i++) {
            both += (a[i] - meanA) * (b[i] - meanB);
            ownA += (a[i] - meanA) * (a[i] - meanA);
            ownB += (b[i] - meanB) * (b[i] - meanB);
        }
        return both / Math.sqrt(ownA * ownB);
    }

    /** Beats of the song and the notes heard in each one. */
    private record Bars(double bpm, double[] beats, float[][] sound, float[] growth, float[] lowGrowth) {}

    private Bars bars(float[] growth, float[] lowGrowth, double bpm, double[] edges) {
        double[] beats = beats(growth, bpm, edges[0], edges[1]);
        if (beats.length < 32) return null;
        float[][] sound = new float[beats.length][];
        for (int i = 0; i < beats.length; i++) sound[i] = notes(beats[i], beats[i] + 60 / bpm);
        return new Bars(bpm, beats, sound, growth, lowGrowth);
    }

    private double nearestBar(Bars bars, double moment) {
        double[] beats = bars.beats();
        double best = beats[0];
        for (int i = firstOfBar(beats, bars.sound(), bars.lowGrowth(), moment); i < beats.length; i += 4) {
            if (Math.abs(beats[i] - moment) < Math.abs(best - moment)) best = beats[i];
        }
        return best;
    }

    private Beat pulse(float[] growth, float[] lowGrowth, double bpm, double moment, Double known) {
        double from = Math.max(0, moment - WINDOW_SECONDS / 2);
        return beat(growth, lowGrowth, bpm, from, Math.min(seconds(), from + WINDOW_SECONDS), from, known);
    }

    /** The same moment moved to where the drums around it say exactly. */
    private Beat exact(Bars bars, double moment) {
        Beat pulse = pulse(bars.growth(), bars.lowGrowth(), bars.bpm(), moment, moment);
        if (pulse == null) return null;
        double step = 60 / pulse.bpm();
        return new Beat(pulse.bpm(), Math.round((pulse.bar() + Math.round((moment - pulse.bar()) / step) * step) * 1000) / 1000.0);
    }

    /** The pulse of a part of the song, counted from the first beat of one of its bars. */
    private static Beat onBar(Beat part, double bar, double after) {
        double step = 60 / part.bpm();
        double length = 4 * step;
        double first = part.bar() + Math.round((bar - part.bar()) / step) * step;
        first += Math.ceil((after - first) / length - 1e-6) * length;
        return new Beat(part.bpm(), Math.round(first * 1000) / 1000.0);
    }

    private static double comb(float[] values, double phase, double period) {
        double total = 0;
        int count = 0;
        for (double position = phase; position < values.length - 2; position += period, count++) {
            total += Math.max(at(values, position), Math.max(at(values, position - 1), at(values, position + 1)));
        }
        return count == 0 ? 0 : total / count;
    }
}
