// Copies the OCR engine into public/ so the site never calls a third-party server.
import { cpSync, mkdirSync, readdirSync } from 'node:fs';
mkdirSync('public/ocr/core', { recursive: true });
cpSync('node_modules/tesseract.js/dist/worker.min.js', 'public/ocr/worker.min.js');
for (const f of readdirSync('node_modules/tesseract.js-core'))
  if (f.startsWith('tesseract-core')) cpSync(`node_modules/tesseract.js-core/${f}`, `public/ocr/core/${f}`);
cpSync('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'public/ocr/eng.traineddata.gz');
