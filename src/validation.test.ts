import { describe, it, expect } from "vitest";
import {
  validateSkillName,
  validateSkillMetadata,
  normalizeFrontmatter,
} from "./validation.js";

describe("validateSkillName", () => {
  describe("valid names", () => {
    it("accepts simple lowercase name", () => {
      const result = validateSkillName("myskill");
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("accepts name with hyphens", () => {
      const result = validateSkillName("my-skill-name");
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("accepts name with numbers", () => {
      const result = validateSkillName("skill123");
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("accepts single character name", () => {
      const result = validateSkillName("a");
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("accepts 64 character name", () => {
      const result = validateSkillName("a".repeat(64));
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
  });

  describe("invalid names", () => {
    it("rejects empty name", () => {
      const result = validateSkillName("");
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("at least 1 character"))).toBe(true);
    });

    it("rejects name over 64 characters", () => {
      const result = validateSkillName("a".repeat(65));
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("at most 64 characters"))).toBe(true);
    });

    it("rejects uppercase characters", () => {
      const result = validateSkillName("MySkill");
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("lowercase"))).toBe(true);
    });

    it("rejects name starting with hyphen", () => {
      const result = validateSkillName("-myskill");
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("cannot start with a hyphen"))).toBe(
        true
      );
    });

    it("rejects name ending with hyphen", () => {
      const result = validateSkillName("myskill-");
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("cannot end with a hyphen"))).toBe(
        true
      );
    });

    it("rejects consecutive hyphens", () => {
      const result = validateSkillName("my--skill");
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("consecutive hyphens"))).toBe(true);
    });

    it("rejects special characters", () => {
      const result = validateSkillName("my_skill");
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("lowercase letters"))).toBe(true);
    });

    it("rejects spaces", () => {
      const result = validateSkillName("my skill");
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("lowercase letters"))).toBe(true);
    });
  });
});

describe("validateSkillMetadata", () => {
  describe("valid metadata", () => {
    it("accepts minimal valid metadata", () => {
      const result = validateSkillMetadata({
        name: "myskill",
        description: "A skill that does things",
      });
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("accepts full metadata", () => {
      const result = validateSkillMetadata({
        name: "myskill",
        description: "A skill that does things",
        license: "MIT",
        compatibility: "Requires Node.js 18+",
        metadata: { author: "test", version: "1.0" },
        "allowed-tools": "Bash(git:*) Read",
      });
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("validates directory name match", () => {
      const result = validateSkillMetadata(
        {
          name: "myskill",
          description: "A skill that does things",
        },
        "myskill"
      );
      expect(result.valid).toBe(true);
    });
  });

  describe("invalid metadata", () => {
    it("rejects missing name", () => {
      const result = validateSkillMetadata({
        description: "A skill",
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("Missing required field: name"))).toBe(
        true
      );
    });

    it("rejects missing description", () => {
      const result = validateSkillMetadata({
        name: "myskill",
      });
      expect(result.valid).toBe(false);
      expect(
        result.errors.some((e) => e.includes("Missing required field: description"))
      ).toBe(true);
    });

    it("rejects description over 1024 characters", () => {
      const result = validateSkillMetadata({
        name: "myskill",
        description: "a".repeat(1025),
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("at most 1024 characters"))).toBe(true);
    });

    it("rejects compatibility over 500 characters", () => {
      const result = validateSkillMetadata({
        name: "myskill",
        description: "A skill",
        compatibility: "a".repeat(501),
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("at most 500 characters"))).toBe(true);
    });

    it("rejects directory name mismatch", () => {
      const result = validateSkillMetadata(
        {
          name: "myskill",
          description: "A skill",
        },
        "different-name"
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("must match directory name"))).toBe(
        true
      );
    });

    it("rejects non-string metadata values", () => {
      const result = validateSkillMetadata({
        name: "myskill",
        description: "A skill",
        metadata: { version: 1.0 as unknown as string },
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("must be a string"))).toBe(true);
    });
  });
});

describe("normalizeFrontmatter", () => {
  it("normalizes allowed-tools to allowedTools", () => {
    const result = normalizeFrontmatter({
      name: "myskill",
      description: "A skill",
      "allowed-tools": "Bash(git:*) Read",
    });
    expect(result.allowedTools).toBe("Bash(git:*) Read");
  });

  it("preserves allowedTools if already present", () => {
    const result = normalizeFrontmatter({
      name: "myskill",
      description: "A skill",
      allowedTools: "Bash(git:*)",
    });
    expect(result.allowedTools).toBe("Bash(git:*)");
  });

  it("copies all optional fields", () => {
    const result = normalizeFrontmatter({
      name: "myskill",
      description: "A skill",
      license: "MIT",
      compatibility: "Node.js 18+",
      metadata: { author: "test" },
    });
    expect(result.license).toBe("MIT");
    expect(result.compatibility).toBe("Node.js 18+");
    expect(result.metadata).toEqual({ author: "test" });
  });
});
