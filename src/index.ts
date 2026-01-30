import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import {
  loadSkills,
  getSkillByName,
  readDocument,
  generateSkillsXML,
  type Skill,
} from "./skill-loader.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Create the MCP server
const server = new McpServer({
  name: "skills-server",
  version: "1.0.0",
});

// Store loaded skills
let skills: Skill[] = [];

/**
 * Register all skill resources with the server
 */
function registerSkillResources() {
  // Register XML resource for prompt injection
  server.registerResource(
    "skills-prompt-xml",
    "skill://prompt-xml",
    {
      description:
        "XML representation of available skills for injecting into system prompts",
      mimeType: "application/xml",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          text: generateSkillsXML(skills, { includeLocation: true }),
        },
      ],
    })
  );

  // Register XML resource without location (for tool-based agents)
  server.registerResource(
    "skills-prompt-xml-minimal",
    "skill://prompt-xml-minimal",
    {
      description:
        "Minimal XML representation of available skills (without location paths)",
      mimeType: "application/xml",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          text: generateSkillsXML(skills, { includeLocation: false }),
        },
      ],
    })
  );

  // Register an index resource that lists all available skills
  server.registerResource(
    "skills-index",
    "skill://index",
    {
      description: "Index of all available skills with their descriptions and document counts",
      mimeType: "application/json",
    },
    async (uri) => {
      const index = skills.map((skill) => ({
        name: skill.name,
        description: skill.description,
        uri: `skill://${skill.name}`,
        documentsUri: skill.documents.length > 0 ? `skill://${skill.name}/documents` : undefined,
        documentCount: skill.documents.length,
        metadata: skill.frontmatter.metadata,
      }));

      return {
        contents: [
          {
            uri: uri.href,
            text: JSON.stringify(index, null, 2),
          },
        ],
      };
    }
  );

  // Register each skill as a static resource
  for (const skill of skills) {
    // Main skill content
    server.registerResource(
      `skill-${skill.name}`,
      `skill://${skill.name}`,
      {
        description: skill.description,
        mimeType: "text/markdown",
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            text: skill.content,
          },
        ],
      })
    );

    // Documents list for skills that have documents
    if (skill.documents.length > 0) {
      server.registerResource(
        `skill-${skill.name}-documents`,
        `skill://${skill.name}/documents`,
        {
          description: `List of additional documents for ${skill.name} skill`,
          mimeType: "application/json",
        },
        async (uri) => ({
          contents: [
            {
              uri: uri.href,
              text: JSON.stringify(
                {
                  skill: skill.name,
                  documents: skill.documents.map((doc) => ({
                    path: doc.path,
                    type: doc.type,
                    mimeType: doc.mimeType,
                    size: doc.size,
                    uri: `skill://${skill.name}/document/${doc.path}`,
                  })),
                },
                null,
                2
              ),
            },
          ],
        })
      );
    }
  }

  // Register a dynamic template for fetching skill documents
  server.registerResource(
    "skill-document",
    new ResourceTemplate("skill://{skillName}/document/{+documentPath}", {
      list: async () => {
        // List all documents across all skills
        const resources = skills.flatMap((skill) =>
          skill.documents.map((doc) => ({
            uri: `skill://${skill.name}/document/${doc.path}`,
            name: `${skill.name}/${doc.path}`,
            description: `${doc.type} document from ${skill.name} skill`,
            mimeType: doc.mimeType,
          }))
        );
        return { resources };
      },
      complete: {
        skillName: (value) => {
          return skills
            .filter((s) => s.documents.length > 0)
            .map((s) => s.name)
            .filter((name) => name.startsWith(value));
        },
        documentPath: (value, context) => {
          const skillName = context?.arguments?.skillName;
          if (!skillName) return [];

          const skill = getSkillByName(skills, skillName);
          if (!skill) return [];

          return skill.documents
            .map((d) => d.path)
            .filter((path) => path.startsWith(value));
        },
      },
    }),
    {
      description: "Fetch a specific document from a skill",
      mimeType: "text/plain",
    },
    async (uri, variables) => {
      const skillName = Array.isArray(variables.skillName)
        ? variables.skillName[0]
        : variables.skillName;
      const documentPath = Array.isArray(variables.documentPath)
        ? variables.documentPath[0]
        : variables.documentPath;

      const skill = getSkillByName(skills, skillName);
      if (!skill) {
        return {
          contents: [
            {
              uri: uri.href,
              text: `# Error\n\nSkill "${skillName}" not found.`,
            },
          ],
        };
      }

      const doc = skill.documents.find((d) => d.path === documentPath);
      if (!doc) {
        return {
          contents: [
            {
              uri: uri.href,
              text: `# Error\n\nDocument "${documentPath}" not found in skill "${skillName}".\n\n## Available Documents\n\n${skill.documents.map((d) => `- ${d.path}`).join("\n") || "No documents available."}`,
            },
          ],
        };
      }

      try {
        const content = await readDocument(skill, documentPath);
        return {
          contents: [
            {
              uri: uri.href,
              text: content,
              mimeType: doc.mimeType,
            },
          ],
        };
      } catch (err) {
        return {
          contents: [
            {
              uri: uri.href,
              text: `# Error\n\nFailed to read document: ${err}`,
            },
          ],
        };
      }
    }
  );

  // Register a dynamic template for skill lookup by name
  server.registerResource(
    "skill-lookup",
    new ResourceTemplate("skill://lookup/{name}", {
      list: async () => ({
        resources: skills.map((skill) => ({
          uri: `skill://lookup/${skill.name}`,
          name: skill.name,
          description: skill.description,
          mimeType: "text/markdown",
        })),
      }),
      complete: {
        name: (value) => {
          return skills
            .map((s) => s.name)
            .filter((name) => name.startsWith(value));
        },
      },
    }),
    {
      description: "Look up a skill by name",
      mimeType: "text/markdown",
    },
    async (uri, { name }) => {
      const skillName = Array.isArray(name) ? name[0] : name;
      const skill = getSkillByName(skills, skillName);

      if (!skill) {
        return {
          contents: [
            {
              uri: uri.href,
              text: `# Skill Not Found\n\nNo skill named "${skillName}" was found.\n\n## Available Skills\n\n${skills.map((s) => `- ${s.name}: ${s.description}`).join("\n")}`,
            },
          ],
        };
      }

      return {
        contents: [
          {
            uri: uri.href,
            text: skill.content,
          },
        ],
      };
    }
  );
}

// Start the server
async function main() {
  // Load skills from the skills directory
  const skillsDir = join(__dirname, "..", "skills");
  console.error(`Loading skills from ${skillsDir}`);

  skills = await loadSkills(skillsDir);
  console.error(`Loaded ${skills.length} skills: ${skills.map((s) => s.name).join(", ")}`);

  // Log document counts
  for (const skill of skills) {
    if (skill.documents.length > 0) {
      console.error(`  - ${skill.name}: ${skill.documents.length} documents`);
    }
  }

  // Register skill resources
  registerSkillResources();

  // Connect to stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("MCP Skills Server running on stdio");
}

main().catch((error) => {
  console.error("Server error:", error);
  process.exit(1);
});
