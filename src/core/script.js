/**
 * Script content extraction and processing
 * @fileoverview Extracts and processes JavaScript from <script> tags in morph files
 * @author Peter Naydenov
 * @version 0.0.10
 */

import { parse } from 'acorn';
import { debug, warn } from '../utils/logger.js';

/**
 * Parse helper functions from the script AST
 * @param {import('acorn').Program} ast - Parsed script
 * @param {string} scriptContent - JavaScript code the AST was parsed from
 * @returns {Object<string,Function>} Parsed helper functions
 */
function parseHelperFunctions(ast, scriptContent) {
  const functions = {};

  try {
    // Only process top-level declarations
    for (const node of ast.body) {
      if (node.type === 'FunctionDeclaration' && node.id && node.id.name) {
        try {
          // Extract the function code
          const start = node.start;
          const end = node.end;
          // Comments stay: the AST range never ends inside one, and regex
          // stripping would corrupt strings that contain '//' (e.g. URLs)
          const functionCode = scriptContent.slice(start, end).trim();
          functions[node.id.name] = new Function('return (' + functionCode + ')')();
          debug(`Parsed helper function: ${node.id.name}`);
        } catch (parseError) {
          warn(
            `Failed to parse function ${node.id.name}: ${parseError.message}`
          );
        }
      } else if (node.type === 'VariableDeclaration') {
        for (const declarator of node.declarations) {
          if (declarator.id.type === 'Identifier') {
            const varName = declarator.id.name;

            if (declarator.init?.type === 'FunctionExpression') {
              // Function expression - treat as function helper
              try {
                const start = declarator.init.start;
                const end = declarator.init.end;
                // Comments stay: the AST range never ends inside one, and regex
                // stripping would corrupt strings that contain '//' (e.g. URLs)
                const functionCode = scriptContent.slice(start, end).trim();
                functions[varName] = new Function('return (' + functionCode + ')')();
                debug(`Parsed helper function: ${varName}`);
              } catch (parseError) {
                warn(
                  `Failed to parse function ${varName}: ${parseError.message}`
                );
              }
            } else if (
              declarator.init?.type === 'ArrowFunctionExpression' &&
              declarator.init.body?.type !== 'TemplateLiteral'
            ) {
              // Arrow function that doesn't return a template literal - treat as function helper
              try {
                const start = declarator.init.start;
                const end = declarator.init.end;
                // Comments stay: the AST range never ends inside one, and regex
                // stripping would corrupt strings that contain '//' (e.g. URLs)
                const functionCode = scriptContent.slice(start, end).trim();
                functions[varName] = new Function('return (' + functionCode + ')')();
                debug(`Parsed helper function: ${varName}`);
              } catch (parseError) {
                warn(
                  `Failed to parse function ${varName}: ${parseError.message}`
                );
              }
            }
          }
        }
      }
    }
  } catch (error) {
    warn(`Error parsing helper functions: ${error.message}`);
  }

  return functions;
}

/**
 * Parse helper templates from the script AST
 * @param {import('acorn').Program} ast - Parsed script
 * @param {string} scriptContent - JavaScript code the AST was parsed from
 * @returns {Object<string,string>} Parsed helper templates
 */
function parseHelperTemplates(ast, scriptContent) {
  const templates = {};

  try {
    // Only process top-level declarations
    for (const node of ast.body) {
      if (node.type === 'VariableDeclaration') {
        for (const declarator of node.declarations) {
          if (declarator.id.type === 'Identifier') {
            const templateName = declarator.id.name;
            let templateContent = null;

            if (declarator.init) {
              // Get the original code for this node
              const start = declarator.init.start;
              const end = declarator.init.end;
              templateContent = scriptContent.slice(start, end).trim();
            }

            if (templateContent) {
              try {
                // Handle direct template literals
                if (declarator.init?.type === 'TemplateLiteral') {
                  // Direct template literal
                  const literalContent = declarator.init.quasis
                    .map((q) => q.value.raw)
                    .join('');
                  if (isWellFormedTemplate(literalContent)) {
                    templates[templateName] = literalContent;
                    debug(`Parsed template: ${templateName}`);
                  }
                }
                // Handle string literals
                else if (
                  declarator.init?.type === 'Literal' &&
                  typeof declarator.init.value === 'string'
                ) {
                  // String literal - treat as DEFINITE template helper
                  const stringContent = declarator.init.value;
                  templates[templateName] = stringContent;
                  debug(`Parsed string template: ${templateName}`);
                }
                // Handle arrow functions that return template literals
                else if (
                  declarator.init?.type === 'ArrowFunctionExpression' &&
                  declarator.init.body?.type === 'TemplateLiteral'
                ) {
                  // Arrow function returning template literal - treat as template
                  const literalContent = declarator.init.body.quasis
                    .map((q) => q.value.raw)
                    .join('');
                  if (isWellFormedTemplate(literalContent)) {
                    templates[templateName] = literalContent;
                    debug(`Parsed arrow template: ${templateName}`);
                  }
                }
              } catch (parseError) {
                warn(
                  `Failed to parse template ${templateName}: ${parseError.message}`
                );
              }
            }
          }
        }
      }
    }
  } catch (error) {
    warn(`Error parsing helper templates: ${error.message}`);
  }

  return templates;
}

/**
 * Collect top-level import declarations from the script AST
 * @param {import('acorn').Program} ast - Parsed script
 * @param {string} scriptContent - JavaScript code the AST was parsed from
 * @returns {Array<{code: string, locals: string[], helpers: string[]}>} Import statements,
 *   the bindings they declare, and the default/named bindings usable as helpers
 */
function parseImports(ast, scriptContent) {
  return ast.body
    .filter((node) => node.type === 'ImportDeclaration')
    .map((node) => ({
      code: scriptContent.slice(node.start, node.end).trim(),
      locals: node.specifiers.map((specifier) => specifier.local.name),
      // A namespace object (`* as x`) is not a helper
      helpers: node.specifiers
        .filter((specifier) => specifier.type !== 'ImportNamespaceSpecifier')
        .map((specifier) => specifier.local.name),
    }));
}

/**
 * Check if template content is well-formed
 * @param {string} templateContent - Template content to validate
 * @returns {boolean} True if template is well-formed
 */
function isWellFormedTemplate(templateContent) {
  // Empty templates are allowed
  if (templateContent.trim() === '') {
    return true;
  }

  // Must contain placeholders or HTML tags to be considered a template
  if (!templateContent.includes('{{') && !/<[^>]+>/.test(templateContent)) {
    return false;
  }

  // Basic check for templates with HTML tags - be more permissive
  if (/<[^>]+>/.test(templateContent)) {
    // Simple check: ensure roughly balanced tags
    const openTags = (templateContent.match(/<[^/][^>]*>/g) || []).length;
    const closeTags = (templateContent.match(/<\/[^>]+>/g) || []).length;
    const selfClosingTags =
      (templateContent.match(/<[^>]*\/>/g) || []).length +
      (templateContent.match(/<input[^>]*>/gi) || []).length +
      (templateContent.match(/<br[^>]*>/gi) || []).length +
      (templateContent.match(/<img[^>]*>/gi) || []).length +
      (templateContent.match(/<hr[^>]*>/gi) || []).length;

    // Require exact tag balance (allowing some tolerance for self-closing tags)
    return openTags === closeTags + selfClosingTags;
  }

  return true;
}

/**
 * Process script content and extract helpers
 * @param {string} scriptContent - JavaScript code from script tag
 * @returns {import('../types/index.d.ts').ScriptContent} Script content with helpers
 */
export function processScriptContent(scriptContent) {
  if (!scriptContent) {
    return {
      code: '',
      imports: [],
      functions: {},
      templates: {},
    };
  }

  let ast;
  try {
    ast = parse(scriptContent, {
      ecmaVersion: 2022,
      sourceType: 'module',
      allowImportExportEverywhere: false,
    });
  } catch (error) {
    warn(`Error parsing script content: ${error.message}`);
    return {
      code: scriptContent,
      imports: [],
      functions: {},
      templates: {},
    };
  }

  // Import statements are hoisted into the generated module as-is
  const imports = parseImports(ast, scriptContent);
  debug(`Parsed imports: ${imports.length}`);

  // Parse helper functions
  const functions = parseHelperFunctions(ast, scriptContent);
  debug(`Parsed functions: ${Object.keys(functions).join(', ') || '(none)'}`);

  // Parse helper templates
  const templates = parseHelperTemplates(ast, scriptContent);
  debug(`Parsed templates: ${Object.keys(templates).join(', ') || '(none)'}`);

  return {
    code: scriptContent,
    imports,
    functions,
    templates,
  };
}
