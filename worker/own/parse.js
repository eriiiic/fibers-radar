// Reads a unit's key-data sheet into periods and metrics. Two ways in: the Excel file itself (.xlsx, read here without
// a library: a zip of XML files) or the table pasted from Excel (tab separated). The sheet is one table: a title row
// naming the unit, a header row with the periods ("2025A", "Q1'26A", "Q4'26E", "2026E"), then one row per metric with
// its unit of measure. Columns that are not a period (a variance column, notes) are left out: variances are worked out
// from the periods themselves. The figures are never part of the code: they live only in the database.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const BASIS = { A: 'A', E: 'E', F: 'E', B: 'B', P: 'B' };
const year = (y) => (String(y).length === 2 ? 2000 + Number(y) : Number(y));

/** A header cell as a period, or null: { id: "Q3 2026" | "2026" | "Sep 2026" | "H1 2026", kind, basis: A|E|B, ord }. */
export function period(label) {
  const s = String(label ?? '').replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();
  if (!s || /\bvs\b|var|chg|change|delta|%/i.test(s)) return null;
  const basis = (b) => BASIS[String(b ?? '').toUpperCase()] ?? 'A';
  let m;
  if ((m = /^(?:FY|CY)? ?(20\d\d) ?([AEFBP])?$/i.exec(s))) return { id: m[1], kind: 'year', basis: basis(m[2]), ord: Number(m[1]) * 100 + 99 };
  if ((m = /^Q([1-4])[' -]*(\d{4}|\d{2}) ?([AEFBP])?$/i.exec(s)) || ((m = /^([1-4])Q[' -]*(\d{4}|\d{2}) ?([AEFBP])?$/i.exec(s)))) return { id: `Q${m[1]} ${year(m[2])}`, kind: 'quarter', basis: basis(m[3]), ord: year(m[2]) * 100 + Number(m[1]) * 3 };
  if ((m = /^H([12])[' -]*(\d{4}|\d{2}) ?([AEFBP])?$/i.exec(s))) return { id: `H${m[1]} ${year(m[2])}`, kind: 'half', basis: basis(m[3]), ord: year(m[2]) * 100 + Number(m[1]) * 6 };
  if ((m = /^([A-Za-z]{3})[a-z]*[' -]*(\d{4}|\d{2}) ?([AEFBP])?$/.exec(s)) && MONTHS.includes(m[1].toLowerCase())) { const i = MONTHS.indexOf(m[1].toLowerCase()); return { id: `${MON[i]} ${year(m[2])}`, kind: 'month', basis: basis(m[3]), ord: year(m[2]) * 100 + i + 1 }; }
  return null;
}

/** A cell as a number, or null: "5,051", "(17.0)", "−3.6", "12%" are read; "-", "n/a" and text are not. */
export function number(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v ?? '').replace(/[\s ]/g, '').replace(/[−–]/g, '-');
  if (!s || s === '-' || /^n\/?a$/i.test(s)) return null;
  const neg = /^\(.*\)$/.test(s);
  s = s.replace(/[()%$]/g, '');
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return (neg ? -1 : 1) * Number(s);
}

// The metrics the analysis knows, by the name on the sheet. Anything else is kept and shown under its own name.
const KEYS = [
  [/ebitda per ton/, 'ebitda_t'], [/ebitda/, 'ebitda'], [/^production/, 'production'], [/^sales vol/, 'sales_volume'],
  [/selling price|^exw|^net price|^price/, 'price'], [/^rm cost|^raw material cost/, 'rm_cost'], [/purchase melt/, 'purchase_melt'],
  [/^stock val/, 'stock_value'], [/^stock|^inventory \(?kt/, 'stock'], [/fg variation/, 'fg_variation'], [/^delta p ?& ?l/, 'delta_pl'],
  [/replacement delta/, 'replacement_delta'], [/variable cost/, 'variable_cost'], [/coma|contribution/, 'coma'], [/fixed cost/, 'fixed_cost'],
  [/other inc/, 'other_income'], [/inventory gain/, 'inv_gain'], [/^raw material$/, 'inv_rm'], [/^fg ?& ?wip/, 'inv_fg'],
];
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
/** The key of a metric from its name and unit of measure ("COMA" comes twice: per tonne and in total). */
export function metricKey(name, munit = '') {
  const n = String(name).toLowerCase().replace(/^[-–•\s]+/, '').trim();
  const k = KEYS.find(([re]) => re.test(n))?.[1];
  if (k === 'coma') return /\/ ?t/.test(munit) ? 'coma_t' : 'coma';
  return k ?? `x_${slug(`${n}_${munit}`)}`;
}

/** The business unit a sheet title or a sheet name stands for, or '': "Mobility - Key Data", "MO", "LS", "NWF", "NW",
 * and "Conso" or "Fibers" for the whole business ('fibers'). */
export function unitOf(title) {
  const s = String(title ?? '').toLowerCase().trim();
  if (/mobility|^mob?\b|\bmob\b|tyre|airbag/.test(s)) return 'automotive';
  if (/lifestyle|^ls\b|\bls\b|apparel/.test(s)) return 'lifestyle';
  if (/non ?woven|hygiene|^nwf?\b|\bnwf?\b/.test(s)) return 'nonwovens';
  if (/conso|total|^fibers|^fibres|all units|group/.test(s)) return 'fibers';
  return '';
}

/** Rows of cells (strings or numbers) into { title, unit, periods, metrics }, or { error }. */
export function readTable(rows) {
  const clean = rows.map((r) => r.map((c) => (typeof c === 'string' ? c.trim() : c ?? ''))).filter((r) => r.some((c) => c !== ''));
  const h = clean.findIndex((r) => r.filter((c) => period(c)).length >= 2);
  if (h < 0) return { error: 'No header row with periods was found. The table needs a row such as: Metric, Unit, 2025A, Q1\'26A, Q2\'26A, 2026E.' };
  const head = clean[h];
  const cols = head.map((c, i) => ({ i, p: period(c) })).filter((c) => c.p);
  const seen = new Set();
  const periods = cols.filter((c) => (seen.has(c.p.id) ? false : seen.add(c.p.id))).map((c) => ({ ...c.p, label: String(head[c.i]), col: c.i }));
  const first = cols[0].i;
  const unitCol = head.findIndex((c, i) => i < first && /^unit|^uom/i.test(String(c)));
  const nameCol = head.findIndex((c, i) => i < first && i !== unitCol);
  const title = String(clean.slice(0, h).map((r) => r.find((c) => c !== '')).find(Boolean) ?? '');
  const metrics = [], keys = new Set();
  for (const r of clean.slice(h + 1)) {
    const label = String(r[nameCol < 0 ? 0 : nameCol] ?? '').trim();
    if (!label) continue;
    const munit = unitCol >= 0 ? String(r[unitCol] ?? '').trim() : '';
    const values = {};
    for (const p of periods) { const v = number(r[p.col]); if (v !== null) values[p.id] = v; }
    if (!Object.keys(values).length) continue;
    let key = metricKey(label, munit);
    if (keys.has(key)) key = `x_${slug(`${label}_${munit}`)}`;
    if (keys.has(key)) continue;
    keys.add(key);
    metrics.push({ key, label: label.replace(/^[-–•\s]+/, ''), sub: /^[-–•]/.test(label), munit, values });
  }
  if (!metrics.length) return { error: 'The header row was found, but no row under it holds figures.' };
  return { title, unit: unitOf(title), periods: periods.map(({ col, ...p }) => p).sort((a, b) => a.ord - b.ord || (a.kind === 'year') - (b.kind === 'year')), metrics };
}

/** A table pasted from Excel: one line per row, cells separated by tabs (or semicolons, or two or more spaces). */
export function readPaste(text) {
  const lines = String(text ?? '').split(/\r?\n/).filter((l) => l.trim());
  const sep = lines.some((l) => l.includes('\t')) ? /\t/ : lines.some((l) => l.includes(';')) ? /;/ : / {2,}/;
  return readTable(lines.map((l) => l.split(sep)));
}

// ---- .xlsx: a zip holding xl/sharedStrings.xml and xl/worksheets/sheetN.xml ----
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
async function inflate(bytes) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')));
  return new Uint8Array(await out.arrayBuffer());
}
/** The files of a zip whose names pass `want`, as text. */
async function unzip(buf, want) {
  const b = new Uint8Array(buf);
  let e = b.length - 22;
  while (e >= 0 && u32(b, e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip file');
  const n = u16(b, e + 10);
  let o = u32(b, e + 16);
  const files = new Map();
  for (let i = 0; i < n && u32(b, o) === 0x02014b50; i++) {
    const method = u16(b, o + 10), size = u32(b, o + 20), full = u32(b, o + 24), nl = u16(b, o + 28), xl = u16(b, o + 30), cl = u16(b, o + 32), local = u32(b, o + 42);
    const name = new TextDecoder().decode(b.subarray(o + 46, o + 46 + nl));
    if (want(name) && full < 8e6) {
      const start = local + 30 + u16(b, local + 26) + u16(b, local + 28);
      const data = b.subarray(start, start + size);
      files.set(name, new TextDecoder().decode(method === 8 ? await inflate(data) : data));
    }
    o += 46 + nl + xl + cl;
  }
  return files;
}
const unxml = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, d) => String.fromCodePoint(parseInt(d, 16))).replace(/&amp;/g, '&');
const texts = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join('');
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

function sheetRows(xml, shared) {
  const rows = [];
  for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const c of r[1].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /r="([A-Z]+\d+)"/.exec(c[1])?.[1], t = /t="(\w+)"/.exec(c[1])?.[1], inner = c[2] ?? '';
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      const val = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? texts(inner) : t === 'str' ? unxml(v ?? '') : v === undefined ? '' : Number(v);
      row[ref ? colIndex(ref) : row.length] = val;
    }
    rows.push(Array.from(row, (x) => x ?? ''));
  }
  return rows;
}

/** Every visible sheet of an .xlsx file, in the workbook's order: [{ name, rows }]. */
export async function xlsxSheets(buf) {
  const files = await unzip(buf, (n) => n === 'xl/sharedStrings.xml' || n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const shared = [...(files.get('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const paths = [...files.keys()].filter((n) => n.startsWith('xl/worksheets/')).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  if (!paths.length) throw new Error('no worksheet in the file');
  const attr = (tag, k) => new RegExp(`\\b${k}="([^"]*)"`).exec(tag)?.[1];
  const rels = new Map([...(files.get('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\s[^>]*>/g)].map((m) => [attr(m[0], 'Id'), `xl/${String(attr(m[0], 'Target') ?? '').replace(/^\/?xl\//, '').replace(/^\//, '')}`]));
  const listed = [...(files.get('xl/workbook.xml') ?? '').matchAll(/<sheet\s[^>]*>/g)].filter((m) => !/state="(hidden|veryHidden)"/.test(m[0]))
    .map((m) => ({ name: unxml(attr(m[0], 'name') ?? ''), path: rels.get(attr(m[0], 'r:id')) })).filter((x) => files.has(x.path));
  const sheets = listed.length ? listed : paths.map((path, i) => ({ name: `Sheet${i + 1}`, path }));
  return sheets.map((x) => ({ name: x.name, rows: sheetRows(files.get(x.path), shared) }));
}

/**
 * A workbook as one table per unit: each sheet that holds a key-data table, with its unit read from the sheet's title
 * or, failing that, its name. `tables` = [{ sheet, unit, ...table }]; `skipped` = the sheets with no table.
 */
export async function readWorkbook(buf) {
  const tables = [], skipped = [];
  for (const sh of await xlsxSheets(buf)) {
    const t = readTable(sh.rows);
    if (t.error) { skipped.push(sh.name); continue; }
    tables.push({ ...t, sheet: sh.name, unit: t.unit || unitOf(sh.name), title: t.title || sh.name });
  }
  return { tables, skipped };
}
export const readXlsx = async (buf) => readTable((await xlsxSheets(buf))[0].rows);

/**
 * Several tables of one unit as one (the two Nonwovens sheets, NWF and NW): tonnes and US$m add up; a figure per tonne
 * is the average weighted by tonnes, sold tonnes for the selling price and produced tonnes for everything else, which
 * is how the workbook's own consolidated sheet is built.
 */
export function combine(tables, title = '') {
  if (tables.length === 1) return tables[0];
  const get = (t, k, p) => { const v = t.metrics.find((m) => m.key === k)?.values?.[p]; return v === undefined ? null : v; };
  const metrics = tables[0].metrics.map((m) => {
    const perTonne = /\/ ?t/i.test(m.munit);
    const w = m.key === 'price' ? 'sales_volume' : 'production';
    const values = {};
    for (const p of tables[0].periods) {
      const parts = tables.map((t) => ({ v: get(t, m.key, p.id), w: get(t, w, p.id) })).filter((x) => x.v !== null);
      if (!parts.length) continue;
      if (!perTonne) values[p.id] = Math.round(parts.reduce((a, x) => a + x.v, 0) * 10) / 10;
      else { const tw = parts.reduce((a, x) => a + (x.w ?? 0), 0); if (tw) values[p.id] = Math.round(parts.reduce((a, x) => a + x.v * (x.w ?? 0), 0) / tw); }
    }
    return { ...m, values };
  }).filter((m) => Object.keys(m.values).length);
  return { ...tables[0], title: title || tables.map((t) => t.sheet ?? t.title).join(' + '), metrics };
}
