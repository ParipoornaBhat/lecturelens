/**
 * Safe redirect destination helper.
 * Prevents open redirect attacks (e.g. /\evil.com, //evil.com, /%5Cevil.com, https://evil.com)
 * by verifying the resolved URL origin strictly matches appUrl.
 */
export function safeNext(
  next: string | null | undefined,
  appUrl: string,
): string | null {
  if (!next || typeof next !== "string") {
    return null;
  }

  const trimmed = next.trim();
  if (!trimmed) {
    return null;
  }

  // Reject literal backslashes (\) or encoded backslashes (%5C / %5c)
  if (trimmed.includes("\\") || /%5c/i.test(trimmed)) {
    return null;
  }

  // Reject ASCII control characters (\x00-\x1F, \x7F)
  if (/[\x00-\x1F\x7F]/.test(trimmed)) {
    return null;
  }

  // Reject if URI component decodes to backslash or control characters
  try {
    const decoded = decodeURIComponent(trimmed);
    if (decoded.includes("\\") || /[\x00-\x1F\x7F]/.test(decoded)) {
      return null;
    }
  } catch {
    return null;
  }

  // Reject protocol-relative leading //
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\") || trimmed.startsWith("\\")) {
    return null;
  }

  try {
    const base = new URL(appUrl);
    const resolved = new URL(trimmed, base);

    // Only accept result when url.origin === new URL(appUrl).origin
    if (resolved.origin !== base.origin) {
      return null;
    }

    // Must match protocol (prevent javascript:, data:, etc.)
    if (resolved.protocol !== base.protocol) {
      return null;
    }

    const path = `${resolved.pathname}${resolved.search}${resolved.hash}`;
    if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\") || path.includes("\\")) {
      return null;
    }

    return path;
  } catch {
    return null;
  }
}
