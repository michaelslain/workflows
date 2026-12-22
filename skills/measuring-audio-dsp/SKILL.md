---
name: measuring-audio-dsp
description: Use when working on audio DSP — reverb, filters, delays, synthesis, distortion — and a change needs verifying, a reported audio problem needs diagnosing, or a report like "sounds strange", "grainy", "wrong", "lo-fi" needs turning into a specific defect. Also use before asking a human to listen to anything.
---

# Measuring Audio DSP

## Overview

Audio bugs hide from unit tests. A reverb can pass every correctness test — no NaN, no
divergence, energy decays — and still sound broken, because "sounds broken" lives in
RT60, spectral balance, and gain staging, none of which a typical test suite touches.

**Core principle: render the DSP to samples offline, then compute acoustic metrics.
Do that before asking a human to listen.**

A human's ears are the final authority on taste. They should not be your first
instrument for detecting defects.

## When to Use

- Verifying any DSP change did what you intended
- Turning a vague report ("sounds strange", "grainy", "thin", "the knob feels weird")
  into a specific, located defect
- Before asking a human to listen — measure what is measurable first
- Regression-testing DSP behaviour that unit tests cannot express

**Not for:** pure taste calls ("is this musical?", "does this fit the mix?"). Those
genuinely need ears.

## The Trap This Prevents

Given a report of graininess, it is natural to profile the hot loop and conclude
"CPU overrun causes dropouts." That is measuring what you know how to measure rather
than what the domain requires. **Performance metrics are not acoustic metrics.**
Always render audio and analyse its content, even when a performance explanation
looks plausible — both can be true, and only one is usually the reported problem.

## Design Prerequisite

**Keep the DSP layer free of framework dependencies.** Code with no JUCE/VST/host
dependency can be linked directly by a harness — no plugin host, no DAW, no audio
device. This is what makes everything below cheap. Enforce it early; retrofitting hurts.

## Always Test With Program Material, Not Just an Impulse

**An impulse response characterises the system. It does not tell you how the effect
behaves in use.** Anything with memory — reverb, delay, compression, saturation —
accumulates energy from sustained input, so its peak under real material can be
enormously higher than its impulse peak. Gain staging and clipping are invisible to an
impulse test.

Measured on a reverb whose impulse response looked perfectly safe:

| Excitation | Peak | Headroom |
|---|---|---|
| Impulse | 0.25 | +11.9 dB — looks fine |
| Full-scale noise | **7.00** | **−16.9 dB — clips hard** |
| Transient train ("drum hits") | 0.81 | +1.8 dB — on the edge |

A **29 dB** discrepancy between what the impulse test reported and what actually
happened. A human heard it immediately; the harness could not see it at all.

**Render at least these three, every time:**
1. **Impulse** — for RT60, modal structure, spectral shape
2. **Full-scale sustained noise** — for worst-case peak and clipping
3. **Transient train** (short bursts with silence between) — realistic program dynamics

Report **headroom** (`20·log10(1/peak)`) alongside every other metric. Negative is a
defect regardless of how good the impulse metrics look.

Corollary: **calibrate any auto-gain or normalisation against sustained excitation**,
never against an impulse. Normalising on an impulse sets the level using the one signal
that under-represents accumulation.

## Quick Reference

| Metric | Computed how | Reveals |
|---|---|---|
| **RT60** | Schroeder backward integration: reverse-cumsum the squared IR, fit a line over −5 to −35 dB, extrapolate to −60 | Tail length. Must vary monotonically with a decay control. |
| **RMS / peak** | Direct | Gain staging. Should stay ~constant as character controls move. |
| **Spectral centroid** | Magnitude-weighted mean frequency of the FFT | Brightness |
| **HF energy ratio** | Fraction of spectral energy above ~5 kHz | Aliasing, grid dispersion, graininess |
| **Modal peaks** | Local maxima of the magnitude spectrum, sorted | Resonances. Should track physical parameters predictably. |
| **Spectrogram** | Hand-rolled STFT → PNG | Look at it. Time-frequency structure is obvious visually and hard to see numerically. |

## Implementation

Two pieces. A renderer in the DSP's own language, and an analyser in Python.
See `render_ir.cpp` and `analyse_ir.py` in this skill directory — they are working
code, not templates. Adapt the engine-specific parts and keep the analysis intact.

Dependencies are **numpy and Pillow only**. The STFT and colour mapping are
hand-rolled; no audio or plotting libraries are needed.

```bash
c++ -std=c++20 -O3 -DNDEBUG -I src render_ir.cpp src/dsp/*.cpp -o /tmp/render
/tmp/render <params...> /tmp/ir.f32
python3 analyse_ir.py /tmp/ir.f32
```

The renderer should also print the engine's **own** diagnostics — internal clamps,
guard trips, adjusted parameter values. Those explain anomalies the audio alone
cannot.

## Common Mistakes

| Mistake | Reality |
|---|---|
| **Using `Σ(sample²)` as "energy"** | For a wave/state simulation that is only the *potential* term. Energy trades between potential and kinetic twice per cycle, so it oscillates even with zero damping. Use kinetic + potential, or window-average over many periods. |
| **Measuring a Debug build** | Optimised builds can be 30×+ faster. Debug timings are fiction, and a Debug plugin drops out regardless of whether the DSP is correct. Always `-O3` for anything measured or listened to. |
| **Profiling CPU and calling it audio analysis** | See The Trap above. |
| **Trusting a single render** | Vary seeds, tap positions, and parameter values. Cross-check one metric two ways (e.g. RT60 from a single tap vs from total field energy) to rule out position artefacts. |
| **Asking a human before measuring** | Wastes their attention on defects you could have found, and their vocabulary is lay ("bit rate" may mean stuttering, or aliasing, or graininess). Measure first, then ask about taste. |
| **Measuring only an impulse response** | See above — a 29 dB blind spot in a real case. An IR cannot show clipping, gain staging, or any behaviour that depends on accumulated energy. |
| **Treating a measured constant as universal** | A stability threshold measured at one operating point is not a constant. In one case a σ₂ ceiling measured at a single Courant number was 113× too large near the CFL limit, silently removing the protection it existed to provide. **Record the conditions of a measurement next to its value, and re-measure when the regime changes.** |
| **Assuming level changes are character changes** | A control that changes loudness by tens of dB will be described as changing everything. Check RMS across the parameter range before believing any subjective report about tone. |

## Turn Findings Into Tests

Metrics that caught a defect belong in the test suite, not just in a report.
Good invariants:

- RT60 increases monotonically with the decay control
- RMS stays within ±3 dB across a control's full range
- Modal frequencies scale as expected with a size parameter
- No internal guard trips anywhere in the parameter space

`tools/` (or equivalent) is the right home for the exploratory harness;
`tests/` is where the invariants it discovered live.

## Real-World Impact

A wave-simulation reverb passed 27 unit tests; a human found two defects by ear in two
minutes. This harness located both: 8.3% of energy above 5 kHz at 0.5 m versus 0.0% at
5 m (graininess = numerical dispersion), and peak output varying 120× across a decay
knob (the control changed loudness, not tail length). Two agents without this skill
each spent ~100k tokens rebuilding equivalent tooling.
