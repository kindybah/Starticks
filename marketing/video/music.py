"""Original music beds for the Starticks promo videos (40 s, 120 BPM). Synthesised from scratch with numpy,
so there is no licensing to clear. Usage: python3 music.py <out_dir>"""
import sys, wave
import numpy as np

SR = 44100
BPM = 120
BEAT = 60 / BPM
DUR = 40.0
N = int(SR * DUR)
rng = np.random.default_rng(7)


def note(n):  # MIDI → Hz
    return 440.0 * 2 ** ((n - 69) / 12)


def lowpass(x, cutoff):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= 1 / np.sqrt(1 + (f / cutoff) ** 4)
    return np.fft.irfft(X, len(x))


def highpass(x, cutoff):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= 1 / np.sqrt(1 + (cutoff / np.maximum(f, 1e-3)) ** 4)
    return np.fft.irfft(X, len(x))


def place(buf, sig, t, gain=1.0):
    i = int(t * SR)
    if i >= len(buf):
        return
    j = min(len(buf), i + len(sig))
    buf[i:j] += sig[: j - i] * gain


def env(n, a=0.005, d=0.2):
    t = np.arange(n) / SR
    e = np.minimum(1, t / a) * np.exp(-t / d)
    return e


def saw(freq, n, detune=(0.0,)):
    t = np.arange(n) / SR
    out = np.zeros(n)
    for d in detune:
        f = freq * (1 + d)
        out += 2 * ((t * f + rng.random()) % 1) - 1
    return out / len(detune)


def kick():
    n = int(0.35 * SR)
    t = np.arange(n) / SR
    f = 48 + 110 * np.exp(-t * 28)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9)


def clap():
    n = int(0.25 * SR)
    s = highpass(rng.standard_normal(n), 900) * env(n, 0.002, 0.07)
    return lowpass(s, 6000)


def hat(open_=False):
    n = int((0.18 if open_ else 0.06) * SR)
    return highpass(rng.standard_normal(n), 7000) * env(n, 0.001, 0.05 if open_ else 0.015)


def build(chords, roots, arp_from, drop, end_hit, mood):
    mix = {k: np.zeros(N) for k in ['drums', 'bass', 'pad', 'arp', 'fx']}
    bars = int(DUR / (4 * BEAT))
    for bar in range(bars):
        t0 = bar * 4 * BEAT
        ch = chords[bar % len(chords)]
        root = roots[bar % len(roots)]
        # pad: whole bar chord
        n = int(4 * BEAT * SR)
        pad = sum(saw(note(m), n, (-0.004, 0.0, 0.005)) for m in ch) / len(ch)
        pad *= np.minimum(1, np.arange(n) / (0.25 * SR)) * np.minimum(1, (n - np.arange(n)) / (0.1 * SR))
        place(mix['pad'], pad, t0, 0.22)
        if t0 >= drop and t0 < end_hit:
            for b in range(4):
                tb = t0 + b * BEAT
                place(mix['drums'], kick(), tb, 0.95)
                place(mix['drums'], hat(), tb + BEAT / 2, 0.22)
                if b in (1, 3):
                    place(mix['drums'], clap(), tb, 0.38 if mood == 'party' else 0.26)
                # off-beat bass
                bn = int(BEAT / 2 * SR * 0.9)
                bs = saw(note(root), bn) * env(bn, 0.003, 0.18)
                place(mix['bass'], bs, tb + BEAT / 2, 0.55)
            if t0 >= arp_from:
                tones = sorted(ch)[:3] + [sorted(ch)[0] + 12]
                for s in range(16):
                    an = int(BEAT / 4 * SR)
                    m = tones[[0, 1, 2, 3, 2, 1, 2, 3][s % 8]] + 12
                    a = saw(note(m), an, (0.0, 0.003)) * env(an, 0.002, 0.07)
                    place(mix['arp'], a, t0 + s * BEAT / 4, 0.2)
        elif t0 < drop:
            # intro: soft heartbeat kick on 1 and riser into the drop
            place(mix['drums'], kick(), t0, 0.45)
    # riser before the drop
    rn = int(drop * SR)
    if rn:
        r = highpass(rng.standard_normal(rn), 2500) * np.linspace(0, 1, rn) ** 2
        place(mix['fx'], r, 0, 0.18)
    # end hit + tail
    hn = int(3.5 * SR)
    hn = int(3.5 * SR)
    crash = highpass(rng.standard_normal(hn), 3000) * env(hn, 0.002, 0.7)
    place(mix['fx'], crash, end_hit, 0.22)
    place(mix['drums'], kick(), end_hit, 1.0)
    chord_tail = sum(saw(note(m), hn, (-0.004, 0.005)) for m in chords[0]) / len(chords[0]) * env(hn, 0.01, 1.2)
    place(mix['pad'], chord_tail, end_hit, 0.35)

    mix['pad'] = lowpass(mix['pad'], 1800 if mood == 'party' else 1400)
    mix['bass'] = lowpass(mix['bass'], 420)
    mix['arp'] = lowpass(mix['arp'], 4200)
    out = mix['drums'] + mix['bass'] + mix['pad'] + mix['arp'] + mix['fx']
    # gentle sidechain pump on non-drum parts (duck on each beat after the drop)
    t = np.arange(N) / SR
    duck = 1 - 0.35 * np.exp(-((t % BEAT) / 0.09)) * (t >= drop) * (t < end_hit)
    out = mix['drums'] + (mix['bass'] + mix['pad'] + mix['arp']) * duck + mix['fx']
    # fades + normalise
    fi, fo = int(0.3 * SR), int(1.2 * SR)
    out[:fi] *= np.linspace(0, 1, fi)
    out[-fo:] *= np.linspace(1, 0, fo)
    out = np.tanh(out / np.max(np.abs(out)) * 1.4) * 0.85
    return np.stack([out, out], axis=1)


def write(path, data):
    pcm = (np.clip(data, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


if __name__ == '__main__':
    out = sys.argv[1]
    # Attendee: upbeat house in A minor (Am F C G), drop at 4 s, arp from 8 s, final hit at 36 s.
    write(f'{out}/music-attendee.wav', build([[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], [33, 29, 36, 31], 8, 4, 36, 'party'))
    # Organizer: confident, uplifting in D (D Bm G A), drop at 4 s, arp from 12 s, final hit at 36 s.
    write(f'{out}/music-organizer.wav', build([[50, 54, 57], [47, 50, 54], [43, 47, 50], [45, 49, 52]], [38, 35, 31, 33], 12, 4, 36, 'pro'))
    print('ok')
