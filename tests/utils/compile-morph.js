/**
 * Compile a .morph source through the real processor and import the result
 * @fileoverview Lets tests render compiled components instead of only
 * string-matching the generated code.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
import { processMorphFile } from '../../src/core/processor.js';

const require = createRequire(import.meta.url);
const morphPackageDir = path.dirname(
  require.resolve('@peter.naydenov/morph/package.json')
);
const morphUrl = pathToFileURL(path.join(morphPackageDir, 'src/main.js')).href;
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morph-compile-'));
let counter = 0;

/**
 * @param {string} source - .morph file content
 * @param {string} [name='Component'] - Component name (becomes the file name)
 * @param {Object} [options={}] - processMorphFile options
 * @returns {Promise<{ module: Object, code: string, result: Object, url: string }>}
 *   `url` is the compiled module's file URL, for importing it from another component
 */
export async function compileMorph(source, name = 'Component', options = {}) {
  const result = await processMorphFile(source, `/virtual/${name}.morph`, {
    test: true,
    ...options,
  });
  if (result.errors) {
    throw new Error(result.errors[0].message);
  }

  // Every morph import: the compiled module's own and any from <script>
  const code = result.code.replaceAll(
    "from '@peter.naydenov/morph'",
    `from '${morphUrl}'`
  );
  const file = path.join(outDir, `${name}-${counter++}.mjs`);
  fs.writeFileSync(file, code);

  const url = pathToFileURL(file).href;
  return { module: await import(url), code: result.code, result, url };
}
