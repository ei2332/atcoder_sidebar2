import {build} from 'esbuild';
import {copyFile, readFile} from 'node:fs/promises';

const metadata = await readFile('src/userscript.meta.js', 'utf8');
const license = await readFile('LICENSE', 'utf8');
const banner = [metadata.trimEnd(), '/*!\n' + license.trimEnd() + '\n*/', '(() => {'].join('\n\n');
const model = JSON.parse(await readFile('src/fieldBlendModel.json', 'utf8'));
// Keep the model below the executable code. The loader declaration is hoisted,
// so the bundled module can initialize the model before the sidebar starts.
const modelAtEnd = {
    name: 'field-blend-model-at-end',
    setup(builder) {
        builder.onLoad({filter: /[/\\]fieldBlendModel\.json$/}, () => ({
            contents: 'export default loadBundledFieldBlendModel();',
            loader: 'js',
        }));
    },
};
await build({entryPoints: ['src/main.ts'], bundle: true, format: 'iife', target: 'es2022',
    loader: {'.css': 'text'}, plugins: [modelAtEnd],
    banner: {js: banner},
    footer: {js: 'function loadBundledFieldBlendModel() {\n  return ' + JSON.stringify(model, null, 2)
        + ';\n}\n})();'},
    outfile: 'dist/atcoder-sidebar.user.js'});
await copyFile('dist/atcoder-sidebar.user.js', 'source.js');
