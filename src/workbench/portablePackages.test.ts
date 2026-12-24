import { describe, expect, it } from 'vitest';

// The packages must also run outside this web page (the VS Code extension), so what
// depends on the page comes from its host: see webHost.ts.
const WEB_ONLY: Array<[RegExp, string]> = [
  [/\b(local|session)Storage\b/, 'use ctx.settings'],
  [/file-saver|createObjectURL|\.download\s*=/, 'use ctx.shell.files.save'],
  [/import\.meta\.env/, 'take the value from the host'],
  [/\bnew (Shared)?Worker\(/, 'let the host create the worker'],
  [/\blocation\.(href|origin|host|hostname|pathname|search|hash|assign|replace|reload)\b/, 'take the address from the host'],
  [/(fetch|importScripts)\(\s*['"`]/, 'take the address from the host'],
];

const sources = import.meta.glob<string>(
  [
    '/packages/*/{src,pyodide}/**/*.{js,jsx,ts,tsx}',
    '!/packages/**/*.test.*',
    '!/packages/ide-plugin-api/src/testing/**',
  ],
  { query: '?raw', import: 'default', eager: true },
);

function problems(files: Record<string, string>): string[] {
  return Object.entries(files).flatMap(([file, text]) =>
    text.split('\n').flatMap((line, index) =>
      /^\s*(\/\/|\*|\/\*)/.test(line)
        ? []
        : WEB_ONLY.filter(([pattern]) => pattern.test(line)).map(
            ([, advice]) => `${file}:${index + 1} ${advice}: ${line.trim()}`,
          ),
    ),
  );
}

describe('packages', () => {
  it('do not depend on the web page', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(40);
    expect(problems(sources)).toEqual([]);
  });

  it('are checked for each kind of dependency', () => {
    const lines = [
      "localStorage.getItem('a')",
      "import { saveAs } from 'file-saver'",
      'link.download = name',
      'import.meta.env.BASE_URL',
      'new Worker(url)',
      'window.location.href',
      "fetch('assets/a.zip')",
    ];
    expect(problems({ 'a.js': lines.join('\n') })).toHaveLength(lines.length);
  });
});
