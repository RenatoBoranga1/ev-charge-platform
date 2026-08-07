const DESTRUCTIVE_PATTERNS = [
  { code: 'DROP_OBJECT', pattern: /\bDROP\s+(?:TABLE|SCHEMA|TYPE)\b/i },
  { code: 'DROP_COLUMN', pattern: /\bALTER\s+TABLE[\s\S]*?\bDROP\s+COLUMN\b/i },
  { code: 'TRUNCATE', pattern: /\bTRUNCATE(?:\s+TABLE)?\b/i },
  {
    code: 'ALTER_COLUMN_TYPE',
    pattern: /\bALTER\s+TABLE[\s\S]*?\bALTER\s+COLUMN[\s\S]*?\bTYPE\b/i,
  },
  {
    code: 'RENAME_SCHEMA_OBJECT',
    pattern: /\bALTER\s+(?:TABLE|TYPE)[\s\S]*?\bRENAME\s+(?:COLUMN\s+|TO\s+)/i,
  },
  {
    code: 'SET_NOT_NULL',
    pattern: /\bALTER\s+TABLE[\s\S]*?\bALTER\s+COLUMN[\s\S]*?\bSET\s+NOT\s+NULL\b/i,
  },
];

function stripComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
}

export function findDestructiveMigrationOperations(sql) {
  const executableSql = stripComments(sql);
  return DESTRUCTIVE_PATTERNS.filter(({ pattern }) => pattern.test(executableSql)).map(
    ({ code }) => code,
  );
}

export function evaluateMigrationFiles(files) {
  return files.flatMap(({ path, sql }) =>
    findDestructiveMigrationOperations(sql).map((operation) => ({ path, operation })),
  );
}
