"""
 * @typedef {Object} ChatMessage
 * @property {string} id
 * @property {"user"|"assistant"|"system"} role
 * @property {string} content
 * @property {string=} createdAt
 * @property {Record<string, unknown>=} metadata
 """

"""
 * @typedef {Object} DocumentContext
 * @property {string} id
 * @property {string} title
 * @property {string=} section
 * @property {Record<string, unknown>=} metadata
 """

"""
 * @typedef {Object} Suggestion
 * @property {string} id
 * @property {string} title
 * @property {string=} description
 * @property {string=} severity
 """

"""
 * @typedef {Object} AIResponse
 * @property {string} id
 * @property {string} message
 * @property {Suggestion[]=} suggestions
 * @property {Record<string, unknown>=} usage
 """

"""
 * @typedef {Object} NAACSection
 * @property {string} key
 * @property {string} label
 * @property {string=} description
 """

"""
 * @typedef {Object} PromptTemplate
 * @property {string} id
 * @property {string} name
 * @property {string} template
 * @property {string[]=} variables
 """

"""
 * @typedef {Object} CopilotService
 * @property {string} name
 * @property {boolean} enabled
 """

const AI_COPILOT_TYPE_VERSION = "phase-1-placeholder";

# module.exports removed{ AI_COPILOT_TYPE_VERSION };
