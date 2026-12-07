import fs from 'fs';
import path from 'path';

const root = process.cwd();
const androidDir = path.join(root, 'android');
const javaPkgDir = path.join(
  androidDir,
  'app',
  'src',
  'main',
  'java',
  'pt',
  'regrafeliz',
  'seguroenvio'
);
const appBuildGradlePath = path.join(androidDir, 'app', 'build.gradle');

if (!fs.existsSync(androidDir)) {
  console.error('Erro: pasta android/ não encontrada. Execute "npx cap add android" primeiro.');
  process.exit(1);
}

// 1. Copy NativeMailPlugin.java and MainActivity.java into the Android app package
fs.mkdirSync(javaPkgDir, { recursive: true });
for (const fileName of ['NativeMailPlugin.java', 'MainActivity.java']) {
  const src = path.join(root, 'native-android', fileName);
  const dst = path.join(javaPkgDir, fileName);
  fs.copyFileSync(src, dst);
  console.log(`Copiado ${fileName} -> ${path.relative(root, dst)}`);
}

// 2. Patch android/app/build.gradle with android-mail dependencies + packaging excludes
let gradle = fs.readFileSync(appBuildGradlePath, 'utf8');

if (!gradle.includes('com.sun.mail:android-mail')) {
  const depAnchor = "implementation project(':capacitor-android')";
  const mailDeps = [
    depAnchor,
    '    implementation "com.sun.mail:android-mail:1.6.7"',
    '    implementation "com.sun.mail:android-activation:1.6.7"',
  ].join('\n');

  if (gradle.includes(depAnchor)) {
    gradle = gradle.replace(depAnchor, mailDeps);
  } else {
    gradle = gradle.replace(
      /dependencies\s*\{/,
      'dependencies {\n    implementation "com.sun.mail:android-mail:1.6.7"\n    implementation "com.sun.mail:android-activation:1.6.7"'
    );
  }
}

if (!gradle.includes('META-INF/NOTICE.md')) {
  const packagingBlock = `
    packaging {
        resources {
            excludes += ['META-INF/NOTICE.md', 'META-INF/LICENSE.md', 'META-INF/NOTICE', 'META-INF/LICENSE']
        }
    }
`;
  const buildTypesRegex = /(\s*buildTypes\s*\{)/;
  if (buildTypesRegex.test(gradle)) {
    gradle = gradle.replace(buildTypesRegex, `${packagingBlock}$1`);
  } else {
    gradle = gradle.replace(/(android\s*\{)/, `$1${packagingBlock}`);
  }
}

fs.writeFileSync(appBuildGradlePath, gradle, 'utf8');
console.log('android/app/build.gradle configurado com suporte nativo SMTP/IMAP (android-mail 1.6.7).');
