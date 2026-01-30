import { z } from "zod";

/**
 * Validation result interface
 */
export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Validation mode for skill loading
 */
export type ValidationMode = "strict" | "lenient";

/**
 * Skill name validation rules per Agent Skills spec:
 * - 1-64 characters
 * - Lowercase alphanumeric and hyphens only
 * - Cannot start or end with hyphen
 * - Cannot contain consecutive hyphens (--)
 * - Must match parent directory name
 */
const SKILL_NAME_REGEX = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

/**
 * Validate a skill name according to the Agent Skills specification
 */
export function validateSkillName(name: string): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Check if name is a valid string
  if (name === undefined || name === null || typeof name !== "string") {
    errors.push("Skill name is required and must be a string");
    return { valid: false, errors, warnings };
  }

  // Check length (1-64 characters)
  if (name.length < 1) {
    errors.push("Skill name must be at least 1 character");
  }
  if (name.length > 64) {
    errors.push(`Skill name must be at most 64 characters (got ${name.length})`);
  }

  // Check for uppercase characters
  if (name !== name.toLowerCase()) {
    errors.push("Skill name must be lowercase (no uppercase characters allowed)");
  }

  // Check for invalid characters
  if (!/^[a-z0-9-]*$/.test(name)) {
    errors.push("Skill name may only contain lowercase letters (a-z), numbers (0-9), and hyphens (-)");
  }

  // Check for starting/ending with hyphen
  if (name.startsWith("-")) {
    errors.push("Skill name cannot start with a hyphen");
  }
  if (name.endsWith("-")) {
    errors.push("Skill name cannot end with a hyphen");
  }

  // Check for consecutive hyphens
  if (name.includes("--")) {
    errors.push("Skill name cannot contain consecutive hyphens (--)");
  }

  // Check against full regex pattern
  if (name.length >= 1 && name.length <= 64 && !SKILL_NAME_REGEX.test(name)) {
    // Only add this if other checks didn't catch the issue
    if (errors.length === 0) {
      errors.push("Skill name does not match required pattern");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Zod schema for skill metadata validation
 */
export const SkillMetadataSchema = z.object({
  name: z.string().min(1).max(64),
  description: z.string().min(1).max(1024),
  license: z.string().optional(),
  compatibility: z.string().max(500).optional(),
  metadata: z.record(z.string(), z.string()).optional(),
  allowedTools: z.string().optional(),
});

/**
 * Raw frontmatter before validation (allows 'allowed-tools' key)
 */
export interface RawFrontmatter {
  name?: unknown;
  description?: unknown;
  license?: unknown;
  compatibility?: unknown;
  metadata?: unknown;
  "allowed-tools"?: unknown;
  allowedTools?: unknown;
  [key: string]: unknown;
}

/**
 * Validated skill metadata
 */
export interface SkillMetadata {
  name: string;
  description: string;
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
  allowedTools?: string;
}

/**
 * Validate skill metadata according to the Agent Skills specification
 */
export function validateSkillMetadata(
  frontmatter: RawFrontmatter,
  directoryName?: string
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Validate name field
  if (!frontmatter.name) {
    errors.push("Missing required field: name");
  } else if (typeof frontmatter.name !== "string") {
    errors.push("Field 'name' must be a string");
  } else {
    const nameResult = validateSkillName(frontmatter.name);
    errors.push(...nameResult.errors);
    warnings.push(...nameResult.warnings);

    // Check if name matches directory
    if (directoryName && frontmatter.name !== directoryName) {
      errors.push(
        `Skill name '${frontmatter.name}' must match directory name '${directoryName}'`
      );
    }
  }

  // Validate description field
  if (!frontmatter.description) {
    errors.push("Missing required field: description");
  } else if (typeof frontmatter.description !== "string") {
    errors.push("Field 'description' must be a string");
  } else {
    if (frontmatter.description.length < 1) {
      errors.push("Description must be at least 1 character");
    }
    if (frontmatter.description.length > 1024) {
      errors.push(
        `Description must be at most 1024 characters (got ${frontmatter.description.length})`
      );
    }
  }

  // Validate optional license field
  if (frontmatter.license !== undefined && typeof frontmatter.license !== "string") {
    errors.push("Field 'license' must be a string if provided");
  }

  // Validate optional compatibility field
  if (frontmatter.compatibility !== undefined) {
    if (typeof frontmatter.compatibility !== "string") {
      errors.push("Field 'compatibility' must be a string if provided");
    } else if (frontmatter.compatibility.length > 500) {
      errors.push(
        `Compatibility must be at most 500 characters (got ${frontmatter.compatibility.length})`
      );
    }
  }

  // Validate optional metadata field
  if (frontmatter.metadata !== undefined) {
    if (typeof frontmatter.metadata !== "object" || frontmatter.metadata === null) {
      errors.push("Field 'metadata' must be an object if provided");
    } else {
      for (const [key, value] of Object.entries(frontmatter.metadata)) {
        if (typeof value !== "string") {
          errors.push(`Metadata value for key '${key}' must be a string`);
        }
      }
    }
  }

  // Validate optional allowed-tools field
  const allowedTools = frontmatter["allowed-tools"] ?? frontmatter.allowedTools;
  if (allowedTools !== undefined && typeof allowedTools !== "string") {
    errors.push("Field 'allowed-tools' must be a string if provided");
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Normalize raw frontmatter to SkillMetadata
 * Handles the allowed-tools -> allowedTools conversion
 */
export function normalizeFrontmatter(raw: RawFrontmatter): SkillMetadata {
  const result: SkillMetadata = {
    name: raw.name as string,
    description: raw.description as string,
  };

  if (raw.license !== undefined) {
    result.license = raw.license as string;
  }

  if (raw.compatibility !== undefined) {
    result.compatibility = raw.compatibility as string;
  }

  if (raw.metadata !== undefined) {
    result.metadata = raw.metadata as Record<string, string>;
  }

  // Handle both allowed-tools and allowedTools
  const allowedTools = raw["allowed-tools"] ?? raw.allowedTools;
  if (allowedTools !== undefined) {
    result.allowedTools = allowedTools as string;
  }

  return result;
}
