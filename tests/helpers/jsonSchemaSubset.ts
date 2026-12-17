/**
 * A tiny validator for the JSON Schema subset our structured-output schemas
 * use (type, enum, properties, required, additionalProperties: false, items).
 * Test-only: it proves a schema accepts a known-good fixture and rejects
 * drift, without adding a dependency.
 */
type Schema = Record<string, unknown>;

export function validate(schema: Schema, value: unknown, path = '$'): string[] {
  const errors: string[] = [];
  const type = schema.type as string | undefined;

  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(`${path}: ${JSON.stringify(value)} not in enum`);
  }

  switch (type) {
    case 'string':
      if (typeof value !== 'string') errors.push(`${path}: expected string`);
      break;
    case 'integer':
      if (!Number.isInteger(value)) errors.push(`${path}: expected integer`);
      break;
    case 'number':
      if (typeof value !== 'number') errors.push(`${path}: expected number`);
      break;
    case 'boolean':
      if (typeof value !== 'boolean') errors.push(`${path}: expected boolean`);
      break;
    case 'array':
      if (!Array.isArray(value)) {
        errors.push(`${path}: expected array`);
      } else if (schema.items) {
        value.forEach((v, i) => errors.push(...validate(schema.items as Schema, v, `${path}[${i}]`)));
      }
      break;
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        errors.push(`${path}: expected object`);
        break;
      }
      const obj = value as Record<string, unknown>;
      const props = (schema.properties ?? {}) as Record<string, Schema>;
      for (const key of (schema.required ?? []) as string[]) {
        if (!(key in obj)) errors.push(`${path}: missing required ${key}`);
      }
      for (const [key, v] of Object.entries(obj)) {
        if (props[key]) errors.push(...validate(props[key], v, `${path}.${key}`));
        else if (schema.additionalProperties === false) errors.push(`${path}: unexpected property ${key}`);
      }
      break;
    }
    default:
      if (type !== undefined) errors.push(`${path}: validator does not support type ${type}`);
  }
  return errors;
}

/** Keywords the structured-outputs reference lists as unsupported. */
const UNSUPPORTED = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'minItems', 'maxItems', 'uniqueItems', 'pattern'];

/** Every object closes additionalProperties and lists every property as required; no unsupported keywords. */
export function auditStructuredOutputSchema(schema: Schema, path = '$'): string[] {
  const problems: string[] = [];
  for (const key of UNSUPPORTED) {
    if (key in schema) problems.push(`${path}: unsupported keyword ${key}`);
  }
  if (schema.type === 'object') {
    if (schema.additionalProperties !== false) problems.push(`${path}: additionalProperties must be false`);
    const props = (schema.properties ?? {}) as Record<string, Schema>;
    const required = new Set((schema.required ?? []) as string[]);
    for (const [key, child] of Object.entries(props)) {
      if (!required.has(key)) problems.push(`${path}.${key}: not required`);
      problems.push(...auditStructuredOutputSchema(child, `${path}.${key}`));
    }
  }
  if (schema.type === 'array' && schema.items) {
    problems.push(...auditStructuredOutputSchema(schema.items as Schema, `${path}[]`));
  }
  return problems;
}

const SAMPLING = ['temperature', 'top_p', 'top_k'];

/** Request-level parameters these models reject or that this migration must never send. */
export function forbiddenRequestKeys(request: Record<string, unknown>): string[] {
  const found = SAMPLING.filter((k) => k in request);
  if ('thinking' in request) found.push('thinking');
  if ('tool_choice' in request) found.push('tool_choice');
  const last = (request.messages as { role: string }[] | undefined)?.at(-1);
  if (last && last.role !== 'user') found.push('assistant prefill');
  return found;
}
