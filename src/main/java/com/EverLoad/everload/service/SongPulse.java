package com.everload.everload.service;

import java.util.Arrays;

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

    /** Tempo of a part of the song and the second in which one of its bars starts. */
    record Beat(double bpm, double bar) {}
    /**
     * [head] and [tail] are null when that part has no clear pulse. [rise] is where the song gets going and [fall]
     * where a strong part ends, to go from song to song without hearing them whole; null when nothing stands out.
     */
    record Points(double start, double end, double bpm, Beat head, Beat tail, Beat rise, Beat fall) {}

    private float[] energy = new float[32_768];
    private float[] bass = new float[32_768];
    private int frames;
    private int inFrame;
    private double low;
    private double sum;
    private double lowSum;

    void add(double sample) {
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
        sum = 0;
        lowSum = 0;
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
        if (bpm == 0) return new Points(edges[0], edges[1], 0, null, null, null, null);
        Beat head = beat(growth, lowGrowth, bpm, edges[0], Math.min(edges[1], edges[0] + WINDOW_SECONDS), edges[0]);
        double from = Math.max(edges[0], edges[1] - WINDOW_SECONDS);
        Beat tail = beat(growth, lowGrowth, bpm, from, edges[1], from);
        double length = edges[1] - edges[0];
        Beat rise = change(growth, lowGrowth, bpm, edges[0] + 8, edges[0] + length * 0.45, 1);
        double heard = (rise == null ? edges[0] : rise.bar()) + SHORTEST_PART;
        Beat fall = change(growth, lowGrowth, bpm, Math.max(heard, edges[0] + length * 0.4), edges[0] + length * 0.85, -1);
        return new Points(edges[0], edges[1], Math.round(bpm * 10) / 10.0, head, tail, rise, fall);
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

    /** Fits a regular pulse to a part of the song; null when it does not have one. */
    private static Beat beat(float[] growth, float[] lowGrowth, double bpm, double from, double to, double after) {
        float[] here = part(growth, from, to);
        float[] lowHere = part(lowGrowth, from, to);
        if (here.length < 12 * FPS) return null;
        double local = refine(here, bpm, Math.min(3, bpm * 0.02));
        double beat = 60 * FPS / local;
        double phase = 0;
        double best = Double.NEGATIVE_INFINITY;
        for (double candidate = 0; candidate < beat; candidate += 0.5) {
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
        double bar = from + barPhase / FPS;
        double length = 240 / local;
        while (bar - length >= after) bar -= length;
        return new Beat(Math.round(local * 100) / 100.0, Math.round(bar * 1000) / 1000.0);
    }

    // ── Parts of the song ──

    /** Loudness between two seconds, where the bass counts as much as the whole. */
    private double loudness(double from, double to) {
        int start = Math.max(0, (int) Math.round(from * FPS));
        int end = Math.min(frames, (int) Math.round(to * FPS));
        double all = 0;
        double low = 0;
        for (int i = start; i < end; i++) { all += energy[i]; low += bass[i]; }
        int count = Math.max(1, end - start);
        return 10 * Math.log10(all / count + 1e-7) + 10 * Math.log10(low / count + 1e-7);
    }

    /** The beat between two seconds where the song grows the most ([sign] 1) or falls the most (-1). */
    private Beat change(float[] growth, float[] lowGrowth, double bpm, double from, double to, int sign) {
        double beat = 60 / bpm;
        double usual = loudness(0, seconds());
        double best = Double.NEGATIVE_INFINITY;
        double place = 0;
        for (double time = from; time <= to; time += beat) {
            double before = loudness(time - 16 * beat, time);
            double after = loudness(time, time + 16 * beat);
            double difference = sign * (after - before);
            // Between two changes alike, the one next to the strongest part of the song.
            double score = difference + 0.5 * ((sign > 0 ? after : before) - usual);
            if (difference >= CLEAR_CHANGE && score > best) { best = score; place = time; }
        }
        if (best == Double.NEGATIVE_INFINITY) return null;
        double around = Math.max(0, place - WINDOW_SECONDS / 2);
        Beat pulse = beat(growth, lowGrowth, bpm, around, Math.min(seconds(), around + WINDOW_SECONDS), around);
        if (pulse == null) return null;
        double step = 60 / pulse.bpm();
        double first = pulse.bar() + Math.ceil((place - 4 * beat - pulse.bar()) / step) * step;
        double exact = first;
        best = Double.NEGATIVE_INFINITY;
        for (double time = first; time <= place + 4 * beat; time += step) {
            double difference = sign * (loudness(time, time + 4 * step) - loudness(time - 4 * step, time));
            if (difference > best) { best = difference; exact = time; }
        }
        return new Beat(pulse.bpm(), Math.round(exact * 1000) / 1000.0);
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
