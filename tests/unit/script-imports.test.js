/**
 * @vitest-environment node
 */

import { describe, it, expect } from 'vitest';
import path from 'path';
import { pathToFileURL } from 'url';
import { processScriptContent } from '../../src/core/script.js';
import { processMorphFile } from '../../src/core/processor.js';
import { compileMorph } from '../utils/compile-morph.js';

const helpersUrl = pathToFileURL(
  path.resolve(__dirname, '../fixtures/imports/helpers.js')
).href;

const formatUrl = pathToFileURL(
  path.resolve(__dirname, '../fixtures/imports/format.js')
).href;

describe('ESM imports in <script>', () => {
  it('collects import statements and their local bindings', () => {
    const result = processScriptContent(`
      import wrap, { shout as loud } from './format.js';
      import * as utils from 'some-lib';
      import './side-effect.js';
      function fmt({ data }) { return loud(data); }
    `);

    expect(result.imports).toEqual([
      {
        code: "import wrap, { shout as loud } from './format.js';",
        locals: ['wrap', 'loud'],
        helpers: ['wrap', 'loud'],
      },
      { code: "import * as utils from 'some-lib';", locals: ['utils'], helpers: [] },
      { code: "import './side-effect.js';", locals: [], helpers: [] },
    ]);
    expect(Object.keys(result.functions)).toEqual(['fmt']);
  });

  it('hoists imports to the top of the generated module, unchanged', async () => {
    const result = await processMorphFile(
      `<p>{{ name : fmt }}</p>
<script>
  import { shout } from './format.js';
  function fmt({ data }) { return shout(data); }
</script>`,
      '/virtual/Hoist.morph',
      { test: true }
    );

    const lines = result.code.split('\n');
    expect(lines[0]).toBe("import morph from '@peter.naydenov/morph';");
    expect(lines[1]).toBe("import { shout } from './format.js';");
  });

  it('lets helpers call imported functions at render time', async () => {
    const { module } = await compileMorph(
      `<p>{{ name : fmt }} {{ tag : box }}</p>
<script>
  import wrap, { shout } from '${formatUrl}';
  function fmt({ data }) { return shout(data); }
  const box = ({ data }) => { return wrap(data); };
</script>`,
      'Imports'
    );

    expect(module.default('render', { name: 'ada', tag: 'x' })).toBe('<p>ADA [x]</p>');
  });

  it('uses imported functions and string templates as helpers', async () => {
    const { module } = await compileMorph(
      `<p>{{ name : loud }} {{ tag : badge }} {{ name : viaUseHelper }}</p>
<script>
  import { loud, badge, viaUseHelper, VERSION } from '${helpersUrl}';
</script>`,
      'ImportedHelpers'
    );

    expect(module.default('render', { name: 'ada', tag: { text: 'new' } })).toBe(
      '<p>ADA <b>new</b> ADA</p>'
    );
    // Not requested by a placeholder: not a helper
    expect('VERSION' in module.template.helpers).toBe(false);
  });

  it('keeps unrequested imports as plain functions for helpers to call', async () => {
    const { module } = await compileMorph(
      `<p>{{ name : fmt }}</p>
<script>
  import { loud, badge } from '${helpersUrl}';
  function fmt({ data }) { return loud({ data }) + badge.length; }
</script>`,
      'UnrequestedImports'
    );

    expect(module.default('render', { name: 'ada' })).toBe('<p>ADA17</p>');
    expect(Object.keys(module.template.helpers)).toEqual(['fmt']);
  });

  it('passes styles to imported helpers', async () => {
    const { module } = await compileMorph(
      `<div class="box">{{ x : cls }}</div>
<script>
  import { cls } from '${helpersUrl}';
</script>
<style>.box { color: red; }</style>`,
      'StyledImport'
    );

    expect(module.default('render', { x: 1 })).toBe(
      `<div class="${module.styles.box} box">${module.styles.box}</div>`
    );
  });

  it('uses an imported component as a helper', async () => {
    const { url: itemUrl } = await compileMorph('<li>{{ name }}</li>', 'Item');
    const { module } = await compileMorph(
      `<ul>{{ users : [], Item }}</ul>
<script>
  import Item from '${itemUrl}';
</script>`,
      'ImportedComponent'
    );

    expect(module.default('render', { users: [{ name: 'Ada' }, { name: 'Linus' }] })).toBe(
      '<ul><li>Ada</li><li>Linus</li></ul>'
    );
  });

  it('rejects import names that clash with the compiled module', async () => {
    const result = await processMorphFile(
      `<p>{{ name }}</p>
<script>
  import { template } from './x.js';
</script>`,
      '/virtual/Clash.morph',
      { test: true }
    );

    expect(result.errors[0].message).toContain('template');
  });
});
