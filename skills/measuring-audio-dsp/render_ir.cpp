// Offline render harness. ADAPT THIS: replace AcousticEngine/EngineConfig with your
// own DSP type and parameters. The shape is what matters -- construct the engine,
// feed a known excitation (an impulse here), dump raw interleaved f32, and print the
// engine's OWN diagnostics alongside, since internal clamps and guard trips explain
// anomalies the audio alone cannot.
#include "acoustic/AcousticEngine.h"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cmath>
#include <string>
#include <vector>

int main (int argc, char** argv)
{
    const float roomSize  = argc > 1 ? std::atof (argv[1]) : 5.0f;
    const float decay     = argc > 2 ? std::atof (argv[2]) : 0.6f;
    const float hfDamping = argc > 3 ? std::atof (argv[3]) : 0.3f;
    const char* outPath   = argc > 4 ? argv[4] : nullptr;

    // Mirrors PluginProcessor::configFor exactly (see its comments for why sigma1's
    // mapping was corrected 2026-08-03 to avoid the leapfrog scheme's critical-
    // damping point).
    EngineConfig cfg;
    cfg.gridDim        = 128;
    cfg.speedOfSound   = 343.0f;
    cfg.roomSizeMetres = roomSize;
    cfg.sigma1         = 0.0018f * std::pow (10.0f, -1.155f * decay);
    cfg.sigma2         = 0.004f * hfDamping;
    cfg.wallAlpha      = 0.80f + 0.19f * decay;
    cfg.maxOversample  = 8;

    AcousticEngine engine;
    engine.prepare (44100.0, cfg);

    const int numSamples = 44100 * 3;
    std::vector<float> interleaved (size_t (numSamples) * 2);

    int   trips     = 0;
    float peak      = 0.0f;
    bool  allFinite = true;

    for (int i = 0; i < numSamples; ++i)
    {
        const float in = (i == 0) ? 1.0f : 0.0f;
        const auto t = engine.processSample (in);

        if (! std::isfinite (t.left) || ! std::isfinite (t.right)) allFinite = false;
        peak = std::max (peak, std::max (std::abs (t.left), std::abs (t.right)));

        interleaved[size_t (i) * 2 + 0] = t.left;
        interleaved[size_t (i) * 2 + 1] = t.right;

        if (engine.consumeTripFlag()) ++trips;
    }

    // Diagnostics to stdout, audio to file.
    printf ("room=%.2f decay=%.2f hf=%.2f | oversample=%d actualRoom=%.3f courant=%.6f "
            "| trips=%d peak=%.6g finite=%s\n",
            roomSize, decay, hfDamping,
            engine.oversampleFactor(), engine.actualRoomSize(), engine.courant(),
            trips, peak, allFinite ? "yes" : "NO");

    if (outPath != nullptr)
    {
        FILE* f = fopen (outPath, "wb");
        if (f != nullptr)
        {
            fwrite (interleaved.data(), sizeof (float), interleaved.size(), f);
            fclose (f);
        }
    }
    return 0;
}
