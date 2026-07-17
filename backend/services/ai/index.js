/**
 * services/ai/index.js — AI Service Orchestrator.
 *
 * Main entry point that ties together all AI service components:
 *  1. Parse document → extract text
 *  2. Build prompt from extracted text
 *  3. Call OpenAI API
 *  4. Parse and validate response
 *  5. Generate module objects
 *
 * Future AI features (report generation, gap detection, etc.)
 * should be added as separate orchestrator functions here.
 */

const { parseDocument }   = require("./documentParser");
const { buildPrompt }     = require("./promptBuilder");
const { chatCompletion, isConfigured } = require("./openRouterClient");
const { parseAIResponse } = require("./responseParser");
const { generateModules } = require("./moduleGenerator");

function moduleNameFromFile(fileName) {
  return String(fileName || "Uploaded Document")
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim() || "Uploaded Document";
}

/**
 * Analyze a document and generate EduNexus module definitions.
 *
 * @param {Buffer} fileBuffer - Raw file contents
 * @param {string} fileName   - Original file name
 * @param {string} mimeType   - File MIME type
 * @returns {Promise<{ bundleName: string, modules: Array, metadata: object }>}
 */
async function analyzeDocument(fileBuffer, fileName, mimeType) {
  const startTime = Date.now();

  console.log("[AI] ═══ Starting document analysis ═══");
  console.log("[AI] File: %s (%s, %d bytes)", fileName, mimeType, fileBuffer.length);

  // Stage 1: Parse document
  console.log("[AI] Stage 1: Parsing document...");
  const { text, metadata } = await parseDocument(fileBuffer, fileName, mimeType);

  // Stage 2: Build prompt
  console.log("[AI] Stage 2: Building prompt...");
  const { systemPrompt, userMessage } = buildPrompt(text, metadata);

  // Stage 3: Call OpenAI
  console.log("[AI] Stage 3: Calling OpenAI...");
  const attachments = [];
  if (metadata.needsMultimodal && metadata.attachmentKind) {
    attachments.push({
      kind: metadata.attachmentKind,
      data: fileBuffer,
      mimeType,
      fileName,
    });
  }

  const aiResponse = await chatCompletion(systemPrompt, userMessage, { attachments });

  // Stage 4: Parse and validate response
  console.log("[AI] Stage 4: Parsing AI response...");
  const { bundleName, modules: aiModules, extractedStructure } = parseAIResponse(aiResponse);

  // Stage 5: Generate module objects
  console.log("[AI] Stage 5: Generating module objects...");
  const preferredSingleName = moduleNameFromFile(fileName);
  const modules = generateModules(aiModules, { preferredSingleName });

  const elapsed = Date.now() - startTime;
  console.log("[AI] ═══ Analysis complete in %dms — %d modules generated ═══", elapsed, modules.length);

  return {
    bundleName: modules.length === 1 ? preferredSingleName : (bundleName || preferredSingleName),
    modules,
    extractedStructure,
    metadata: {
      ...metadata,
      analysisTimeMs: elapsed,
      modulesGenerated: modules.length,
      totalFields: modules.reduce((s, m) => s + m.fields.length, 0),
    },
  };
}

module.exports = {
  analyzeDocument,
  isConfigured,
};
