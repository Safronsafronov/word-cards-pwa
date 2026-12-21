// Edits and deletes rows of a Google Sheet shared as "Anyone with the link: Editor".
// Uses the editor's own undocumented save request (no sign-in, no cookies),
// so Google can change it at any time. Every write is verified by reading the sheet back.

import { exportURL, parseCSV, isHeaderRow, isSheetID, ID_COLUMN } from './sheetSync.js';

const SET_CELL = 21299578;
const CLEAR_CELLS = 25813757;
const DELETE_DIMENSION = 25037233;
const SPARE_COLUMN = 25; // column Z

const key = (phrase) => phrase.trim().toLowerCase();

const setCell = (gid, row, column, text) => [SET_CELL, JSON.stringify([
  [gid, row, row + 1, column, column + 1],
  [132274236, 3, [2, text], null, null, 0],
  [null, [[null, 513, [0], null, null, null, null, null, null, null, null, 0]]],
])];

const clearCell = (gid, row, column) =>
  [CLEAR_CELLS, JSON.stringify([[gid, row, row + 1, column, column + 1], [], null, [[132274239]]])];

const deleteRow = (gid, row) => [DELETE_DIMENSION, JSON.stringify([gid, row, 1, 0])];

// The index of the first row with this phrase, the same one the app reads. -1 if there is none.
function findRow(records, phrase) {
  return records.findIndex((r, i) => !(i === 0 && isHeaderRow(r)) && key(r[0] || '') === key(phrase));
}

async function request(url, options) {
  try {
    return await fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(20000), ...options });
  } catch {
    throw new Error('Could not reach the sheet. Check your connection.');
  }
}

async function readRecords(url) {
  const response = await request(url);
  if (!response.ok || !(response.headers.get('content-type') || '').startsWith('text/csv')) {
    throw new Error('Could not load the sheet. Check that it is shared with "Anyone with the link".');
  }
  return parseCSV(await response.text());
}

// Returns the revision the sheet had right after this change.
async function save(spreadsheetId, revision, commands) {
  // The session id is a signed 64 bit number: Google rejects it if the top bit is set.
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  bytes[0] &= 0x7f;
  const sid = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');

  const body = new FormData();
  body.set('rev', String(revision));
  body.set('bundles', JSON.stringify([{ commands, sid, reqId: 0 }]));

  const response = await request(
    `https://docs.google.com/spreadsheets/d/${spreadsheetId}/save?id=${spreadsheetId}&sid=${sid}&vc=1&c=1&w=1&flr=0&includes_info_params=true`,
    { method: 'POST', body },
  );
  const text = await response.text();
  try {
    if (!response.ok) throw new Error();
    return JSON.parse(text.slice(text.indexOf('\n') + 1)).revisionRanges.at(-1).at(-1);
  } catch {
    throw new Error('Google rejected the change. Check that "Anyone with the link" is an Editor.');
  }
}

// The spreadsheet and tab behind a link, with the address of that tab's CSV.
function target(link) {
  const url = exportURL(link);
  return {
    url,
    spreadsheetId: url.split('/')[5],
    gid: /&gid=(\d+)/.exec(url)?.[1] ?? '0',
    tabURL: url.includes('&gid=') ? url : `${url}&gid=0`,
  };
}

// Everything a change needs: where to write and the current revision.
async function open(link) {
  const { url, spreadsheetId, gid, tabURL } = target(link);

  let records = await readRecords(tabURL);
  // Without a tab id in the link the app mirrors the first tab, which is usually, not always, tab 0.
  if (tabURL !== url && JSON.stringify(records) !== JSON.stringify(await readRecords(url))) {
    throw new Error('Copy the sheet link from the address bar (with gid=…) and use Change Link.');
  }
  if (records[0]?.[SPARE_COLUMN]?.trim()) throw new Error('Cell Z1 of the sheet must be empty.');

  // Google does not tell a visitor the current revision, but it reports it after a change.
  // So first make a change that does nothing: clear the empty cell Z1.
  const revision = await save(spreadsheetId, 1, [clearCell(gid, 0, SPARE_COLUMN)]);

  return { spreadsheetId, gid, tabURL, revision, records: await readRecords(tabURL) };
}

// The text of the third column: an empty one already means "english", so it stays empty.
function sideCell(record, frontSide) {
  if (frontSide === 'translation') return 'ru';
  return ['translation', 'ru', 'target'].includes((record[2] || '').trim().toLowerCase()) ? 'en' : null;
}

// Writes [column, text] pairs into one row and checks that the sheet has them.
async function writeCells({ spreadsheetId, gid, tabURL, revision }, row, cells) {
  await save(spreadsheetId, revision, cells.map(([column, text]) => setCell(gid, row, column, text)));
  const written = (await readRecords(tabURL))[row] || [];
  if (cells.some(([column, text]) => (written[column] || '').trim() !== text)) {
    throw new Error('The sheet did not confirm the change. Refresh and check it.');
  }
}

// Writes a new row under the last filled one and returns its id.
export async function addSheetRow(link, phrase, translation, frontSide) {
  const sheet = await open(link);
  const { records } = sheet;
  if (findRow(records, phrase) >= 0) throw new Error('This word is already in the sheet.');

  const row = records.reduce((last, r, i) => ((r[0] || '').trim() || (r[1] || '').trim() ? i + 1 : last), 0);
  const side = sideCell(records[row] || [], frontSide);
  const id = String(biggestID(records) + 1);
  await writeCells(sheet, row, [[0, phrase], [1, translation], ...(side ? [[2, side]] : []), [ID_COLUMN, id]]);
  return id;
}

export async function writeSheetRow(link, oldPhrase, phrase, translation, frontSide) {
  const sheet = await open(link);
  const { records } = sheet;
  const row = findRow(records, oldPhrase);
  if (row < 0) throw new Error('The word is no longer in the sheet. Refresh and try again.');
  const sameRow = findRow(records, phrase);
  if (sameRow >= 0 && sameRow !== row) throw new Error('This word is already in another row.');

  const side = sideCell(records[row], frontSide);
  await writeCells(sheet, row, [[0, phrase], [1, translation], ...(side ? [[2, side]] : [])]);
}

// Deletes every row with one of these phrases, so that a repeated one does not come back as a new card.
export async function deleteSheetRows(link, phrases) {
  const { spreadsheetId, gid, tabURL, revision, records } = await open(link);
  const wanted = new Set(phrases.map(key));
  const matches = (all) => all
    .map((record, i) => (!(i === 0 && isHeaderRow(record)) && wanted.has(key(record[0] || '')) ? i : -1))
    .filter(i => i >= 0);

  // Bottom up, so that the indexes above stay valid. Rows already gone need nothing.
  const rows = matches(records).reverse();
  if (rows.length) await save(spreadsheetId, revision, rows.map(row => deleteRow(gid, row)));

  if (matches(await readRecords(tabURL)).length) {
    throw new Error('The sheet did not confirm the deletion. Refresh and check it.');
  }
}

const biggestID = (records) => records.reduce((max, r) => {
  const id = (r[ID_COLUMN] || '').trim();
  return isSheetID(id) ? Math.max(max, Number(id)) : max;
}, 0);

// Rows with a phrase that still need an id: an empty cell, or an id copied from a row above.
// A cell with anything else in it belongs to the user and is left alone.
function rowsWithoutID(records) {
  const phrases = new Set();
  const ids = new Set();
  const rows = [];
  records.forEach((record, i) => {
    const phrase = key(record[0] || '');
    if (!phrase || (i === 0 && isHeaderRow(record)) || phrases.has(phrase)) return;
    phrases.add(phrase);
    const id = (record[ID_COLUMN] || '').trim();
    if (!id || (isSheetID(id) && ids.has(id))) rows.push(i);
    else ids.add(id);
  });
  return rows;
}

export async function assignSheetIDs(link) {
  if (!rowsWithoutID(await readRecords(target(link).tabURL)).length) return;
  const { spreadsheetId, gid, revision, records } = await open(link);
  // Numbering goes on from the biggest id in the column.
  let last = biggestID(records);
  const commands = rowsWithoutID(records).map(row => setCell(gid, row, ID_COLUMN, String(++last)));
  if (commands.length) await save(spreadsheetId, revision, commands);
}
