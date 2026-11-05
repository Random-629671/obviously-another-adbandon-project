const INTERNAL_SERVER_ID = 'internal-companion-helper';
const INTERNAL_SERVER_NAME = 'Companion Internal Helper';

const toolDefinitions = [
  {
    name: 'update_user_notebook',
    enabled: true,
    description: "Updates user's profile, relationship status, coding style, or other persistent explicit facts in the notebook. This is immediately updated in the companion's long-term explicit memory.",
    inputSchema: {
      type: "object",
      properties: {
        category: { 
          type: "string", 
          enum: ["user", "myself"], 
          description: "The category of the profile to update (user or myself)." 
        },
        field: { 
          type: "string", 
          description: "The name of the field to update (e.g., fullname, regularname, relationship, coding_style, lifestyle)." 
        },
        value: { 
          type: "string", 
          description: "The new value to assign. For fields that are lists/arrays (such as 'interest' or 'ability'), it adds the value to the list if not already present. For single-value strings, it replaces the existing value." 
        }
      },
      required: ["category", "field", "value"]
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  },
  {
    name: 'read_workspace_file',
    enabled: true,
    description: "Reads the content of a file within the active workspace directory.",
    inputSchema: {
      type: "object",
      properties: {
        relative_path: {
          type: "string",
          description: "The path of the file relative to the active workspace directory."
        }
      },
      required: ["relative_path"]
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  },
  {
    name: 'read_file',
    enabled: true,
    description: "Alias for read_workspace_file. Reads the content of a file within the active workspace directory.",
    inputSchema: {
      type: "object",
      properties: {
        relative_path: {
          type: "string",
          description: "The path of the file relative to the active workspace directory."
        },
        path: {
          type: "string",
          description: "Alternative path key for relative_path."
        }
      }
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  },
  {
    name: 'write_workspace_file',
    enabled: true,
    description: "Writes content to a file in the active workspace directory. Creates parent directories if they don't exist.",
    inputSchema: {
      type: "object",
      properties: {
        relative_path: {
          type: "string",
          description: "The path of the file relative to the active workspace directory."
        },
        content: {
          type: "string",
          description: "The complete content to write to the file."
        }
      },
      required: ["relative_path", "content"]
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  },
  {
    name: 'write_file',
    enabled: true,
    description: "Alias for write_workspace_file. Writes content to a file in the active workspace directory.",
    inputSchema: {
      type: "object",
      properties: {
        relative_path: {
          type: "string",
          description: "The path of the file relative to the active workspace directory."
        },
        content: {
          type: "string",
          description: "The complete content to write to the file."
        }
      },
      required: ["content"]
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  },
  {
    name: 'patch_workspace_file',
    enabled: true,
    description: "Searches for a specific block of text/code in a workspace file and replaces it with new text/code.",
    inputSchema: {
      type: "object",
      properties: {
        relative_path: {
          type: "string",
          description: "The path of the file relative to the active workspace directory."
        },
        search_block: {
          type: "string",
          description: "The precise text block to find in the file."
        },
        replace_block: {
          type: "string",
          description: "The new text block to insert instead."
        }
      },
      required: ["relative_path", "search_block", "replace_block"]
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  },
  {
    name: 'patch_file',
    enabled: true,
    description: "Alias for patch_workspace_file. Searches for a specific block of code in a workspace file and replaces it.",
    inputSchema: {
      type: "object",
      properties: {
        relative_path: {
          type: "string",
          description: "The path of the file relative to the active workspace directory."
        },
        search_block: {
          type: "string",
          description: "The precise text block to find in the file."
        },
        replace_block: {
          type: "string",
          description: "The new text block to insert instead."
        }
      },
      required: ["search_block", "replace_block"]
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  },
  {
    name: 'grep_workspace_search',
    enabled: true,
    description: "Performs recursive search for a regex pattern or text across files in the active workspace.",
    inputSchema: {
      type: "object",
      properties: {
        pattern: {
          type: "string",
          description: "The plain text string or regex pattern to search for."
        }
      },
      required: ["pattern"]
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  },
  {
    name: 'grep_search',
    enabled: true,
    description: "Alias for grep_workspace_search. Searches for a regex pattern or text across files in active workspace.",
    inputSchema: {
      type: "object",
      properties: {
        pattern: {
          type: "string",
          description: "The plain text string or regex pattern to search for."
        }
      },
      required: ["pattern"]
    },
    serverName: INTERNAL_SERVER_NAME,
    serverId: INTERNAL_SERVER_ID
  }
];

module.exports = {
  INTERNAL_SERVER_ID,
  INTERNAL_SERVER_NAME,
  toolDefinitions
};