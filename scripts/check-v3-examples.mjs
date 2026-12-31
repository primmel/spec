#!/usr/bin/env node
// The v3 examples' canonical LML profile gate: every v3-* example package
// is a canonical LML profile package (MN 115) and must satisfy the canonical
// LML profile contract: the LML prologue, the profile requirement, the
// reserved primmel namespace, the closed top-level grammar (no legacy
// top-level keyword), primmel::Package manifests, qualified profile
// instance types, and structured primmel::Expression values.
//
// This gate validates the canonical LML profile fixtures directly (MN 115
// clause 7, 9, 10, 13); the legacy kernel parser is a migration-window
// compatibility reader (MN 115 clause 12), not the interchange authority.
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const LML_TOP = new Set([
  'lml', 'require', 'namespace', 'models', 'package', 'class', 'enum',
  'data_type', 'primitive', 'association', 'mapping', 'string_format',
  'view', 'instance', 'instances', 'include',
]);

// Legacy-only top-level keywords (MN 114 Annex A + special declarations):
// never top-level in a canonical LML profile document (MN 115 PRFL-004).
const LEGACY_ONLY = new Set([
  'activity_archetype', 'application_declaration', 'approval',
  'artifact_definition', 'artifact_instance', 'aspect', 'attestation',
  'attribute_definition', 'behavior', 'calculation', 'calculation_context',
  'canvas', 'capability', 'certificate_template', 'check', 'comment',
  'common_test_condition', 'competence_kind', 'conformance_class',
  'conformance_test', 'connector_profile', 'constraint', 'data_registry',
  'dataspace', 'datum', 'decision_rule', 'declaration_gate',
  'declaration_kind', 'dimension', 'discrepancy_record', 'document_module',
  'document_precedence', 'dual', 'uncertainty_budget', 'evaluation_dimensions',
  'evaluation_profile', 'exclusive_gateway', 'figure', 'form', 'formula_note',
  'framework_document', 'governance_organ', 'identity_slot',
  'informative_annex', 'instrument', 'invariant', 'lab_selection_criterion',
  'link', 'locator', 'map_profile', 'measurement', 'monitor', 'note',
  'part_annex', 'participant_kind', 'passport', 'policy', 'predicate',
  'process', 'promise_set', 'provision', 'quantity_register',
  'reference_material', 'requirement', 'requirement_class', 'role',
  'sample_selection_rule', 'scheme_activity_kind', 'scheme_definition',
  'scheme_lifecycle', 'scheme_type', 'signalcatch', 'specimen_governance_rule',
  'start', 'state_machine', 'subform', 'subject', 'symbol', 'table', 'term',
  'test_point_set', 'test_report_checklist', 'test_report_skeleton',
  'test_sequence', 'text', 'timer', 'variable', 'verdict',
  'verification_pathway', 'view_profile', 'root', 'version', 'metadata',
]);

// Strip // and /* */ comments while preserving quoted strings.
function stripComments(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'") {
      const q = c;
      out += c;
      i++;
      while (i < src.length) {
        out += src[i];
        if (src[i] === '\\') { i++; if (i < src.length) out += src[i]; }
        else if (src[i] === q) { i++; break; }
        i++;
      }
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

// Return lines at brace depth 0 (quotes aware), with the depth-at-line-start.
function topLevelHeads(text) {
  const heads = [];
  let depth = 0;
  let i = 0;
  let lineStart = true;
  let line = '';
  const flush = () => {
    if (depth === 0) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_:-]*)(.*)$/s);
      if (m && line.trim() !== '' && !line.trim().startsWith('//')) {
        heads.push({ word: m[1], rest: m[2] });
      }
    }
    line = '';
  };
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'") {
      const q = c;
      line += c;
      i++;
      while (i < text.length) {
        line += text[i];
        if (text[i] === '\\') { i++; if (i < text.length) line += text[i]; }
        else if (text[i] === q) { i++; break; }
        i++;
      }
      continue;
    }
    if (c === '{') { depth++; line += c; i++; continue; }
    if (c === '}') { depth--; line += c; i++; continue; }
    if (c === '\n') { flush(); i++; continue; }
    line += c;
    i++;
  }
  flush();
  return heads;
}

function checkDoc(file, src) {
  const problems = [];
  const text = stripComments(src);
  if (!/^\s*lml\s+"1\.0"/.test(text)) {
    problems.push('missing `lml "1.0"` prologue');
  }
  if (!/require\s+"primmel\/1\.0"/.test(text)) {
    problems.push('missing `require "primmel/1.0"`');
  }
  if (!/namespace\s+primmel\s*\{[^}]*uri\s+"urn:primmel:vocab:"[^}]*prefix\s+"primmel"/s.test(text)) {
    problems.push('missing reserved `primmel` namespace (uri urn:primmel:vocab:, prefix primmel)');
  }
  const heads = topLevelHeads(text);
  for (const h of heads) {
    const w = h.word;
    if (LEGACY_ONLY.has(w)) {
      problems.push(`legacy top-level keyword \`${w}\` (PRFL-004)`);
      continue;
    }
    if (w.includes('::')) {
      // Class-instance shorthand: `primmel::Package "id" { ... }`.
      if (!/^[A-Za-z_][\w-]*::[A-Za-z_][\w-]*\s+"[^"]*"\s*\{/.test(h.rest + ' {')) {
        // Accept if rest contains a quoted name before the opening brace.
        if (!/^\s*"[^"]*"\s*\{/.test(h.rest)) {
          problems.push(`malformed qualified instance head \`${h.word}\``);
        }
      }
      continue;
    }
    if (!LML_TOP.has(w)) {
      problems.push(`unexpected top-level token \`${w}\` (not LML core or a profile class)`);
      continue;
    }
    if (w === 'instance') {
      if (!/^\s*"[^"]+"\s+(?:[A-Za-z_][\w-]*::)?[A-Za-z_][\w-]*/.test(h.rest)) {
        problems.push(`instance without a qualified profile type: ${h.rest.slice(0, 60).trim()}`);
      } else if (!/^\s*"[^"]+"\s+[A-Za-z_][\w-]*::[A-Za-z_][\w-]*/.test(h.rest)) {
        problems.push(`instance type is not a profile class (expected primmel::<Class>): ${h.rest.slice(0, 60).trim()}`);
      }
    }
  }
  // Structured expressions: any primmel::Expression instance must carry a
  // dialect and a source value.
  const exprRe = /instance\s+primmel::Expression\s*\{([\s\S]*?)\n\s*\}/g;
  let m;
  while ((m = exprRe.exec(text)) !== null) {
    if (!/dialect\s*=/.test(m[1])) problems.push('primmel::Expression missing dialect');
    if (!/source\s*=/.test(m[1])) problems.push('primmel::Expression missing source');
  }
  // primmel::Ref instances carry predicate and target.
  const refRe = /instance\s+primmel::Ref\s*\{([\s\S]*?)\n\s*\}/g;
  while ((m = refRe.exec(text)) !== null) {
    if (!/predicate\s*=/.test(m[1])) problems.push('primmel::Ref missing predicate');
    if (!/target\s*=/.test(m[1])) problems.push('primmel::Ref missing target');
  }
  return problems;
}

function annexAKeywords() {
  const annex = readFileSync(join(ROOT, 'sources/language-v3/sections/90-annex-a-constructs.adoc'), 'utf8');
  const kws = [...annex.matchAll(/^\|`([a-z_]+)`/gm)].map(x => x[1]);
  return new Set(kws.filter(k => !['root', 'version', 'metadata', 'package'].includes(k)));
}

function mappingKeywords() {
  const map = readFileSync(join(ROOT, 'sources/canonical-lml-profile/sections/07-construct-mapping.adoc'), 'utf8');
  return new Set([...map.matchAll(/^\|`([a-z_]+)` \|/gm)].map(x => x[1]));
}

const errors = [];
const annexA = annexAKeywords();
const mapped = mappingKeywords();
for (const k of annexA) {
  if (!mapped.has(k)) errors.push(`construct \`${k}\` is missing from the MN 115 clause 7 mapping table`);
}

const examples = readdirSync(join(ROOT, 'examples')).filter(e => /^v3-/.test(e));
if (examples.length === 0) {
  console.error('check-v3-examples: no v3-* examples found');
  process.exit(2);
}

const packageIds = new Map();
for (const e of examples.sort()) {
  const dir = join(ROOT, 'examples', e);
  const manifest = join(dir, 'package.primmel');
  if (!existsSync(manifest)) continue;
  const text = readFileSync(manifest, 'utf8');
  const m = text.match(/instance\s+"([^"]+)"\s+primmel::Package\b/);
  if (!m) {
    errors.push(`${e}/package.primmel: manifest is not a primmel::Package canonical LML instance`);
  } else {
    packageIds.set(m[1], dir);
  }
  const files = [];
  const walk = d => {
    for (const ent of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk(dir);
  for (const f of files) {
    const rel = f.slice(ROOT.length + 1);
    if (!/\.(lml)$/.test(f) && !f.endsWith('/package.primmel')) {
      if (!/README|\.md$|\.adoc$/.test(f)) {
        errors.push(`${rel}: non-canonical file in a canonical package (expected .lml)`);
      }
    }
  }
  for (const f of [manifest, ...files.filter(f => f.endsWith('.lml'))]) {
    const probs = checkDoc(f, readFileSync(f, 'utf8'));
    for (const p of probs) errors.push(`${f.slice(ROOT.length + 1)}: ${p}`);
  }
}

// Composition: every package `uses` id resolves to a sibling v3-* package.
for (const [id, dir] of packageIds) {
  const text = readFileSync(join(dir, 'package.primmel'), 'utf8');
  const uses = [...text.matchAll(/instance\s+primmel::Use\s*\{[^}]*id\s*=\s*"([^"]+)"/gs)].map(x => x[1]);
  for (const u of uses) {
    if (!packageIds.has(u)) errors.push(`${dir.slice(ROOT.length + 1)}: uses \`${u}\` does not resolve to a v3-* example package`);
  }
}

if (errors.length === 0) {
  for (const e of examples.sort()) {
    if (existsSync(join(ROOT, 'examples', e, 'package.primmel'))) {
      console.log(`  ✓ ${e}: canonical LML profile package`);
    }
  }
  console.log(`v3 examples: ${examples.length} canonical LML profile package(s), all clean; mapping covers ${annexA.size} constructs`);
  process.exit(0);
} else {
  for (const e of errors) console.error(`✗ ${e}`);
  console.error(`v3 examples: ${errors.length} problem(s)`);
  process.exit(1);
}
