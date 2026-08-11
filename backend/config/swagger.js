/**
 * config/swagger.js — Enterprise OpenAPI 3.0 Swagger Specification & Setup.
 */

const swaggerUi = require("swagger-ui-express");
const { env } = require("./env");

const swaggerSpec = {
  openapi: "3.0.3",
  info: {
    title: "EduNexus Enterprise Platform API",
    version: "1.0.0",
    description: `
### EduNexus Academic Data & AI Intelligence Platform API Documentation

This Swagger UI allows full interactive testing of all **EduNexus Node.js Backend & AI Services**.

#### 🔑 Credentials for Testing:
- **Default Super Admin**:
  - **Username**: \`9328780791\`
  - **Password**: \`12081575\`
  - **Role**: \`super_admin\`

#### 🛡 Authentication Steps:
1. Call **POST** \`/login\` with username \`9328780791\` and password \`12081575\`.
2. Copy the \`token\` or \`accessToken\` from the response.
3. Click the **Authorize 🔓** button at the top right of this Swagger UI page.
4. Paste the token into the Value box and click **Authorize**.
5. All protected endpoints are now ready to test!
    `,
    contact: {
      name: "EduNexus Development Team",
    },
  },
  servers: [
    {
      url: `http://localhost:${env.PORT || 5000}`,
      description: "Local Node.js Backend Server",
    },
    {
      url: "https://edunexus-backend-prod.onrender.com",
      description: "Production Node.js Backend (Render)",
    }
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "Enter your JWT token obtained from POST /login",
      },
    },
    schemas: {
      LoginRequest: {
        type: "object",
        required: ["username", "password"],
        properties: {
          username: { type: "string", example: "9328780791" },
          password: { type: "string", example: "12081575" },
        },
      },
      LoginResponse: {
        type: "object",
        properties: {
          success: { type: "boolean", example: true },
          token: { type: "string" },
          accessToken: { type: "string" },
          refreshToken: { type: "string" },
          user: {
            type: "object",
            properties: {
              userId: { type: "string" },
              username: { type: "string" },
              role: { type: "string" },
              instituteName: { type: "string" },
            },
          },
        },
      },
      SignupRequest: {
        type: "object",
        required: ["name", "username", "email", "password", "role", "instituteName"],
        properties: {
          name: { type: "string", example: "Faculty Member" },
          username: { type: "string", example: "faculty123" },
          email: { type: "string", example: "faculty@uvpce.ac.in" },
          password: { type: "string", example: "Password123!" },
          role: { type: "string", enum: ["student", "faculty"], example: "faculty" },
          instituteName: { type: "string", enum: ["UVPCE", "BSPP", "VMPatel"], example: "UVPCE" },
          department: { type: "string", example: "CE" },
        },
      },
      SaveDataRequest: {
        type: "object",
        required: ["moduleId", "data"],
        properties: {
          moduleId: { type: "string", example: "MOD_FACULTY_DEV" },
          moduleName: { type: "string", example: "Faculty Development Program" },
          data: {
            type: "object",
            example: {
              program_name: "Advanced AI & ML Workshop",
              duration_days: 5,
              start_date: "2026-03-01",
              end_date: "2026-03-05",
            },
          },
        },
      },
      ConfirmMappingRequest: {
        type: "object",
        required: ["standardKey"],
        properties: {
          standardKey: { type: "string", example: "employee_id" },
          confirmedAlias: { type: "string", example: "Emp. No." },
          confirmedValue: { type: "string", example: "EMP-2026-99" },
        },
      },
      ChatRequest: {
        type: "object",
        required: ["message"],
        properties: {
          message: { type: "string", example: "Generate a report for CE department publications." },
          conversation_id: { type: "string" },
          provider: { type: "string", enum: ["groq", "openrouter"], example: "groq" }
        }
      },
      CopilotRequest: {
        type: "object",
        properties: {
          context: { type: "string", example: "Analyzing student grades for semester 4." }
        }
      },
      ErrorResponse: {
        type: "object",
        properties: {
          success: { type: "boolean", example: false },
          message: { type: "string", example: "Error message details" },
        },
      },
    },
  },
  security: [
    {
      bearerAuth: [],
    },
  ],
  paths: {
    "/health": {
      get: {
        tags: ["System Health"],
        summary: "Liveness probe",
        description: "Returns server status and timestamp",
        security: [],
        responses: {
          200: { description: "Server is healthy" },
        },
      },
    },
    "/ready": {
      get: {
        tags: ["System Health"],
        summary: "Readiness probe",
        description: "Checks Database and AI readiness",
        security: [],
        responses: {
          200: { description: "System ready" },
          503: { description: "Service starting or DB disconnected" },
        },
      },
    },
    "/login": {
      post: {
        tags: ["Authentication"],
        summary: "Login user",
        description: "Authenticates user and returns JWT token",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/LoginRequest" },
            },
          },
        },
        responses: {
          200: {
            description: "Login successful",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/LoginResponse" },
              },
            },
          },
          401: { description: "Invalid credentials" },
          423: { description: "Account temporarily locked" },
        },
      },
    },
    "/signup": {
      post: {
        tags: ["Authentication"],
        summary: "Public Registration",
        description: "Register a new student or faculty account",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/SignupRequest" },
            },
          },
        },
        responses: {
          201: { description: "Account created successfully" },
          400: { description: "Validation error" },
          409: { description: "User or Email already exists" },
        },
      },
    },
    "/api/auth/refresh": {
      post: {
        tags: ["Authentication"],
        summary: "Refresh access token",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { refreshToken: { type: "string" } },
              },
            },
          },
        },
        responses: {
          200: { description: "New access token issued" },
        },
      },
    },
    "/api/auth/logout": {
      post: {
        tags: ["Authentication"],
        summary: "Logout user and revoke current session token",
        responses: {
          200: { description: "Logged out successfully" },
        },
      },
    },
    "/api/records": {
      get: {
        tags: ["Data Manager & Records"],
        summary: "List records with pagination and filters",
        parameters: [
          { name: "moduleId", in: "query", schema: { type: "string" } },
          { name: "status", in: "query", schema: { type: "string" } },
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "limit", in: "query", schema: { type: "integer", default: 50 } },
        ],
        responses: {
          200: { description: "Paginated records list" },
        },
      },
    },
    "/save-data": {
      post: {
        tags: ["Data Manager & Records"],
        summary: "Save / Auto-save record draft",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/SaveDataRequest" },
            },
          },
        },
        responses: {
          200: { description: "Record saved successfully" },
        },
      },
    },
    "/submit": {
      post: {
        tags: ["Data Manager & Records"],
        summary: "Submit draft record for review",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { recordId: { type: "string" } },
              },
            },
          },
        },
        responses: {
          200: { description: "Submitted for review" },
        },
      },
    },
    "/approve": {
      post: {
        tags: ["Data Manager & Records"],
        summary: "Approve submitted record (Admin)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { recordId: { type: "string" } },
              },
            },
          },
        },
        responses: {
          200: { description: "Record approved" },
        },
      },
    },
    "/reject": {
      post: {
        tags: ["Data Manager & Records"],
        summary: "Reject submitted record (Admin)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  recordId: { type: "string" },
                  reason: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          200: { description: "Record rejected" },
        },
      },
    },
    "/data/{idOrModuleId}": {
      delete: {
        tags: ["Data Manager & Records (Smart BIN)"],
        summary: "Delete record (Smart BIN soft-delete & duplicate check)",
        description: "Checks duplicate detector first. Confirmed duplicates are permanently deleted; unique records soft-delete to Recycle Bin.",
        parameters: [
          { name: "idOrModuleId", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          200: { description: "Moved to Recycle Bin or permanently removed" },
        },
      },
    },
    "/api/bundles/bin": {
      get: {
        tags: ["Recycle Bin"],
        summary: "List soft-deleted items in Recycle Bin",
        responses: {
          200: { description: "Bin items array" },
        },
      },
    },
    "/api/bundles/bin/{binId}/restore": {
      post: {
        tags: ["Recycle Bin"],
        summary: "Restore item from Recycle Bin to Data Manager",
        parameters: [
          { name: "binId", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          200: { description: "Item restored successfully" },
        },
      },
    },
    "/api/bundles/bin/{binId}": {
      delete: {
        tags: ["Recycle Bin"],
        summary: "Permanently purge item from Recycle Bin",
        parameters: [
          { name: "binId", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          200: { description: "Permanently deleted" },
        },
      },
    },
    "/api/modules": {
      get: {
        tags: ["Modules"],
        summary: "List available active modules",
        responses: {
          200: { description: "List of active modules" },
        },
      },
    },
    "/api/knowledge/search": {
      get: {
        tags: ["AI Knowledge Base"],
        summary: "Search active knowledge base",
        parameters: [
          { name: "q", in: "query", schema: { type: "string" } },
          { name: "field", in: "query", schema: { type: "string" } },
        ],
        responses: {
          200: { description: "Knowledge records list" },
        },
      },
    },
    "/api/knowledge/confirm-mapping": {
      post: {
        tags: ["AI Knowledge Base"],
        summary: "Confirm Auto-Fill field mapping",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ConfirmMappingRequest" },
            },
          },
        },
        responses: {
          200: { description: "Mapping confirmed and learned" },
        },
      },
    },
    "/api/knowledge/search-archived": {
      get: {
        tags: ["AI Knowledge Base"],
        summary: "Search BIN & historical knowledge",
        responses: {
          200: { description: "Archived knowledge records list" },
        },
      },
    },
    "/api/autofill/analyze": {
      post: {
        tags: ["AI Auto-Fill Engine"],
        summary: "Analyze document form fields and auto-fill values",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["moduleId", "fields"],
                properties: {
                  moduleId: { type: "string", example: "MOD_TEST" },
                  fields: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["name"],
                      properties: {
                        name: { type: "string", example: "faculty_name" },
                        label: { type: "string", example: "Faculty Name" },
                        type: { type: "string", example: "text" }
                      }
                    }
                  }
                }
              }
            }
          }
        },
        responses: {
          200: { description: "Suggested auto-fill values with confidence scores" },
          400: { description: "Bad Request" },
          500: { description: "Internal Server Error" }
        },
      },
    },
    "/api/copilot/recommendations": {
      post: {
        tags: ["AI Copilot (Groq/OpenRouter)"],
        summary: "Get AI recommendations for institution data",
        description: "Powered by Groq Llama 3 or OpenRouter models.",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CopilotRequest" }
            }
          }
        },
        responses: {
          200: { description: "AI recommendations array" },
          401: { description: "Unauthorized" },
          500: { description: "AI Engine connection error" },
        },
      },
    },
    "/api/chat/message": {
      post: {
        tags: ["AI Chat (Groq/OpenRouter)"],
        summary: "Interact with the AI Assistant",
        description: "Chat with EduNexus AI using Groq (Fastest) or OpenRouter (GPT-4/Claude).",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ChatRequest" }
            }
          }
        },
        responses: {
          200: { description: "AI Response" },
          401: { description: "Unauthorized" },
          500: { description: "AI Engine connection error" },
        }
      }
    },
    "/api/chat/history": {
      get: {
        tags: ["AI Chat (Groq/OpenRouter)"],
        summary: "Get Chat Conversation History",
        responses: {
          200: { description: "List of past conversations" }
        }
      }
    },
    "/api/analytics/institution": {
      get: {
        tags: ["Analytics & Insights"],
        summary: "Get Enterprise Intelligence Analytics",
        description: "ML-driven institutional intelligence snapshot.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: "Analytics Data Payload" },
          401: { description: "Unauthorized" },
        }
      }
    },
    "/api/anomaly/detect": {
      get: {
        tags: ["Anomaly Detection (ML)"],
        summary: "Detect anomalies in institutional data",
        responses: {
          200: { description: "List of detected anomalies" }
        }
      }
    }
  },
};

function setupSwagger(app) {
  // Serve Swagger UI at /api-docs and /docs
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customSiteTitle: "EduNexus API Docs",
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      filter: true,
    },
  }));

  app.use("/docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customSiteTitle: "EduNexus API Docs",
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      filter: true,
    },
  }));

  // Serve raw JSON spec endpoint
  app.get("/api-docs.json", (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.send(swaggerSpec);
  });
}

module.exports = { setupSwagger, swaggerSpec };

