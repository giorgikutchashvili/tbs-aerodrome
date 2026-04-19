const fs = require('fs');

// Read the CSV content from the document attachment (pasted inline)
const csv = fs.readFileSync(__dirname + '/aircraft_raw.csv', 'utf8');

const lines = csv.split('\n').filter(l => l.trim());
const header = lines[0];
console.log('Header:', header);
console.log('Total lines (incl header):', lines.length);

const rows = [];
for (let i = 1; i < lines.length; i++) {
  const line = lines[i].trim();
  if (!line) continue;

  // Handle quoted fields (some descriptions have commas inside quotes)
  const fields = [];
  let field = '';
  let inQuote = false;
  for (let j = 0; j < line.length; j++) {
    const ch = line[j];
    if (ch === '"') { inQuote = !inQuote; continue; }
    if (ch === ',' && !inQuote) { fields.push(field.trim()); field = ''; continue; }
    field += ch;
  }
  fields.push(field.trim());

  const [iataCode, icaoCode, description, category, cls, wingspan, length, active] = fields;

  if (!icaoCode) continue; // skip malformed

  rows.push({
    iataCode: iataCode || '',
    icaoCode: icaoCode || '',
    description: (description || '').replace(/\n/g, ' ').trim(),
    aircraftCategory: category || '',
    class: cls || '',
    wingspan: wingspan ? Number(wingspan) || 0 : 0,
    length: length ? Number(length) || 0 : 0,
    active: (active || 'Yes') === 'Yes',
  });
}

console.log('Parsed aircraft types:', rows.length);

// Write as JS module
let out = '// Aircraft types from TBS Airport Staff Planner Excel export\n';
out += '// Total: ' + rows.length + ' aircraft types\n';
out += '// Fields: iataCode, icaoCode (used as Firestore doc ID), description, aircraftCategory, class, wingspan, length\n\n';
out += 'export const aircraftTypes = [\n';
rows.forEach((r, i) => {
  out += '  ' + JSON.stringify(r) + (i < rows.length - 1 ? ',' : '') + '\n';
});
out += ']\n';

fs.writeFileSync(__dirname + '/../src/data/aircraftTypes.js', out);
console.log('Written to src/data/aircraftTypes.js');

// Stats
const byClass = {};
rows.forEach(r => { byClass[r.class || 'N/A'] = (byClass[r.class || 'N/A'] || 0) + 1; });
console.log('By class:', JSON.stringify(byClass));
