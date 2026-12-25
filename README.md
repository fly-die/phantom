# phantom

Paint a picture into sound, then read it back from a spectrogram.

[![CI](https://github.com/fly-die/phantom/actions/workflows/ci.yml/badge.svg)](https://github.com/fly-die/phantom/actions/workflows/ci.yml)

Live at [phantom.flynndiener.ch](https://phantom.flynndiener.ch). Encode on a phone, play it out loud, decode on a laptop and watch the picture appear.

<!-- TODO: docs/demo.gif, a phone playing TEST while the laptop waterfall draws it -->
<p align="center"><img src="public/og.png" alt="The word phantom, glowing on a dark spectrogram of the sound it was encoded into." width="600" /></p>

## What it does

- **Encode** text, an image or a drawing into a WAV whose spectrogram shows it. The source and the spectrogram of the result sit side by side.
- **Shape the picture** before it becomes sound: contrast, gamma, pure black and white, invert.
- **Choose the band**: duration from 2 to 30 s, lowest and highest frequency, log or linear axis. The phone speaker preset fits what a phone can play: 1 to 12 kHz, pure black and white.
- **Two ways to make the sound.** An additive sine bank gives the cleanest picture. Griffin-Lim gives a more natural sound with a little more noise.
- **Lofi tune.** Play the same picture as music instead: it is read as 16 by 12 squares, with bells on the top rows, bass on the bottom rows and keys between, over a soft beat and vinyl crackle. Three moods, any speed.
- **Draw** with a brush and an eraser, with undo and clear.
- **Presets:** the TEST demo, a QR code, an original line drawing, your own photo.
- **Decode** live from a microphone or from an audio file, in a scrolling waterfall: FFT size from 1024 to 8192, level floor and ceiling, log or linear axis, ink or slate colours.
- **Freeze** the waterfall, read the frequency and level under the pointer, export it as a PNG.
- **Light and dark.** Follows your system, with a switch in the header.
- **Stays local.** No backend, no upload. Microphone audio never leaves the device.

## How it works

    picture -> loudness per pixel -> sound -> STFT -> waterfall

- **Picture to sound:** every row of the 512 × 256 source is a frequency (top row highest), every column a slice of time. Dark ink is loud, paper is silent.
- **Additive:** one sine per row, its loudness interpolated between column centres. The oscillators turn a unit phasor instead of calling `sin` per sample, and silent stretches only advance the phase, so a thresholded word renders in a fraction of a second.
- **Griffin-Lim:** the picture becomes the wanted STFT magnitudes (Hann window, 2048 samples, 75% overlap). Starting from random phase, each round goes back to sound, keeps the phase that sound really has and puts the wanted magnitudes back. Runs in a web worker with progress.
- **Decoding:** an AudioWorklet keeps the last `fftSize` samples and every hop runs its own radix-2 FFT, not an `AnalyserNode`, so size, window and hop are under control. Echo cancellation, noise suppression and automatic gain are off; they treat the picture as noise.
- **Shared memory:** the page is cross-origin isolated (`COOP` and `COEP` headers in `vercel.json`), so frames go from the audio thread to the page through a ring buffer on a `SharedArrayBuffer`. Without isolation they fall back to transferred messages.
- **Waterfall:** each frame is one column of a float texture used as a ring, so nothing is ever shifted. The shader works out the log or linear frequency axis per pixel and the colour map from the floor and ceiling.

The hard part is the trip through the air. Phone speakers play little below 500 Hz and roll off above 12 kHz, rooms add noise under everything, and laptop microphones like to clean up whatever they hear. The phone preset keeps the picture inside the band a phone can play, in pure black and white, and the decoder asks the browser for raw microphone audio. iOS does not always honour that, so the reliable demo is phone plays, laptop listens.

## Run locally

```
npm install
npm run dev
```

Open the printed address, encode something, then play it to the decode tab of a second device. Node 22.12 or newer, see `.nvmrc`.

## Test

```
npm test
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Dev server, cross-origin isolated like production |
| `npm run build` | Type check and production build |
| `npm run preview` | Serve the production build |
| `npm test` | Unit tests |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript only |

## License

MIT, see [LICENSE](LICENSE).
