// Use the same SDK generator that Expo CLI resolves, including nested installations.
const fs=require('node:fs');
const path=require('node:path');
const {createRequire}=require('node:module');
const expo=createRequire(require.resolve('expo/package.json'));
const cli=createRequire(expo.resolve('@expo/cli/package.json'));
const directory=path.resolve(__dirname,'../.expo/types');
process.env.EXPO_ROUTER_APP_ROOT=path.resolve(__dirname,'../src/app');
fs.mkdirSync(directory,{recursive:true});
const generator=cli('@expo/router-server/build/typed-routes');
generator.regenerateDeclarations(directory,{});
process.once('beforeExit',()=>{
  if(!fs.readFileSync(path.join(directory,'router.d.ts'),'utf8').includes('/assistant'))
    throw Error('Assistant route is missing from generated declarations.');
});
