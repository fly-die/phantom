import { defineConfig } from 'vite';

// SharedArrayBuffer, used to hand spectrum frames from the audio thread to the
// page, only exists on a cross-origin isolated page. Production sets the same
// two headers in vercel.json.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  server: { headers: isolation },
  preview: { headers: isolation },
  worker: { format: 'es' },
});
