import { readSlips, readLabels, build } from './pdf.js';
import { match } from './match.js';

const $ = id => document.getElementById(id);
let state;

const ready = () => { $('run').disabled = !($('labels').files[0] && $('slips').files[0]); $('results').hidden = true; };
$('labels').onchange = $('slips').onchange = ready;
const bytesOf = async id => new Uint8Array(await $(id).files[0].arrayBuffer());
const status = t => { $('status').textContent = t; };

$('run').onclick = async () => {
  $('run').disabled = true;
  $('results').hidden = true;
  try {
    const slipBytes = await bytesOf('slips'), labelBytes = await bytesOf('labels');
    const { slips, extra } = await readSlips(slipBytes, status);
    const labels = await readLabels(labelBytes, status);
    state = { slipBytes, labelBytes, slips, extra, labels, picks: match(slips, labels) };
    show();
    status('');
  } catch (e) {
    console.error(e);
    status(`Could not read the files: ${e.message}`);
  }
  $('run').disabled = false;
};

const labelName = (l, j) => `Page ${j + 1}${l.tracking ? ' ' + l.tracking.slice(-8) : ''}`;

function show() {
  const { slips, labels, picks, extra } = state;
  const used = picks.map(p => p.label).filter(v => v !== null);
  const matched = used.length, twice = new Set(used.filter((v, i) => used.indexOf(v) !== i));
  $('summary').textContent = `${matched} of ${slips.length} slips matched. ${labels.length - new Set(used).size} labels not used.`
    + (extra.length ? ` ${extra.length} extra slip pages will print on their own sheets.` : '');
  $('download').disabled = !matched;
  $('unmatched').hidden = matched === slips.length;
  const body = document.querySelector('tbody');
  body.replaceChildren(...slips.map((s, i) => {
    const tr = document.createElement('tr');
    const cell = text => { const td = tr.insertCell(); td.textContent = text; return td; };
    cell(i + 1);
    cell(s.name ? `${s.name}, ${s.street}` : 'No shipping address found');
    const select = document.createElement('select');
    select.add(new Option('No label', ''));
    labels.forEach((l, j) => select.add(new Option(labelName(l, j), j)));
    select.value = picks[i].label ?? '';
    select.onchange = () => { picks[i] = { label: select.value === '' ? null : +select.value, note: '' }; show(); };
    tr.insertCell().append(select);
    const note = picks[i].label === null ? 'No match' : twice.has(picks[i].label) ? 'This label is picked twice.' : picks[i].note;
    cell(note);
    if (note) tr.className = 'flag';
    return tr;
  }));
  // Problems first, so nothing gets missed in a long list.
  body.prepend(...body.querySelectorAll('tr.flag'));
  $('results').hidden = false;
}

async function save(wantMatched, filename) {
  const { slips, extra, labels, picks, slipBytes, labelBytes } = state;
  const rows = [];
  slips.forEach((slip, i) => {
    const j = picks[i].label;
    if ((j !== null) !== wantMatched) return;
    rows.push({ slip, label: j === null ? null : labels[j] });
    extra.filter(e => e.after === i).forEach(e => rows.push({ slip: e, label: null }));
  });
  status('Building the PDF');
  const offset = { up: +$('up').value || 0, right: +$('right').value || 0 };
  const pdf = await build(slipBytes, labelBytes, rows, offset);
  const a = Object.assign(document.createElement('a'),
    { href: URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' })), download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  status('');
}
$('download').onclick = () => save(true, 'slips-with-labels.pdf');
$('unmatched').onclick = () => save(false, 'unmatched-slips.pdf');
