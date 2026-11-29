import type { OutputFormat } from '../config.js';
import type { ReportInput } from './json.js';
import { renderJson } from './json.js';
import { renderText } from './text.js';
import { renderMarkdown } from './markdown.js';
import { renderGithub } from './github.js';

export { renderMarkdown } from './markdown.js';

export interface RenderOptions {
  color: boolean;
  secrets: readonly (string | undefined)[];
  /** github format only: scan root relative to the workspace (see renderGithub). */
  pathPrefix?: string;
}

/** Dispatch to the reporter matching the requested output format. */
export function render(format: OutputFormat, input: ReportInput, opts: RenderOptions): string {
  switch (format) {
    case 'text':
      return renderText(input, { color: opts.color, secrets: opts.secrets });
    case 'json':
      return renderJson(input, { secrets: opts.secrets });
    case 'markdown':
      return renderMarkdown(input, { secrets: opts.secrets });
    case 'github':
      return renderGithub(input, { secrets: opts.secrets, pathPrefix: opts.pathPrefix });
  }
}
