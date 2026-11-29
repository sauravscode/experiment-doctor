import { describe, expect, it } from 'vitest';
import { createProgram } from '../src/cli.js';
import { VERSION } from '../src/version.js';

describe('createProgram', () => {
  it('builds the expdoctor program with the scaffold version', () => {
    const program = createProgram();

    expect(program.name()).toBe('expdoctor');
    expect(program.version()).toBe(VERSION);
    expect(program.version()).toBe('0.1.0');
  });

  it('registers the scan, check and simulate subcommands', () => {
    const program = createProgram();

    expect(program.commands.map((command) => command.name())).toEqual([
      'scan',
      'check',
      'simulate',
    ]);
  });

  it('gives scan a --format option and check a --no-scan option', () => {
    const program = createProgram();
    const scan = program.commands.find((command) => command.name() === 'scan');
    const check = program.commands.find((command) => command.name() === 'check');

    expect(scan?.options.some((option) => option.flags.includes('--format'))).toBe(true);
    expect(check?.options.some((option) => option.flags.includes('--no-scan'))).toBe(true);
  });
});
