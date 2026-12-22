import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkPkce, isAllowedRedirect, sha256 } from "./oauth";

describe("AI app sign-in", () => {
  it("accepts only the verifier that matches the S256 challenge", () => {
    const verifier = "a".repeat(43);
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    expect(checkPkce(verifier, challenge)).toBe(true);
    expect(checkPkce("b".repeat(43), challenge)).toBe(false);
    expect(checkPkce("short", challenge)).toBe(false);
  });

  it("allows https redirects, and http only on the same computer", () => {
    expect(isAllowedRedirect("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirect("http://localhost:6274/callback")).toBe(true);
    expect(isAllowedRedirect("http://evil.example/callback")).toBe(false);
    expect(isAllowedRedirect("javascript:alert(1)")).toBe(false);
    expect(isAllowedRedirect("https://x.example/cb#frag")).toBe(false);
  });

  it("stores hashes, not the codes themselves", () => {
    expect(sha256("abc")).toHaveLength(64);
    expect(sha256("abc")).not.toContain("abc");
  });
});
