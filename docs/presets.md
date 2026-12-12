# Factory programs

Program numbers are zero-based and stable. The original 50 occupy 0–49. Luminous Hall is 50. Programs 51–59 complete the six-program bank for each mode. Program 60, Trance Mega Space, is the largest Trance Space setting: Size 2.5, an eighth-note gap, a 140 ms bloom and an 11 s tail that ducks under the dry signal. Programs 61–66 open the two modes added from the 2026 research round, Velvet Hall and Shimmer Hall, with three programs each; the shimmer programs store their Shimmer amount in the editor block. The editor's preset menu groups them by genre (`genres` in `presets/factory-v1.json`), and its arrows step through that order; program change messages still select by number. Bank 1.2.0 voices every program lighter, brighter and wider: the Post EQ cuts 2.5 dB with its 220 Hz low shelf and adds 2 dB with its 5.2 kHz high shelf, and programs at Width 1 or more gain 0.15 of Width, up to 1.3. Luminous Hall also lost its 4.3 dB Post EQ bell at 780 Hz, which pushed its tail forward like a second instrument, and its high shelf rose from −2 to 0 dB, since its Brightness already adds 3.5 dB.

## Classic Plate

| PC | Preset | Genre | Source | Decay | Predelay | Insert | Send | Use |
|---:|---|---|---|---:|---:|---:|---:|---|
| 0 | 909 Clap | Techno & Acid | 909 clap | 1.4 s | 10 ms | 18% | -14 dB | Bring out the noise tail behind a dry clap. |
| 1 | Eurodance Snare | Eurodance & House | snare | 1.65 s | 23 ms | 21% | -13 dB | Leave room for the backbeat before the bright tail. |
| 2 | Offbeat Hat Plate | Techno & Acid | closed hats | 0.46 s | 3 ms | 12% | -19 dB | Add a small metallic halo without carrying the kick. |
| 3 | Silver Arp Plate | Progressive | 16th-note arp | 2.05 s | 29 ms | 19% | -15 dB | Separate the pick transient and lift the stereo return. |
| 4 | Close Vocal Plate | Pop & Vocal | lead vocal | 1.15 s | 38 ms | 14% | -17 dB | Keep the consonants forward on a short vocal send. |
| 51 | Silver 909 Splash | Techno & Acid | 909 ride and clap | 1.65 s | 12 ms | 21% | -13 dB | Lift a ride accent over the clap without adding sub energy. |

## Smooth Plate

| PC | Preset | Genre | Source | Decay | Predelay | Insert | Send | Use |
|---:|---|---|---|---:|---:|---:|---:|---|
| 5 | Euphoric Lead | Trance | supersaw lead | 3.2 s | 40 ms | 23% | -12 dB | Feed the lead post-unison and let the return rise between phrases. |
| 6 | Vocal Dream | Pop & Vocal | lead vocal | 2.5 s | 60 ms | 19% | -14 dB | Keep the lead dry in front of a dense, delayed vocal tail. |
| 7 | Silk Pad Veil | Ambient & Cinematic | string pad | 4.6 s | 18 ms | 29% | -12 dB | Extend sustained chords with a gentle onset. |
| 8 | Piano Afterglow | Eurodance & House | M1-style piano | 2.9 s | 32 ms | 21% | -15 dB | Put the reverb behind the piano attack and soften its treble. |
| 9 | Air Between Arps | Progressive | pluck arp | 1.85 s | 0.125 beats | 18% | -16 dB | Time the onset one eighth of a quarter note behind each attack. |
| 52 | Wide Vocal Silk | Pop & Vocal | lead vocal | 3.05 s | 56 ms | 26% | -11 dB | Keep the consonants in front of a long smooth plate. |

## Vintage Plate

| PC | Preset | Genre | Source | Decay | Predelay | Insert | Send | Use |
|---:|---|---|---|---:|---:|---:|---:|---|
| 10 | Classic 1999 Trance | Trance | trance lead | 2.8 s | 25 ms | 22% | -13 dB | Place a filtered plate behind a centered lead. |
| 11 | Warehouse Metal | Techno & Acid | rim and clap | 1.65 s | 9 ms | 21% | -13 dB | Push the wet transient into soft saturation. |
| 12 | Dark Tape Piano | Downtempo & Dub | piano chords | 2.35 s | 30 ms | 19% | -15 dB | Darken repeated chords while preserving their dry top end. |
| 13 | Dusty Mono Plate | Eurodance & House | sampled stab | 0.95 s | 6 ms | 16% | -16 dB | Narrow and coarsen the wet return behind a centered stab. |
| 14 | Amber Vocal Throw | Pop & Vocal | vocal phrase end | 3.8 s | 65 ms | 24% | -11 dB | Automate the send on the last syllable of a phrase. |
| 53 | Midnight FM Plate | Downtempo & Dub | FM keys | 2.45 s | 20 ms | 24% | -12 dB | Round off bright FM tines with a band-limited plate. |

## Concert Hall

| PC | Preset | Genre | Source | Decay | Predelay | Insert | Send | Use |
|---:|---|---|---|---:|---:|---:|---:|---|
| 15 | Acid Space | Techno & Acid | 303 line | 2.2 s | 15 ms | 17% | -15 dB | Keep the dry resonance defined above a moving wet return. |
| 16 | JV String Hall | Ambient & Cinematic | string ensemble | 3.7 s | 30 ms | 26% | -12 dB | Give sustained ensemble chords a broad, stable image. |
| 17 | Grand Piano Stage | Live & Acoustic | piano | 2.45 s | 22 ms | 20% | -15 dB | Preserve pitch on exposed notes with fixed delay lengths. |
| 18 | Orchestral Lift | Ambient & Cinematic | breakdown orchestra | 4.8 s | 38 ms | 29% | -11 dB | Grow the late field behind a crescendo. |
| 19 | Mainstage Stab | Trance | chord stab | 1.55 s | 17 ms | 17% | -16 dB | Keep space between stabs with a short, ducked hall. |
| 50 | Luminous Hall | Ambient & Cinematic | polysynth chords | 3.8 s | 23 ms | 55% | -12 dB | Lift a detuned chord into a bright stereo hall while keeping its attack centered. |

## Random Hall

| PC | Preset | Genre | Source | Decay | Predelay | Insert | Send | Use |
|---:|---|---|---|---:|---:|---:|---:|---|
| 20 | Supersaw Cathedral | Trance | JP-style supersaw | 5.5 s | 35 ms | 28% | -11 dB | Spread a sustained hook while the key ducks its attack. |
| 21 | Aurora Pad Drift | Ambient & Cinematic | slow pad | 7.2 s | 40 ms | 34% | -10 dB | Use a wide, slowly drifting late field behind a held chord. |
| 22 | Starlit Arpeggio | Progressive | arp | 3.15 s | 0.25 beats | 21% | -14 dB | Leave a sixteenth-note gap before the moving hall. |
| 23 | Vocal Horizon | Pop & Vocal | vocal ad-libs | 4.3 s | 72 ms | 25% | -13 dB | Put a wide return behind sparse answers to a lead vocal. |
| 24 | Rolling Acid Hall | Techno & Acid | 303 accents | 2.7 s | 22 ms | 19% | -15 dB | Use motion on accented notes while filtering the low end. |
| 54 | Afterhours Supersaw | Trance | supersaw lead | 6.7 s | 32 ms | 35% | -9 dB | Open a wide, slowly wandering tail between long lead notes. |

## Chamber

| PC | Preset | Genre | Source | Decay | Predelay | Insert | Send | Use |
|---:|---|---|---|---:|---:|---:|---:|---|
| 25 | Drum Glue Chamber | Live & Acoustic | drum bus | 0.68 s | 6 ms | 11% | -19 dB | Share a short space across claps, rims and hats. |
| 26 | Stone Vocal Chamber | Pop & Vocal | voice | 1.35 s | 19 ms | 17% | -16 dB | Keep a dense midrange tail immediately behind the singer. |
| 27 | Pizzicato Chamber | Ambient & Cinematic | short strings | 1.08 s | 11 ms | 16% | -16 dB | Join short notes without a long hall wash. |
| 28 | Analog Perc Chamber | Live & Acoustic | toms and percussion | 0.92 s | 8 ms | 16% | -15 dB | Keep body in toms while reducing low-frequency decay. |
| 29 | Choir Chamber | Ambient & Cinematic | choir | 1.95 s | 27 ms | 21% | -14 dB | Thicken the choir center before a longer tail develops. |
| 55 | Warm Rhodes Chamber | Live & Acoustic | electric piano | 1.32 s | 14 ms | 21% | -13 dB | Give a close electric piano a warm, compact chamber. |

## Room

| PC | Preset | Genre | Source | Decay | Predelay | Insert | Send | Use |
|---:|---|---|---|---:|---:|---:|---:|---|
| 30 | 909 Hat Room | Techno & Acid | 909 hats | 0.31 s | 2 ms | 10% | -20 dB | Add close lateral reflections around a mono hat. |
| 31 | Vocal Booth | Pop & Vocal | voice | 0.38 s | 4 ms | 9% | -21 dB | Give a dry recording an intimate first reflection. |
| 32 | Kick Live Room | Live & Acoustic | kick top | 0.42 s | 3 ms | 10% | -20 dB | Send the beater and suppress the sub tail. |
| 33 | Garage Drum Room | Live & Acoustic | drum group | 0.85 s | 8 ms | 16% | -15 dB | Widen the kit with distinct stereo wall reflections. |
| 34 | JV Piano Room | Eurodance & House | digital piano | 0.73 s | 11 ms | 13% | -17 dB | Seat the piano in a close, stable stereo space. |
| 56 | Telecaster Live Room | Live & Acoustic | electric guitar | 0.83 s | 7 ms | 18% | -15 dB | Place a picked electric guitar in a small reflected room with a dispersive return. |

## Trance Space

| PC | Preset | Genre | Source | Decay | Predelay | Insert | Send | Use |
|---:|---|---|---|---:|---:|---:|---:|---|
| 35 | Pluck Atmosphere | Progressive | synth pluck | 4.5 s | 20 ms | 26% | -12 dB | Scatter short attacks into a soft, evolving pad. |
| 36 | Breakdown Infinity | Trance | breakdown chord | 15 s | 50 ms | 36% | -10 dB | Send the final chord into a long finite CloudSeed tail. |
| 37 | Cloudburst Lead | Trance | lead throw | 6.4 s | 43 ms | 30% | -10 dB | Raise the send on the last note before a drop. |
| 38 | Glacial Chords | Ambient & Cinematic | wide chord pad | 8.8 s | 62 ms | 32% | -11 dB | Open a slow, dark cloud beneath sustained chords. |
| 39 | 303 Vapor Trail | Techno & Acid | acid sequence | 3.35 s | 16 ms | 20% | -15 dB | Diffuse the resonant top of a sequence behind its groove. |
| 57 | Orbiting Arpeggio | Progressive | trance arpeggio | 5.2 s | 0.5 beats | 31% | -11 dB | Leave a synced eighth note between the dry pick and the drifting cloud. |
| 60 | Trance Mega Space | Trance | breakdown lead or pad | 11 s | 0.5 beats | 34% | -10 dB | Throw a lead or pad into the largest space: an eighth-note gap, a slow bloom and an 11 s tail that ducks under the dry signal. |

## Infinite Space

| PC | Preset | Genre | Source | Decay | Predelay | Insert | Send | Use |
|---:|---|---|---|---:|---:|---:|---:|---|
| 40 | Hold the Breakdown | Trance | breakdown pad | 8 s | 35 ms | 32% | -10 dB | Feed one chord, press Freeze after the bloom, release on the drop. |
| 41 | Captured Choir | Ambient & Cinematic | choir or vocal | 6.2 s | 45 ms | 28% | -12 dB | Catch a stable vowel after the consonant has passed. |
| 42 | Suspended Supersaw | Trance | supersaw | 5.8 s | 28 ms | 30% | -11 dB | Hold the last chord while the next dry phrase plays. |
| 43 | Glass Pedal Tone | Progressive | bell or pluck | 4.4 s | 15 ms | 26% | -13 dB | Catch overlapping bell tails as a sustained pedal. |
| 44 | Endless Dub Mist | Downtempo & Dub | dub stab | 10.5 s | 54 ms | 34% | -10 dB | Freeze a decaying send and release into the next bar. |
| 58 | Frozen Piano Halo | Ambient & Cinematic | piano and sustain pedal | 9.5 s | 36 ms | 39% | -9 dB | Capture a spread piano chord and release it under the next phrase. |

## Nonlinear / Gated

| PC | Preset | Genre | Source | Decay | Predelay | Insert | Send | Use |
|---:|---|---|---|---:|---:|---:|---:|---|
| 45 | Gated 909 Snare | Techno & Acid | 909 snare | 1.55 s | 9 ms | 26% | -12 dB | Key a short flat tail from the delayed snare attack. |
| 46 | Gated Atmosphere | Eurodance & House | chord stab | 2.5 s | 16 ms | 27% | -12 dB | Retrigger the wet envelope from each stab or an external key. |
| 47 | Reverse Clap Bloom | Eurodance & House | clap | 2.2 s | 6 ms | 30% | -10 dB | Swell toward the cutoff on an isolated clap. |
| 48 | Eurodance Tom Gate | Eurodance & House | tom fill | 1.35 s | 4 ms | 23% | -13 dB | Give the toms body with a fast release before the next hit. |
| 49 | Industrial Slam | Techno & Acid | metallic hit | 2.6 s | 13 ms | 29% | -10 dB | Use a broad, abrupt return on one-shot impacts. |
| 59 | Sixteenth Snare Gate | Eurodance & House | snare | 1.25 s | 0 ms | 24% | -12 dB | A 70 ms hold and 39 ms release fit a sixteenth at 138 BPM after a short trigger. |

## Velvet Hall

| PC | Preset | Genre | Source | Decay | Predelay | Insert | Send | Use |
|---:|---|---|---|---:|---:|---:|---:|---|
| 61 | Velvet Grand Hall | Live & Acoustic | piano or strings | 2.8 s | 24 ms | 22% | -14 dB | Give exposed piano and string lines an even, flutter-free hall. |
| 62 | Velvet Vocal Hall | Pop & Vocal | lead vocal | 2.2 s | 45 ms | 20% | -14 dB | Sit a dense, smooth hall behind a lead vocal without a fluttering tail. |
| 63 | Velvet Cinema Hall | Ambient & Cinematic | orchestral pad | 5.5 s | 35 ms | 30% | -11 dB | Hold sustained cinematic layers in a long, smooth hall. |

## Shimmer Hall

| PC | Preset | Genre | Source | Decay | Predelay | Insert | Send | Use |
|---:|---|---|---|---:|---:|---:|---:|---|
| 64 | Shimmer Breakdown | Trance | breakdown pad | 7 s | 0.25 beats | 34% | -10 dB | Lift a breakdown chord into a rising octave halo that ducks under the dry signal. |
| 65 | Octave Shimmer Pad | Ambient & Cinematic | pad or guitar | 9 s | 40 ms | 40% | -9 dB | Turn sustained notes into a slowly rising octave cloud. |
| 66 | Shimmer Lead Halo | Trance | lead synth | 4 s | 0.5 beats | 24% | -12 dB | Add a quiet octave sparkle to the tail of a lead. |
