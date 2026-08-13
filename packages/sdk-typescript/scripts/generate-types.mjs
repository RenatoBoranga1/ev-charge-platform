import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const document = JSON.parse(await readFile(new URL('../openapi/public-api-v1.json', import.meta.url), 'utf8'));
const operations = Object.entries(document.paths).flatMap(([path, methods]) =>
  Object.entries(methods).map(([method, operation]) => ({ method: method.toUpperCase(), operationId: operation.operationId, path })),
);
const output = `// Generated from openapi/public-api-v1.json. Do not edit manually.\nexport const publicApiOperations = ${JSON.stringify(operations, null, 2)} as const;\n`;
await writeFile(new URL('../src/generated/operations.ts', import.meta.url), output);
console.log(`Generated ${operations.length} Public API operations from ${root}`);
