import { readdir, readFile, stat } from "fs/promises";
import { join, extname, basename } from "path";
import { parse as parseYaml } from "yaml";
import {
  validateSkillMetadata,
  normalizeFrontmatter,
  type ValidationMode,
  type ValidationResult,
  type RawFrontmatter,
  type SkillMetadata,
} from "./validation.js";

export type { SkillMetadata, ValidationMode, ValidationResult } from "./validation.js";
export { validateSkillName, validateSkillMetadata } from "./validation.js";

export interface SkillDocument {
  /** Relative path from skill root (e.g., "scripts/extract.py") */
  path: string;
  /** Document type based on directory */
  type: "script" | "reference" | "asset";
  /** MIME type based on extension */
  mimeType: string;
  /** File size in bytes */
  size: number;
}

export interface Skill {
  name: string;
  description: string;
  content: string;
  frontmatter: SkillMetadata;
  path: string;
  /** Additional documents in scripts/, references/, assets/ */
  documents: SkillDocument[];
}

/** Optional directories to scan for documents */
const DOCUMENT_DIRS = ["scripts", "references", "assets"] as const;

/** Map file extensions to MIME types */
function getMimeType(filepath: string): string {
  const ext = extname(filepath).toLowerCase();
  const mimeTypes: Record<string, string> = {
    ".md": "text/markdown",
    ".txt": "text/plain",
    ".py": "text/x-python",
    ".js": "text/javascript",
    ".ts": "text/typescript",
    ".sh": "text/x-shellscript",
    ".bash": "text/x-shellscript",
    ".json": "application/json",
    ".yaml": "text/yaml",
    ".yml": "text/yaml",
    ".xml": "application/xml",
    ".html": "text/html",
    ".css": "text/css",
    ".sql": "text/x-sql",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".pdf": "application/pdf",
  };
  return mimeTypes[ext] || "application/octet-stream";
}

/** Map directory name to document type */
function getDocumentType(dir: string): SkillDocument["type"] {
  switch (dir) {
    case "scripts":
      return "script";
    case "references":
      return "reference";
    case "assets":
      return "asset";
    default:
      return "reference";
  }
}

/**
 * Options for parsing frontmatter
 */
export interface ParseOptions {
  /** Directory name for validation (must match skill name) */
  directoryName?: string;
  /** Validation mode: 'strict' throws on errors, 'lenient' logs warnings */
  validationMode?: ValidationMode;
}

/**
 * Parse YAML frontmatter from a SKILL.md file using proper YAML parsing
 */
function parseFrontmatter(
  content: string,
  options: ParseOptions = {}
): {
  frontmatter: SkillMetadata;
  body: string;
  validationResult: ValidationResult;
} {
  const { directoryName, validationMode = "lenient" } = options;

  // Extract frontmatter block
  const frontmatterRegex = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/;
  const match = content.match(frontmatterRegex);

  if (!match) {
    throw new Error("Invalid SKILL.md format: missing frontmatter delimiters (---)");
  }

  const [, yamlContent, body] = match;

  // Parse YAML using the yaml package
  let rawFrontmatter: RawFrontmatter;
  try {
    rawFrontmatter = parseYaml(yamlContent) as RawFrontmatter;
  } catch (err) {
    throw new Error(
      `Invalid YAML in frontmatter: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!rawFrontmatter || typeof rawFrontmatter !== "object") {
    throw new Error("Frontmatter must be a YAML object");
  }

  // Validate according to Agent Skills spec
  const validationResult = validateSkillMetadata(rawFrontmatter, directoryName);

  if (validationMode === "strict" && !validationResult.valid) {
    throw new Error(
      `Skill validation failed:\n${validationResult.errors.map((e) => `  - ${e}`).join("\n")}`
    );
  }

  // Log warnings in lenient mode
  if (validationMode === "lenient" && !validationResult.valid) {
    for (const error of validationResult.errors) {
      console.error(`Warning: ${error}`);
    }
  }

  // Log all warnings regardless of mode
  for (const warning of validationResult.warnings) {
    console.error(`Warning: ${warning}`);
  }

  // Normalize the frontmatter (handles allowed-tools -> allowedTools)
  const frontmatter = normalizeFrontmatter(rawFrontmatter);

  return {
    frontmatter,
    body: body.trim(),
    validationResult,
  };
}

/**
 * Scan a directory for documents recursively
 */
async function scanDocuments(
  skillPath: string,
  dir: string
): Promise<SkillDocument[]> {
  const documents: SkillDocument[] = [];
  const dirPath = join(skillPath, dir);

  try {
    const entries = await readdir(dirPath, { withFileTypes: true });

    for (const entry of entries) {
      const entryPath = join(dirPath, entry.name);
      const relativePath = `${dir}/${entry.name}`;

      if (entry.isFile()) {
        const stats = await stat(entryPath);
        documents.push({
          path: relativePath,
          type: getDocumentType(dir),
          mimeType: getMimeType(entry.name),
          size: stats.size,
        });
      } else if (entry.isDirectory()) {
        // Recursively scan subdirectories
        const subDocs = await scanDocumentsRecursive(
          skillPath,
          relativePath,
          getDocumentType(dir)
        );
        documents.push(...subDocs);
      }
    }
  } catch {
    // Directory doesn't exist, that's fine
  }

  return documents;
}

/**
 * Recursively scan subdirectories
 */
async function scanDocumentsRecursive(
  skillPath: string,
  relativePath: string,
  type: SkillDocument["type"]
): Promise<SkillDocument[]> {
  const documents: SkillDocument[] = [];
  const fullPath = join(skillPath, relativePath);

  try {
    const entries = await readdir(fullPath, { withFileTypes: true });

    for (const entry of entries) {
      const entryPath = join(fullPath, entry.name);
      const entryRelativePath = `${relativePath}/${entry.name}`;

      if (entry.isFile()) {
        const stats = await stat(entryPath);
        documents.push({
          path: entryRelativePath,
          type,
          mimeType: getMimeType(entry.name),
          size: stats.size,
        });
      } else if (entry.isDirectory()) {
        const subDocs = await scanDocumentsRecursive(
          skillPath,
          entryRelativePath,
          type
        );
        documents.push(...subDocs);
      }
    }
  } catch {
    // Ignore errors
  }

  return documents;
}

/**
 * Options for loading skills
 */
export interface LoadSkillsOptions {
  /** Validation mode: 'strict' throws on errors, 'lenient' logs warnings */
  validationMode?: ValidationMode;
}

/**
 * Load a single skill from a directory
 */
async function loadSkill(
  skillPath: string,
  options: LoadSkillsOptions = {}
): Promise<Skill> {
  const skillMdPath = join(skillPath, "SKILL.md");
  const directoryName = basename(skillPath);
  const content = await readFile(skillMdPath, "utf-8");

  const { frontmatter, body } = parseFrontmatter(content, {
    directoryName,
    validationMode: options.validationMode,
  });

  // Scan for documents in optional directories
  const documents: SkillDocument[] = [];
  for (const dir of DOCUMENT_DIRS) {
    const dirDocs = await scanDocuments(skillPath, dir);
    documents.push(...dirDocs);
  }

  return {
    name: frontmatter.name,
    description: frontmatter.description,
    content: body,
    frontmatter,
    path: skillPath,
    documents,
  };
}

/**
 * Load all skills from a directory
 */
export async function loadSkills(
  skillsDir: string,
  options: LoadSkillsOptions = {}
): Promise<Skill[]> {
  const skills: Skill[] = [];

  try {
    const entries = await readdir(skillsDir, { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const skillPath = join(skillsDir, entry.name);

      try {
        const skill = await loadSkill(skillPath, options);
        skills.push(skill);
      } catch (err) {
        console.error(`Failed to load skill from ${skillPath}:`, err);
      }
    }
  } catch (err) {
    console.error(`Failed to read skills directory ${skillsDir}:`, err);
  }

  return skills;
}

/**
 * Get a skill by name
 */
export function getSkillByName(
  skills: Skill[],
  name: string
): Skill | undefined {
  return skills.find((s) => s.name === name);
}

/**
 * Read a document's content
 */
export async function readDocument(
  skill: Skill,
  documentPath: string
): Promise<string> {
  const fullPath = join(skill.path, documentPath);
  return readFile(fullPath, "utf-8");
}

/**
 * Options for XML generation
 */
export interface GenerateXMLOptions {
  /** Include the location field with absolute path to SKILL.md */
  includeLocation?: boolean;
  /** Custom indentation (default: 2 spaces) */
  indent?: string;
}

/**
 * Escape XML special characters
 */
function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Generate <available_skills> XML for injecting into system prompts
 *
 * Target format per Agent Skills spec:
 * ```xml
 * <available_skills>
 *   <skill>
 *     <name>code-review</name>
 *     <description>Performs thorough code reviews...</description>
 *     <location>/path/to/skills/code-review/SKILL.md</location>
 *   </skill>
 * </available_skills>
 * ```
 */
export function generateSkillsXML(
  skills: Skill[],
  options: GenerateXMLOptions = {}
): string {
  const { includeLocation = true, indent = "  " } = options;

  const lines: string[] = ["<available_skills>"];

  for (const skill of skills) {
    lines.push(`${indent}<skill>`);
    lines.push(`${indent}${indent}<name>${escapeXml(skill.name)}</name>`);
    lines.push(
      `${indent}${indent}<description>${escapeXml(skill.description)}</description>`
    );

    if (includeLocation) {
      const location = join(skill.path, "SKILL.md");
      lines.push(`${indent}${indent}<location>${escapeXml(location)}</location>`);
    }

    lines.push(`${indent}</skill>`);
  }

  lines.push("</available_skills>");

  return lines.join("\n");
}
