# Parameter registry

ABI index, public name, physical unit and range. Normalized controls run from 0 to 1. An empty unit cell marks a dimensionless value. Defaults shown are the initial Luminous Hall program.

| ID | Name | Control | Range | Initial | Unit |
|---:|---|---|---:|---:|---|
| 0 | `preset` | Preset | 0 to 66 | 50 |  |
| 1 | `mode` | Mode | 0 to 11 | 3 |  |
| 2 | `decay` | Decay | 0.1 to 30 | 3.8 | s |
| 3 | `preDelay` | Pre-delay | 0 to 500 | 23 | ms |
| 4 | `preBeats` | Synced pre-delay | 0 to 1 | 0 | beats |
| 5 | `size` | Size | 0.6 to 2.5 | 1.08 | × |
| 6 | `diffusion` | Diffusion | 0 to 1 | 0.78 |  |
| 7 | `lowRatio` | Bass decay | 0.125 to 4 | 0.7 | × |
| 8 | `highRatio` | Treble decay | 0.125 to 4 | 0.86 | × |
| 9 | `lowHz` | Bass transition | 40 to 1400 | 240 | Hz |
| 10 | `highHz` | Treble transition | 2000 to 12000 | 4200 | Hz |
| 11 | `modRate` | Mod rate | 0 to 1.2 | 0.38 | Hz |
| 12 | `modDepth` | Mod depth | 0 to 2 | 0.04 | ms |
| 13 | `lowCut` | Wet low cut | 20 to 1800 | 130 | Hz |
| 14 | `highCut` | Wet high cut | 2000 to 20000 | 15000 | Hz |
| 15 | `early` | Early level | 0 to 1 | 0.15 |  |
| 16 | `width` | Width | 0 to 2.5 | 1.26 | × |
| 17 | `bloom` | Bloom | 0 to 150 | 30 | ms |
| 18 | `drive` | Drive | 0 to 12 | 0 | dB |
| 19 | `bits` | Input quantization | 0 to 20 | 0 | bit |
| 20 | `duck` | Ducking | 0 to 12 | 2.64 | dB |
| 21 | `duckBeats` | Duck release | 0.125 to 2 | 0.5 | beats |
| 22 | `gateAttack` | Gate attack | 1 to 200 | 3 | ms |
| 23 | `gateHold` | Gate hold | 0 to 600 | 180 | ms |
| 24 | `gateRelease` | Gate release | 5 to 400 | 70 | ms |
| 25 | `gateThreshold` | Gate threshold | -60 to -12 | -36 | dB |
| 26 | `captureMs` | Freeze window | 500 to 3000 | 1400 | ms |
| 27 | `seed` | Seed | 1 to 1e+06 | 8263 |  |
| 28 | `wet` | Wet | 0 to 1 | 0.55 |  |
| 29 | `tempo` | Tempo | 30 to 300 | 138 | bpm |
| 30 | `freeze` | Freeze | 0 to 1 | 0 |  |
| 31 | `distance` | Distance | 0 to 1 | 0.41 |  |
| 32 | `brightness` | Brightness | -9 to 9 | 3.5 | dB |
| 33 | `clarity` | Clarity | 0 to 1 | 0.82 |  |
| 34 | `spaceX` | Space X | 0 to 1 | 0.39 |  |
| 35 | `spaceY` | Space Y | 0 to 1 | 0.38 |  |
| 36 | `midHz` | Mid decay frequency | 180 to 6000 | 1000 | Hz |
| 37 | `midRatio` | Mid decay | 0.125 to 4 | 1 | × |
| 38 | `eqLowHz` | Low shelf | 30 to 1500 | 220 | Hz |
| 39 | `eqLowDb` | Low gain | -12 to 12 | -2.8 | dB |
| 40 | `eqMidHz` | Bell frequency | 100 to 14000 | 780 | Hz |
| 41 | `eqMidDb` | Bell gain | -12 to 12 | 4.3 | dB |
| 42 | `eqMidQ` | Bell Q | 0.25 to 8 | 1.45 |  |
| 43 | `eqHighHz` | High shelf | 1500 to 18000 | 5200 | Hz |
| 44 | `eqHighDb` | High gain | -12 to 12 | -2 | dB |
| 45 | `inputGain` | Input gain | -24 to 12 | 0 | dB |
| 46 | `outputGain` | Output gain | -24 to 12 | 0 | dB |
| 47 | `bypass` | Bypass | 0 to 1 | 0 |  |
| 48 | `preLowHz` | Pre low shelf | 30 to 1500 | 220 | Hz |
| 49 | `preLowDb` | Pre low gain | -12 to 12 | 0 | dB |
| 50 | `preMidHz` | Pre bell frequency | 100 to 14000 | 1000 | Hz |
| 51 | `preMidDb` | Pre bell gain | -12 to 12 | 0 | dB |
| 52 | `preMidQ` | Pre bell Q | 0.25 to 8 | 0.85 |  |
| 53 | `preHighHz` | Pre high shelf | 1500 to 18000 | 5200 | Hz |
| 54 | `preHighDb` | Pre high gain | -12 to 12 | 0 | dB |
| 55 | `shimmer` | Shimmer | 0 to 1 | 0.5 |  |
| 56 | `gainMatch` | Gain compensation | 0 to 1 | 1 |  |

Seed, mode, program, bit depth, freeze, bypass and Gain compensation are discrete. Bit depth zero runs the vintage input without quantization. Positive synced predelay in beats overrides milliseconds. Gate controls affect Nonlinear / Gated. Drive and bit depth affect Vintage Plate. Shimmer affects Shimmer Hall only: from 0 to 1 it hands the four shifted feedback paths to their octave shifters one after another. In Velvet Hall, Mod rate and Mod depth turn the feedback matrix instead of modulating delay lines: its three rotation angles move at ten times Mod rate (times 1, 1.37 and 1.79), and Mod depth's 0 to 2 ms spans 0 to 0.6 rad around 45 degrees. All live filter cutoffs are also limited relative to Nyquist.

The Pre EQ (IDs 48 to 54) shapes only the signal entering the reverb, after the wet low and high cut; the dry path never passes through it. While all three Pre EQ gains are 0 dB the engine skips the filters, so every factory program renders sample for sample as it did before the Pre EQ existed. New parameters are appended, so earlier IDs keep their ABI index. Size scales every delay line; buffers are reserved for the largest Size at initialization, so no Size change allocates memory while audio runs. Width above 1 raises the side signal above the mid, which widens the tail and lowers what a mono fold-down keeps of it.

Gain compensation (ID 56) scales the wet/dry mix, before Output gain, so that its ITU-R BS.1770 loudness over the last 3 s equals the input's, within ±24 dB and with a 0.5 s glide. A program change keeps it, as it keeps Bypass and the tempo. It pauses while Bypass is on or the engine sleeps, and while either signal is below −70 LUFS. Off, the output is the plain mix. Impulse-response decay fits (`impulseResponse()`, `make measure`) render with it off, because it would scale the tail by a gain learned from the impulse.
