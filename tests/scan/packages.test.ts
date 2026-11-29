import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePackageJson, readPackageDependencies } from '../../src/scan/packages.js';

describe('parsePackageJson', () => {
  it('reads all four dependency fields for the four Flagsmith packages and ignores unrelated packages', () => {
    const text = `{
  "name": "demo",
  "version": "1.0.0",
  "dependencies": {
    "@flagsmith/flagsmith": "^12.4.0",
    "@flagsmith/cli": "^2.0.0",
    "react": "^18.0.0"
  },
  "devDependencies": {
    "flagsmith": "^12.4.0",
    "flagsmith-extra": "^1.0.0"
  },
  "peerDependencies": {
    "@flagsmith/nodejs": "^9.1.0"
  },
  "optionalDependencies": {
    "flagsmith-nodejs": "^8.0.0"
  }
}
`;

    expect(parsePackageJson(text, 'pkg/package.json')).toEqual([
      { name: '@flagsmith/flagsmith', range: '^12.4.0', packageJson: 'pkg/package.json', line: 5 },
      { name: 'flagsmith', range: '^12.4.0', packageJson: 'pkg/package.json', line: 10 },
      { name: '@flagsmith/nodejs', range: '^9.1.0', packageJson: 'pkg/package.json', line: 14 },
      { name: 'flagsmith-nodejs', range: '^8.0.0', packageJson: 'pkg/package.json', line: 17 },
    ]);
  });

  it('skips invalid JSON, an array root, null and non-string ranges without throwing', () => {
    expect(parsePackageJson('this is not json {', 'a/package.json')).toEqual([]);
    expect(parsePackageJson('[1, 2, 3]', 'a/package.json')).toEqual([]);
    expect(parsePackageJson('null', 'a/package.json')).toEqual([]);
    expect(parsePackageJson('{"dependencies": {"flagsmith": 123}}', 'a/package.json')).toEqual([]);
    expect(parsePackageJson('{"dependencies": "nope"}', 'a/package.json')).toEqual([]);
    expect(parsePackageJson('{"dependencies": ["flagsmith"]}', 'a/package.json')).toEqual([]);
  });

  it('reports two distinct lines when the same package is listed in two fields', () => {
    const text = `{
  "dependencies": {
    "flagsmith": "^12.4.0"
  },
  "devDependencies": {
    "flagsmith": "^12.4.0"
  }
}
`;

    expect(parsePackageJson(text, 'pkg/package.json')).toEqual([
      { name: 'flagsmith', range: '^12.4.0', packageJson: 'pkg/package.json', line: 3 },
      { name: 'flagsmith', range: '^12.4.0', packageJson: 'pkg/package.json', line: 6 },
    ]);
  });

  it('handles CRLF line endings', () => {
    const text = '{\r\n  "dependencies": {\r\n    "flagsmith": "^12.4.0"\r\n  }\r\n}\r\n';

    expect(parsePackageJson(text, 'pkg/package.json')).toEqual([
      { name: 'flagsmith', range: '^12.4.0', packageJson: 'pkg/package.json', line: 3 },
    ]);
  });

  it('reports line 1 for minified single-line JSON', () => {
    const text =
      '{"dependencies":{"flagsmith":"^12.4.0"},"devDependencies":{"@flagsmith/nodejs":"^9.1.0"}}';

    expect(parsePackageJson(text, 'pkg/package.json')).toEqual([
      { name: 'flagsmith', range: '^12.4.0', packageJson: 'pkg/package.json', line: 1 },
      { name: '@flagsmith/nodejs', range: '^9.1.0', packageJson: 'pkg/package.json', line: 1 },
    ]);
  });

  it('locates the key when the object brace is on a following line', () => {
    const text = `{
  "dependencies":
  {
    "flagsmith": "^12.4.0"
  }
}
`;

    expect(parsePackageJson(text, 'p/package.json')).toEqual([
      { name: 'flagsmith', range: '^12.4.0', packageJson: 'p/package.json', line: 4 },
    ]);
  });
});

describe('readPackageDependencies', () => {
  it('reads nested package.json files from a temp directory and silently skips a missing path', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'expdoctor-packages-'));
    try {
      mkdirSync(path.join(dir, 'sub'), { recursive: true });
      writeFileSync(
        path.join(dir, 'package.json'),
        '{\n  "dependencies": {\n    "flagsmith": "^12.4.0"\n  }\n}',
        'utf8',
      );
      writeFileSync(
        path.join(dir, 'sub', 'package.json'),
        '{\n  "dependencies": {\n    "@flagsmith/nodejs": "^9.1.0"\n  }\n}',
        'utf8',
      );

      const dependencies = await readPackageDependencies(dir, [
        'package.json',
        path.join('sub', 'package.json'),
        path.join('missing', 'package.json'),
      ]);

      expect(dependencies).toEqual([
        { name: 'flagsmith', range: '^12.4.0', packageJson: 'package.json', line: 3 },
        {
          name: '@flagsmith/nodejs',
          range: '^9.1.0',
          packageJson: path.join('sub', 'package.json'),
          line: 3,
        },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
