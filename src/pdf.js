import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { createWorker } from 'tesseract.js';
import { PDFDocument, degrees } from 'pdf-lib';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const SHEET = { w: 612, h: 792, perf: 792 - 5.3125 * 72 };
const DPI = 100, K = DPI / 72;

async function render(page, scale = K) {
  const viewport = page.getViewport({ scale });
  const canvas = Object.assign(document.createElement('canvas'),
    { width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) });
  await page.render({ canvasContext: canvas.getContext('2d', { willReadFrequently: true }), viewport }).promise;
  return { canvas, viewport };
}

// Box around everything printed, in canvas pixels.
function inkBox(canvas, ignore = []) {
  const { width: w, height: h } = canvas;
  const d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4] > 225) continue;
    if (ignore.some(r => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3])) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 > x0 ? [x0, y0, x1 + 1, y1 + 1] : [0, 0, w, h];
}

// Converts a canvas box to the PDF's own coordinates and keeps its on-screen size.
function toCrop(page, viewport, [x0, y0, x1, y1]) {
  const a = viewport.convertToPdfPoint(x0, y0), b = viewport.convertToPdfPoint(x1, y1);
  return {
    box: { left: Math.min(a[0], b[0]), right: Math.max(a[0], b[0]), bottom: Math.min(a[1], b[1]), top: Math.max(a[1], b[1]) },
    w: (x1 - x0) / viewport.scale, h: (y1 - y0) / viewport.scale, rotate: page.rotate,
  };
}

async function textItems(page) {
  const viewport = page.getViewport({ scale: 1 });
  return (await page.getTextContent()).items.filter(i => i.str.trim()).map(i => {
    const [x, y] = viewport.convertToViewportPoint(i.transform[4], i.transform[5]);
    return { str: i.str, x, y, w: i.width, h: i.height };
  });
}

// Name and first address line under "SHIPPING ADDRESS".
function shipTo(items) {
  const head = items.find(i => /SHIPPING\s+ADDRESS/i.test(i.str));
  if (!head) return null;
  const below = items.filter(i => i.y > head.y + 4 && i.y < head.y + 90 && i.x > head.x - 8 && i.x < head.x + 190)
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const i of below) {
    const last = lines.at(-1);
    if (last && Math.abs(last.y - i.y) < 4) last.str += ' ' + i.str;
    else lines.push({ y: i.y, str: i.str });
  }
  return lines.length > 1 ? { name: lines[0].str.trim(), street: lines[1].str.trim() } : null;
}

const open = bytes => pdfjs.getDocument({ data: bytes.slice() }).promise;

export async function readSlips(bytes, progress) {
  const doc = await open(bytes), slips = [], extra = [];
  for (let n = 1; n <= doc.numPages; n++) {
    progress(`Reading packing slip ${n} of ${doc.numPages}`);
    const page = await doc.getPage(n);
    const items = await textItems(page);
    const address = shipTo(items);
    const { canvas, viewport } = await render(page);
    const footer = items.filter(i => /^Page \d+ of \d+/i.test(i.str))
      .map(i => [(i.x - 4) * K, (i.y - 14) * K, (i.x + i.w + 4) * K, (i.y + 6) * K]);
    const entry = { page: n - 1, ...(address || { name: '', street: '' }), crop: toCrop(page, viewport, inkBox(canvas, footer)) };
    if (!address && slips.length) extra.push({ ...entry, after: slips.length - 1 });
    else slips.push(entry);
  }
  await doc.destroy();
  return { slips, extra };
}

export async function readLabels(bytes, progress) {
  const doc = await open(bytes), labels = [];
  let ocr;
  for (let n = 1; n <= doc.numPages; n++) {
    progress(`Reading shipping label ${n} of ${doc.numPages}`);
    const page = await doc.getPage(n);
    let text = (await textItems(page)).map(i => i.str).join(' ');
    const { canvas, viewport } = await render(page);
    const { width, height } = page.getViewport({ scale: 1 });
    // A 4x6 page is used whole. A bigger page (laser 8.5x11) is trimmed to what is printed.
    const big = Math.max(width, height) > 460;
    const crop = toCrop(page, viewport, big ? inkBox(canvas) : [0, 0, width * K, height * K]);
    const isImage = text.replace(/\s/g, '').length < 20;
    if (isImage) {
      progress(`Reading shipping label ${n} of ${doc.numPages} (image label, using OCR)`);
      const base = new URL('./ocr/', document.baseURI).href;
      ocr ||= await createWorker('eng', 1, { workerPath: base + 'worker.min.js', corePath: base + 'core', langPath: base.slice(0, -1) });
      const sharp = (await render(page, 300 / 72)).canvas;
      text = (await ocr.recognize(sharp)).data.text;
      if (height < width) text += '';
      else if (!/\b[A-Z]{2}\s*\d{5}\b/i.test(text)) text += ' ' + (await ocr.recognize(turn(sharp))).data.text;
    }
    const tracking = text.replace(/\s/g, '').match(/1Z[0-9A-Z]{16}/i);
    labels.push({ page: n - 1, text, ocr: isImage, crop, tracking: tracking ? tracking[0] : '' });
  }
  await ocr?.terminate();
  await doc.destroy();
  return labels;
}

// Sideways image labels are turned a quarter before a second OCR pass.
function turn(src) {
  const c = Object.assign(document.createElement('canvas'), { width: src.height, height: src.width });
  const g = c.getContext('2d');
  g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(src, 0, 0);
  return c;
}

// Draws a cropped page turned `turnBy` degrees, fitted in a w x h box centred on (cx, cy).
function place(sheet, embedded, crop, turnBy, { cx, cy, w, h, max = Infinity }) {
  const side = ((turnBy % 180) + 180) % 180 === 90;
  const s = Math.min(w / (side ? crop.h : crop.w), h / (side ? crop.w : crop.h), max);
  const angle = turnBy - crop.rotate, r = angle * Math.PI / 180;
  const ew = embedded.width * s, eh = embedded.height * s;
  sheet.drawPage(embedded, {
    x: cx - (ew / 2 * Math.cos(r) - eh / 2 * Math.sin(r)),
    y: cy - (ew / 2 * Math.sin(r) + eh / 2 * Math.cos(r)),
    xScale: s, yScale: s, rotate: degrees(angle),
  });
}

// rows: [{slip, label|null}]. offset is in inches: up = toward the slip, right = toward the sheet's right edge.
export async function build(slipBytes, labelBytes, rows, offset = { up: 0, right: 0 }) {
  const out = await PDFDocument.create();
  const slipDoc = await PDFDocument.load(slipBytes, { ignoreEncryption: true });
  const labelDoc = await PDFDocument.load(labelBytes, { ignoreEncryption: true });
  // Embed in one call per source file so the logo and fonts are stored once, not once per order.
  const embed = async (doc, list) => list.length
    ? out.embedPages(list.map(e => doc.getPage(e.page)), list.map(e => e.crop.box)) : [];
  const slipPages = await embed(slipDoc, rows.map(r => r.slip));
  const labelPages = await embed(labelDoc, rows.map(r => r.label).filter(Boolean));
  let next = 0;
  for (const [n, { slip, label }] of rows.entries()) {
    const sheet = out.addPage([SHEET.w, SHEET.h]);
    const s = slipPages[n];
    // Slip half: sideways, reading the same direction as the label.
    place(sheet, s, slip.crop, 90, { cx: 306, cy: SHEET.h - SHEET.perf / 2, w: 500, h: 401, max: 0.7 });
    if (!label) continue;
    const l = labelPages[next++];
    // Label position measured from the test print on Uline S-23658.
    const fromTop = SHEET.perf + (5.3125 * 72 - 288) / 2 + 144 - 20;
    place(sheet, l, label.crop, label.crop.h > label.crop.w ? 90 : 0,
      { cx: 306 + offset.right * 72, cy: SHEET.h - fromTop + offset.up * 72, w: 414.72, h: 276.48 });
  }
  return out.save();
}
