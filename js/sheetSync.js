// Google Sheet → collection mirroring. Ported from SheetSync.swift of the iOS app.

import { makeVocabItem, CardFrontSide } from './models.js';

// Turns a regular sheet link into its CSV export link. Returns null for anything else.
export function exportURL(link) {
  let url;
  try { url = new URL(link.trim()); } catch { return null; }
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com') return null;

  const path = url.pathname.split('/').filter(Boolean);
  if (path.length < 3 || path[0] !== 'spreadsheets' || path[1] !== 'd' || path[2] === 'e') return null;

  // The sheet tab id can be in the query, in the fragment, or both.
  const gid = /[?#&]gid=(\d+)/.exec(url.search + url.hash);
  return `https://docs.google.com/spreadsheets/d/${path[2]}/export?format=csv${gid ? `&gid=${gid[1]}` : ''}`;
}

export function isHeaderRow(row) {
  if (row.length < 2) return false;
  const first = row[0].trim().toLowerCase();
  const second = row[1].trim().toLowerCase();
  return ['english', 'word', 'term'].includes(first) && ['translation', 'meaning'].includes(second);
}

export function parseFrontSide(value) {
  const v = value.trim().toLowerCase();
  if (['english', 'en', 'word', 'term'].includes(v)) return CardFrontSide.english;
  if (['translation', 'ru', 'target'].includes(v)) return CardFrontSide.translation;
  return null;
}

const key = (phrase) => phrase.trim().toLowerCase();

// Comma separated CSV with quoted fields, which may contain commas, quotes and line breaks.
function parse(text) {
  const source = text.replace(/\uFEFF/g, '').replace(/\r\n/g, '\n');
  const records = [];
  let record = [];
  let field = '';
  let insideQuotes = false;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '"') {
      if (insideQuotes && source[i + 1] === '"') { field += '"'; i++; }
      else insideQuotes = !insideQuotes;
    } else if (ch === ',' && !insideQuotes) {
      record.push(field);
      field = '';
    } else if (ch === '\n' && !insideQuotes) {
      records.push([...record, field]);
      record = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field || record.length) records.push([...record, field]);
  return records;
}

// Rows that have a phrase, one per phrase (the first one wins).
export function sheetRows(text) {
  const records = parse(text);
  if (records.length && isHeaderRow(records[0])) records.shift();

  const seen = new Set();
  const rows = [];
  for (const record of records) {
    const [phrase = '', translation = '', side = ''] = record.map(f => f.trim());
    if (!phrase || seen.has(key(phrase))) continue;
    seen.add(key(phrase));
    rows.push({ phrase, translation, frontSide: parseFrontSide(side) || CardFrontSide.english });
  }
  return rows;
}

// Makes the collection mirror the rows. Cards with the same phrase keep their progress.
export function mergeSheet(items, rows, collectionID) {
  const current = items.filter(i => i.collectionID === collectionID);
  const existing = new Map();
  for (const item of current) {
    if (!existing.has(key(item.english))) existing.set(key(item.english), item);
  }

  const mirrored = [];
  for (const { phrase, translation, frontSide } of rows) {
    const match = existing.get(key(phrase));
    if (!translation) {
      if (match) mirrored.push(match);
    } else if (!match) {
      mirrored.push(makeVocabItem({ collectionID, english: phrase, translation, frontSide }));
    } else if (match.english === phrase && match.translation === translation && match.frontSide === frontSide) {
      mirrored.push(match);
    } else {
      mirrored.push({ ...match, english: phrase, translation, frontSide });
    }
  }

  const changed = mirrored.length !== current.length || mirrored.some((item, i) => item !== current[i]);
  if (!changed) return { items, removedIDs: new Set(), changed };

  const kept = new Set(mirrored.map(i => i.id));
  return {
    items: [...items.filter(i => i.collectionID !== collectionID), ...mirrored],
    removedIDs: new Set(current.filter(i => !kept.has(i.id)).map(i => i.id)),
    changed,
  };
}
