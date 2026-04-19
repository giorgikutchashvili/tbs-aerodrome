/**
 * Standalone Node.js script to seed Firestore.
 * Run: node scripts/seed-firestore.cjs
 */

const { initializeApp } = require('firebase/app');
const { getFirestore, doc, setDoc, writeBatch } = require('firebase/firestore');

const app = initializeApp({
  apiKey: "AIzaSyAScaWzD9V3Z1Yc4HeZeNJoezdmzie4rUo",
  authDomain: "tbs-aerodrome.firebaseapp.com",
  projectId: "tbs-aerodrome",
  storageBucket: "tbs-aerodrome.firebasestorage.app",
  messagingSenderId: "581182733198",
  appId: "1:581182733198:web:a1f739cfcdaae01828c2df",
});
const db = getFirestore(app);

// ── Load data ──────────────────────────────────────────────
const fs = require('fs');
const path = require('path');

function loadESM(fp) {
  let code = fs.readFileSync(path.join(__dirname, '..', fp), 'utf8');
  code = code.replace(/export\s+const\s+/g, 'const ');
  const m = code.match(/const\s+(\w+)\s*=\s*\[/g);
  const v = m[m.length - 1].match(/const\s+(\w+)/)[1];
  return eval('(function(){' + code + '; return ' + v + '; })()');
}

const stands = loadESM('src/data/stands.js');
const airlines = loadESM('src/data/airlines.js');
const flights = loadESM('src/data/flights.js');
const aircraftTypes = loadESM('src/data/aircraftTypes.js');

console.log('=== Data loaded ===');
console.log(`Stands: ${stands.length}`);
console.log(`Airlines: ${airlines.length}`);
console.log(`Aircraft Types: ${aircraftTypes.length}`);
console.log(`Flights: ${flights.length}`);
console.log('');

// ── Helpers ────────────────────────────────────────────────

/** Sanitize a Firestore doc ID: no /, ., __, or empty strings */
function safeId(raw) {
  let s = String(raw || 'UNKNOWN')
    .replace(/\//g, '-')
    .replace(/\./g, '_')
    .replace(/\s+/g, '')
    .replace(/[#$[\]*]/g, '_');
  if (!s || s === '') s = 'UNKNOWN';
  return s;
}

/** Replace any undefined values with null (Firestore rejects undefined) */
function sanitizeDoc(obj) {
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) {
      clean[k] = null;
    } else if (Array.isArray(v)) {
      clean[k] = v.map(item => item === undefined ? null : item);
    } else if (v && typeof v === 'object' && !(v instanceof Date)) {
      clean[k] = sanitizeDoc(v);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

/** Write documents in batches of 450 with per-doc error logging */
async function batchWrite(collectionName, items, idFn) {
  const chunks = [];
  for (let i = 0; i < items.length; i += 450) {
    chunks.push({ start: i, data: items.slice(i, i + 450) });
  }
  let written = 0;
  let errors = 0;
  for (const chunk of chunks) {
    const batch = writeBatch(db);
    const batchIds = [];
    for (let idx = 0; idx < chunk.data.length; idx++) {
      const item = chunk.data[idx];
      const globalIdx = chunk.start + idx;
      try {
        const rawId = idFn(item, globalIdx);
        const id = safeId(rawId);
        const cleanItem = sanitizeDoc(item);
        batch.set(doc(db, collectionName, id), cleanItem);
        batchIds.push(id);
      } catch (e) {
        console.error(`  ERROR preparing ${collectionName}[${globalIdx}]:`, e.message);
        errors++;
      }
    }
    try {
      await batch.commit();
      written += batchIds.length;
      process.stdout.write(`  ${collectionName}: ${written}/${items.length}\r`);
    } catch (e) {
      console.error(`\n  BATCH COMMIT ERROR for ${collectionName} (items ${chunk.start}-${chunk.start + chunk.data.length}):`, e.message);
      // Fall back to one-by-one writes
      console.log(`  Falling back to individual writes...`);
      for (let idx = 0; idx < chunk.data.length; idx++) {
        const item = chunk.data[idx];
        const globalIdx = chunk.start + idx;
        try {
          const rawId = idFn(item, globalIdx);
          const id = safeId(rawId);
          const cleanItem = sanitizeDoc(item);
          await setDoc(doc(db, collectionName, id), cleanItem);
          written++;
        } catch (e2) {
          console.error(`  FAILED ${collectionName}[${globalIdx}] id="${idFn(item, globalIdx)}":`, e2.message);
          errors++;
        }
      }
      process.stdout.write(`  ${collectionName}: ${written}/${items.length}\r`);
    }
  }
  console.log(`  ${collectionName}: ${written}/${items.length} ✓` + (errors ? ` (${errors} errors)` : ''));
  return { written, errors };
}

// ── Main ───────────────────────────────────────────────────
async function seed() {
  const startTime = Date.now();
  const results = {};

  // 1. Stands
  console.log('Seeding stands...');
  const standDocs = stands.map(s => ({
    id: s.id,
    name: s.name || s.id,
    apron: s.apron || '',
    categories: s.categories || ['C'],
    category: s.category || 'C',
    x: s.x || 0,
    y: s.y || 0,
    hasPBB: s.hasPBB || false,
    status: 'free',
    flight: null,
  }));
  results.stands = await batchWrite('stands', standDocs, s => s.id);

  // 2. Airlines
  console.log('Seeding airlines...');
  const airlineDocs = airlines.map(a => ({
    code: a.code || '',
    name: a.name || '',
    country: a.country || '',
  }));
  results.airlines = await batchWrite('airlines', airlineDocs, a => a.code);

  // 3. Aircraft Types — deduplicate IDs
  console.log('Seeding aircraft types...');
  const acDocs = aircraftTypes.map(t => ({
    iataCode: t.iataCode || '',
    icaoCode: t.icaoCode || '',
    description: t.description || '',
    aircraftCategory: t.aircraftCategory || '',
    class: t.class || '',
    wingspan: t.wingspan || 0,
    length: t.length || 0,
    active: t.active !== false,
  }));
  const seenAcIds = {};
  results.aircraftTypes = await batchWrite('aircraftTypes', acDocs, (t, idx) => {
    let key = (t.iataCode || 'X') + '_' + (t.icaoCode || 'X');
    if (seenAcIds[key] !== undefined) {
      key += '_' + idx;
    }
    seenAcIds[key] = idx;
    return key;
  });

  // 4. Flights — sanitize null times to empty strings
  console.log('Seeding flights...');
  const flightDocs = flights.map(f => ({
    id: f.id || '',
    airline: f.airline || '',
    flightNo: f.flightNo || '',
    route: f.route || '',
    arrival: f.arrival || '',
    departure: f.departure || '',
  }));
  results.flights = await batchWrite('flights', flightDocs, f => f.id);

  // 5. Map settings
  console.log('Seeding map settings...');
  try {
    await setDoc(doc(db, 'settings', 'map'), {
      zoom: 1,
      opacity: 1,
      cardSize: 42,
      locked: false,
    });
    console.log('  settings/map ✓');
  } catch (e) {
    console.error('  settings/map FAILED:', e.message);
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log('');
  console.log(`=== Seed complete in ${elapsed}s ===`);
  console.log(`  Stands:         ${results.stands.written}/${stands.length}`);
  console.log(`  Airlines:       ${results.airlines.written}/${airlines.length}`);
  console.log(`  Aircraft Types: ${results.aircraftTypes.written}/${aircraftTypes.length}`);
  console.log(`  Flights:        ${results.flights.written}/${flights.length}`);
  console.log(`  Settings:       1`);

  const totalErrors = Object.values(results).reduce((s, r) => s + r.errors, 0);
  if (totalErrors > 0) {
    console.log(`\n  ⚠ ${totalErrors} total errors — check output above`);
  } else {
    console.log(`\n  ✓ Zero errors — all documents written successfully`);
  }
}

seed()
  .then(() => { console.log('\nDone! Firestore is ready.'); process.exit(0); })
  .catch(err => { console.error('\nSeed FAILED:', err.message || err); process.exit(1); });
