/**
 * Replaces every occurrence of each secret (length >= 8) with `***`.
 * Uses literal split/join so the secrets are never interpreted as regex.
 */
export function redact(text: string, secrets: readonly (string | undefined)[]): string {
  let output = text;
  for (const secret of secrets) {
    if (secret !== undefined && secret.length >= 8) {
      output = output.split(secret).join('***');
    }
  }
  return output;
}
