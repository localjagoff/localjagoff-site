const fs=require('node:fs');
const path=require('node:path');
// OpenNext 1.20.19 already carries #1325's optional-module fix for React 18.
// Verify the shipped contract; do not patch dependencies or bypass version guards.
const file=path.resolve(__dirname,'../node_modules/@opennextjs/cloudflare/dist/cli/build/patches/plugins/optional-deps.js');
const source=fs.readFileSync(file,'utf8');
const expected='contents: `const error = new Error(\'Missing optional dependency "${pluginData.name}"\'); error.code = "MODULE_NOT_FOUND"; throw error;`';
if(!source.includes(expected))throw new Error('OpenNext upstream optional-dependency contract changed; review before building');
