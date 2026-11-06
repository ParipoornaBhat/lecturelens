import { describe, expect, it } from "vitest";
import { isReadOnlyInstitution, isTrialExpired } from "../../apps/web/src/components/billing/trial-banner";
import { slugifyCollege } from "@lecturelens/core/services/signup";
import { hashToken } from "@lecturelens/core/auth/session";

describe("SaaS Auth & Trial Helpers", () => {
  describe("slugifyCollege", () => {
    it("converts college names into valid URL-friendly slugs", () => {
      expect(slugifyCollege("National Institute of Technology")).toBe("national-institute-of-technology");
      expect(slugifyCollege("St. Xavier's College - Mumbai")).toBe("st-xavier-s-college-mumbai");
      expect(slugifyCollege("   IIT Bombay   ")).toBe("iit-bombay");
      expect(slugifyCollege("!!!")).toBe("college");
    });
  });

  describe("Trial Expiration & Read-Only Checks", () => {
    it("recognizes active trials with future end dates", () => {
      const activeTrial = {
        plan: "pro",
        status: "trial",
        trialEndsAt: new Date(Date.now() + 7 * 86400 * 1000), // 7 days in future
      };
      expect(isTrialExpired(activeTrial)).toBe(false);
      expect(isReadOnlyInstitution(activeTrial)).toBe(false);
    });

    it("recognizes expired trials and marks them read-only", () => {
      const expiredTrial = {
        plan: "pro",
        status: "trial",
        trialEndsAt: new Date(Date.now() - 1000), // expired 1 sec ago
      };
      expect(isTrialExpired(expiredTrial)).toBe(true);
      expect(isReadOnlyInstitution(expiredTrial)).toBe(true);
    });

    it("treats suspended accounts as read-only", () => {
      const suspended = {
        plan: "pro",
        status: "suspended",
        trialEndsAt: null,
      };
      expect(isReadOnlyInstitution(suspended)).toBe(true);
    });

    it("treats active paid subscriptions as non-expired and non-read-only", () => {
      const activePaid = {
        plan: "pro",
        status: "active",
        trialEndsAt: null,
      };
      expect(isTrialExpired(activePaid)).toBe(false);
      expect(isReadOnlyInstitution(activePaid)).toBe(false);
    });
  });

  describe("Invitation Tokens", () => {
    it("deterministically hashes raw invitation tokens using SHA-256", () => {
      const rawToken = "test-invitation-token-12345";
      const hash1 = hashToken(rawToken);
      const hash2 = hashToken(rawToken);
      expect(hash1).toBe(hash2);
      expect(hash1).toMatch(/^[a-f0-9]{64}$/);
    });
  });
});
