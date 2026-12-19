// Ajoute l'icône (build/icon.ico) à l'exécutable, sans l'outil de signature d'electron-builder
// (celui-ci exige le Mode développeur de Windows pour créer des liens symboliques).
const path = require('path');
const fs = require('fs');
exports.default = async function (context) {
  if (context.electronPlatformName !== 'win32') return;
  const exe = path.join(context.appOutDir, context.packager.appInfo.productFilename + '.exe');
  const ico = path.join(context.packager.projectDir, 'build', 'icon.ico');
  if (!fs.existsSync(exe) || !fs.existsSync(ico)) return;
  const mod = await import('rcedit');
  const rcedit = mod.rcedit || mod.default || mod;
  await rcedit(exe, { icon: ico });
  console.log('  • icône Deck Touch ajoutée à', path.basename(exe));
};
