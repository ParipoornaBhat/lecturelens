import { describe, expect, it } from "vitest";
import { safeNext } from "@lecturelens/core/auth/redirect";

describe("safeNext open redirect protection", () => {
  const appUrl = "http://localhost:3000";

  it("rejects malicious redirect payloads", () => {
    // Exact attack vectors specified in requirements
    expect(safeNext("/\\evil.com", appUrl)).toBe("/");
    expect(safeNext("//evil.com", appUrl)).toBe("/");
    expect(safeNext("/%5Cevil.com", appUrl)).toBe("/");
    expect(safeNext("/%5cevil.com", appUrl)).toBe("/");
    expect(safeNext("https://evil.com", appUrl)).toBe("/");

    // Subdomain / authority confusion
    expect(safeNext("https://evil.com/path", appUrl)).toBe("/");
    expect(safeNext("http://attacker.com", appUrl)).toBe("/");
    expect(safeNext("//attacker.com/bypass", appUrl)).toBe("/");
    expect(safeNext("/\\/attacker.com", appUrl)).toBe("/");
    expect(safeNext("\\evil.com", appUrl)).toBe("/");
  });

  it("rejects control characters and CRLF injection", () => {
    expect(safeNext("/dashboard\r\nSet-Cookie: test=1", appUrl)).toBe("/");
    expect(safeNext("/dashboard\nLocation: https://evil.com", appUrl)).toBe("/");
    expect(safeNext("/dashboard%0d%0aInjected", appUrl)).toBe("/");
    expect(safeNext("/dashboard\x00evil", appUrl)).toBe("/");
    expect(safeNext("/dashboard\x1Ftest", appUrl)).toBe("/");
  });

  it("rejects non-http/https protocols", () => {
    expect(safeNext("javascript:alert(1)", appUrl)).toBe("/");
    expect(safeNext("data:text/html,<h1>evil</h1>", appUrl)).toBe("/");
    expect(safeNext("vbscript:msgbox", appUrl)).toBe("/");
  });

  it("allows safe relative and same-origin paths", () => {
    expect(safeNext("/dashboard", appUrl)).toBe("/dashboard");
    expect(safeNext("/classes?tab=active", appUrl)).toBe("/classes?tab=active");
    expect(safeNext("/classes/123#notes", appUrl)).toBe("/classes/123#notes");
    expect(safeNext("http://localhost:3000/dashboard", appUrl)).toBe("/dashboard");
  });

  it("supports custom fallback", () => {
    expect(safeNext(undefined, appUrl, "/home")).toBe("/home");
    expect(safeNext(null, appUrl, "/home")).toBe("/home");
    expect(safeNext("", appUrl, "/home")).toBe("/home");
    expect(safeNext("/\\evil.com", appUrl, "/home")).toBe("/home");
    expect(safeNext("https://evil.com", appUrl, "/home")).toBe("/home");
  });
});
