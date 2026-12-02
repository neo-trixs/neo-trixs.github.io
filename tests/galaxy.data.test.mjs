// Regression gate: the GALAXY data embedded in index.html must equal the pinned
// registry export in tools/galaxy.expected.json. Hand edits to the map data fail here.
import { readFileSync } from 'node:fs';
import assert from 'node:assert';
import { REPO } from './lib.mjs';

const html = readFileSync(REPO + 'index.html', 'utf8');
const expected = JSON.parse(readFileSync(REPO + 'tools/galaxy.expected.json', 'utf8'));

const m = html.match(/const GALAXY = (\{[\s\S]*?\});\n/);
assert.ok(m, 'index.html has no `const GALAXY = {...};` line');

let actual;
try {
  actual = JSON.parse(m[1]);
} catch (e) {
  assert.fail('GALAXY is not valid JSON: ' + e.message);
}

// canonical form: key order in the JSON file must not matter
const norm = g => JSON.stringify({
  nodes: [...g.nodes].sort((a, b) => a.id.localeCompare(b.id))
    .map(n => [n.id, n.domain, n.layer, [...(n.caps || [])]]),
  edges: [...g.edges].map(e => [...e].sort())
    .sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1])),
});

assert.strictEqual(actual.nodes.length, expected.nodes.length,
  `node count drifted: page ${actual.nodes.length} vs pinned ${expected.nodes.length}`);
assert.strictEqual(actual.edges.length, expected.edges.length,
  `edge count drifted: page ${actual.edges.length} vs pinned ${expected.edges.length}`);
assert.strictEqual(norm(actual), norm(expected),
  'GALAXY data no longer matches tools/galaxy.expected.json — rerun tools/build_galaxy.py');
console.log(`  PASS GALAXY matches pinned export (${actual.nodes.length} nodes, ${actual.edges.length} edges)`);

// every domain must be placeable in one of the four display dimensions
const dims = html.match(/const DOMAIN_XIANG = \{([\s\S]*?)\};/);
assert.ok(dims, 'DOMAIN_XIANG missing');
const mapped = new Set([...dims[1].matchAll(/(\w+)\s*:/g)].map(x => x[1]));
const orphans = [...new Set(actual.nodes.map(n => n.domain))].filter(d => !mapped.has(d));
assert.deepStrictEqual(orphans, [], 'domains with no display dimension: ' + orphans.join(', '));
console.log(`  PASS all ${mapped.size} domains map to a display dimension`);

// shells are the three the scene renders
for (const n of actual.nodes) {
  assert.ok(['l1composite', 'l2orchestrator', 'l3domainservice'].includes(n.layer),
    `unexpected shell "${n.layer}" on ${n.id}`);
}
console.log('  PASS every node uses a rendered layer shell');

console.log('\ngalaxy.data.test.mjs: data gates passed');
