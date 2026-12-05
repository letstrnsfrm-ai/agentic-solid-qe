/**
 * Operational QE Ontology — Epistemic Provenance & Environment Contract Validator/Summarizer.
 * Zero external runtime dependencies.
 */
import {
  CLASS_REGEX,
  DATE_REGEX,
  ID_REGEX,
  PERSONA_REGEX,
  VALID_CLEANUP_STRATEGIES,
  VALID_CONFIDENCES,
  VALID_ENV_TYPES,
  VALID_HTTP_METHODS,
  VALID_PROVENANCE_SOURCES,
  checkKeys,
} from './core.mjs';

const VALID_PROVENANCE_KEYS = new Set(['confidence', 'source', 'verifiedBy', 'verifiedAt', 'evidence']);
const VALID_ENV_CONTRACT_KEYS = new Set([
  'environmentType',
  'syntheticData',
  'protectedRecords',
  'personaMatrix',
  'seederRecipes',
]);
const VALID_SYNTHETIC_DATA_KEYS = new Set(['prefix', 'emailDomain', 'cleanupStrategy']);
const VALID_PROTECTED_RECORD_KEYS = new Set(['entity', 'identifier', 'reason']);
const VALID_PERSONA_MATRIX_KEYS = new Set([
  'persona',
  'description',
  'allowedActions',
  'deniedActions',
  'preconditions',
]);
const VALID_SEEDER_RECIPE_KEYS = new Set([
  'entity',
  'createEndpoint',
  'teardownEndpoint',
  'seederClass',
  'notes',
]);
const VALID_API_ENDPOINT_KEYS = new Set(['method', 'pathPattern']);

export function validateProvenance(prov, label, errors) {
  if (!prov || typeof prov !== 'object' || Array.isArray(prov)) {
    errors.push(`${label}.provenance must be an object.`);
    return;
  }
  const pLabel = `${label}.provenance`;
  checkKeys(prov, VALID_PROVENANCE_KEYS, pLabel, errors);
  if (!VALID_CONFIDENCES.has(prov.confidence)) {
    errors.push(
      `${pLabel}.confidence '${prov.confidence}' must be one of ${[...VALID_CONFIDENCES].join(', ')}.`
    );
  }
  if (!VALID_PROVENANCE_SOURCES.has(prov.source)) {
    errors.push(
      `${pLabel}.source '${prov.source}' must be one of ${[...VALID_PROVENANCE_SOURCES].join(', ')}.`
    );
  }
  if (prov.verifiedBy !== undefined && (typeof prov.verifiedBy !== 'string' || !prov.verifiedBy.trim() || prov.verifiedBy.length > 64)) {
    errors.push(`${pLabel}.verifiedBy must be a non-empty string (<= 64 chars).`);
  }
  if (prov.verifiedAt !== undefined && (typeof prov.verifiedAt !== 'string' || !DATE_REGEX.test(prov.verifiedAt))) {
    errors.push(`${pLabel}.verifiedAt '${prov.verifiedAt}' must match YYYY-MM-DD.`);
  }
  if (prov.evidence !== undefined && (typeof prov.evidence !== 'string' || !prov.evidence.trim() || prov.evidence.length > 300)) {
    errors.push(`${pLabel}.evidence must be a non-empty string (<= 300 chars).`);
  }
}

function validateEndpoint(ep, label, errors) {
  if (!ep || typeof ep !== 'object' || Array.isArray(ep)) {
    errors.push(`${label} must be an object.`);
    return;
  }
  checkKeys(ep, VALID_API_ENDPOINT_KEYS, label, errors);
  if (!VALID_HTTP_METHODS.has(ep.method)) {
    errors.push(`${label}.method '${ep.method}' must be one of ${[...VALID_HTTP_METHODS].join(', ')}.`);
  }
  if (typeof ep.pathPattern !== 'string' || !ep.pathPattern.trim()) {
    errors.push(`${label}.pathPattern must be a non-empty string.`);
  }
}

export function validateEnvironmentContract(
  envContract,
  { entityMap, actionMap, srcClasses = null, checkSrcSymbols = false, label = '[environmentContract]', errors, warnings }
) {
  if (envContract === undefined) return;
  const eLabel = `${label} environmentContract`;
  if (!envContract || typeof envContract !== 'object' || Array.isArray(envContract)) {
    errors.push(`${eLabel} must be an object.`);
    return;
  }
  checkKeys(envContract, VALID_ENV_CONTRACT_KEYS, eLabel, errors);

  if (envContract.environmentType !== undefined && !VALID_ENV_TYPES.has(envContract.environmentType)) {
    errors.push(
      `${eLabel}.environmentType '${envContract.environmentType}' must be one of ${[...VALID_ENV_TYPES].join(', ')}.`
    );
  }

  if (envContract.syntheticData !== undefined) {
    const sd = envContract.syntheticData;
    const sdLabel = `${eLabel}.syntheticData`;
    if (!sd || typeof sd !== 'object' || Array.isArray(sd)) {
      errors.push(`${sdLabel} must be an object.`);
    } else {
      checkKeys(sd, VALID_SYNTHETIC_DATA_KEYS, sdLabel, errors);
      if (sd.prefix !== undefined && (typeof sd.prefix !== 'string' || !sd.prefix.trim() || sd.prefix.length > 32)) {
        errors.push(`${sdLabel}.prefix must be a non-empty string (<= 32 chars).`);
      }
      if (sd.emailDomain !== undefined && (typeof sd.emailDomain !== 'string' || sd.emailDomain.trim().length < 3 || sd.emailDomain.length > 128)) {
        errors.push(`${sdLabel}.emailDomain must be 3..128 characters.`);
      }
      if (sd.cleanupStrategy !== undefined && !VALID_CLEANUP_STRATEGIES.has(sd.cleanupStrategy)) {
        errors.push(
          `${sdLabel}.cleanupStrategy '${sd.cleanupStrategy}' must be one of ${[...VALID_CLEANUP_STRATEGIES].join(', ')}.`
        );
      }
    }
  }

  if (envContract.protectedRecords !== undefined) {
    if (!Array.isArray(envContract.protectedRecords)) {
      errors.push(`${eLabel}.protectedRecords must be an array.`);
    } else {
      envContract.protectedRecords.forEach((rec, idx) => {
        const rLabel = `${eLabel}.protectedRecords[${idx}]`;
        if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
          errors.push(`${rLabel} must be an object.`);
          return;
        }
        checkKeys(rec, VALID_PROTECTED_RECORD_KEYS, rLabel, errors);
        if (typeof rec.entity !== 'string' || !ID_REGEX.test(rec.entity) || !entityMap.has(rec.entity)) {
          errors.push(`${rLabel}.entity '${rec.entity}' does not reference a defined entity.`);
        }
        if (typeof rec.identifier !== 'string' || !rec.identifier.trim() || rec.identifier.length > 128) {
          errors.push(`${rLabel}.identifier must be a non-empty string (<= 128 chars).`);
        }
      });
    }
  }

  if (envContract.personaMatrix !== undefined) {
    if (!Array.isArray(envContract.personaMatrix)) {
      errors.push(`${eLabel}.personaMatrix must be an array.`);
    } else {
      envContract.personaMatrix.forEach((pm, idx) => {
        const pLabel = `${eLabel}.personaMatrix[${idx}]`;
        if (!pm || typeof pm !== 'object' || Array.isArray(pm)) {
          errors.push(`${pLabel} must be an object.`);
          return;
        }
        checkKeys(pm, VALID_PERSONA_MATRIX_KEYS, pLabel, errors);
        if (typeof pm.persona !== 'string' || !PERSONA_REGEX.test(pm.persona)) {
          errors.push(`${pLabel}.persona '${pm.persona}' must match ^[a-z0-9_-]+$.`);
        }
        const allowed = new Set();
        const denied = new Set();
        for (const [field, bucket] of [['allowedActions', allowed], ['deniedActions', denied]]) {
          if (pm[field] === undefined) continue;
          if (!Array.isArray(pm[field])) {
            errors.push(`${pLabel}.${field} must be an array.`);
            continue;
          }
          for (const actId of pm[field]) {
            if (typeof actId !== 'string' || !actionMap.has(actId)) {
              errors.push(`${pLabel}.${field} references unknown action '${actId}'.`);
            } else {
              bucket.add(actId);
            }
          }
        }
        for (const actId of allowed) {
          if (denied.has(actId)) {
            errors.push(`${pLabel} lists action '${actId}' in both allowedActions and deniedActions.`);
          }
        }
        if (pm.preconditions !== undefined && !Array.isArray(pm.preconditions)) {
          errors.push(`${pLabel}.preconditions must be an array.`);
        }
      });
    }
  }

  if (envContract.seederRecipes !== undefined) {
    if (!Array.isArray(envContract.seederRecipes)) {
      errors.push(`${eLabel}.seederRecipes must be an array.`);
    } else {
      envContract.seederRecipes.forEach((sr, idx) => {
        const sLabel = `${eLabel}.seederRecipes[${idx}]`;
        if (!sr || typeof sr !== 'object' || Array.isArray(sr)) {
          errors.push(`${sLabel} must be an object.`);
          return;
        }
        checkKeys(sr, VALID_SEEDER_RECIPE_KEYS, sLabel, errors);
        if (typeof sr.entity !== 'string' || !entityMap.has(sr.entity)) {
          errors.push(`${sLabel}.entity '${sr.entity}' does not reference a defined entity.`);
        }
        if (sr.createEndpoint !== undefined) validateEndpoint(sr.createEndpoint, `${sLabel}.createEndpoint`, errors);
        if (sr.teardownEndpoint !== undefined) validateEndpoint(sr.teardownEndpoint, `${sLabel}.teardownEndpoint`, errors);
        if (sr.seederClass !== undefined) {
          if (typeof sr.seederClass !== 'string' || !CLASS_REGEX.test(sr.seederClass)) {
            errors.push(`${sLabel}.seederClass '${sr.seederClass}' is not a valid TypeScript class identifier.`);
          } else if (checkSrcSymbols && srcClasses && Object.keys(srcClasses).length > 0 && !Object.hasOwn(srcClasses, sr.seederClass)) {
            warnings.push(`${sLabel}.seederClass '${sr.seederClass}' is not yet compiled in src/ (recipe stub).`);
          }
        }
      });
    }
  }
}

export function summarizeOntologyEpistemics(ontology) {
  const counts = { observed: 0, hypothesis: 0, confirmed: 0, disputed: 0, legacyUnmarked: 0 };
  if (!ontology || typeof ontology !== 'object') {
    return {
      ...counts,
      hasEnvironmentContract: false,
      protectedRecordCount: 0,
      personaRuleCount: 0,
      seederRecipeCount: 0,
    };
  }
  const tally = (rec) => {
    const conf = rec?.provenance?.confidence;
    if (conf && Object.hasOwn(counts, conf)) counts[conf] += 1;
    else counts.legacyUnmarked += 1;
  };
  for (const ent of Array.isArray(ontology.entities) ? ontology.entities : []) {
    tally(ent);
    for (const tr of Array.isArray(ent?.transitions) ? ent.transitions : []) tally(tr);
  }
  for (const lnk of Array.isArray(ontology.links) ? ontology.links : []) tally(lnk);
  for (const act of Array.isArray(ontology.actions) ? ontology.actions : []) tally(act);
  for (const inv of Array.isArray(ontology.invariants) ? ontology.invariants : []) tally(inv);

  const ec = ontology.environmentContract;
  return {
    ...counts,
    hasEnvironmentContract: Boolean(ec && typeof ec === 'object'),
    protectedRecordCount: Array.isArray(ec?.protectedRecords) ? ec.protectedRecords.length : 0,
    personaRuleCount: Array.isArray(ec?.personaMatrix) ? ec.personaMatrix.length : 0,
    seederRecipeCount: Array.isArray(ec?.seederRecipes) ? ec.seederRecipes.length : 0,
  };
}
