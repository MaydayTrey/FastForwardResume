// Fails if a file headed for git holds something shaped like a real API key,
// or is a local data or environment file. Run by the pre-commit hook
// (--staged) and by the test suite (all files git would track).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);

// Real keys are long. The short made-up keys in tests do not match.
const KEY_SHAPES = [/sk-ant-[A-Za-z0-9]+-[A-Za-z0-9_-]{60,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/];
const FORBIDDEN_PATHS = [/(^|\/)\.env(\.(?!example$)[^/]*)?$/, /(^|\/)secrets\.json$/, /^data\//, /^uploads\//];

export function findProblems(staged = false) {
  const files = staged
    ? git('diff', '--cached', '--name-only', '--diff-filter=ACMR')
    : git('ls-files', '--cached', '--others', '--exclude-standard');
  const problems = [];
  for (const file of files) {
    if (FORBIDDEN_PATHS.some((p) => p.test(file))) problems.push(`${file}: local data or environment file`);
    let text;
    try {
      text = staged ? execFileSync('git', ['show', `:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 64e6 }) : readFileSync(root + file, 'utf8');
    } catch {
      continue;
    }
    if (KEY_SHAPES.some((p) => p.test(text))) problems.push(`${file}: contains something shaped like a secret key`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = findProblems(process.argv.includes('--staged'));
  if (problems.length > 0) {
    console.error('Refusing: possible secrets found.\n' + problems.map((p) => '  ' + p).join('\n'));
    process.exit(1);
  }
}
