import { cpSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import cli from '@tauri-apps/cli'

const args = process.argv.slice(2)
const android = args[0] === 'android' && !args.some(arg => ['-h', '--help', '-V', '--version'].includes(arg))
const env = process.env

if (android) {
  env.VITE_ANDROID = 'true'
  const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT
  if (sdk && !env.NDK_HOME && existsSync(join(sdk, 'ndk'))) {
    const dir = join(sdk, 'ndk')
    const versions = readdirSync(dir).filter(v => existsSync(join(dir, v, 'source.properties')))
    const latest = versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)
    if (latest) env.NDK_HOME = join(dir, latest)
  }

  if (process.platform === 'win32') {
    const jbr = join(env.ProgramFiles, 'Android', 'Android Studio', 'jbr')
    if (!env.JAVA_HOME && existsSync(join(jbr, 'bin', 'java.exe'))) env.JAVA_HOME = jbr

    // The NDK clang.cmd linker loses non-ASCII paths in its response file on Windows.
    if (/[^\x00-\x7f]/.test(process.cwd())) {
      env.CARGO_TARGET_DIR ||= join(env.LOCALAPPDATA, 'Pics2Beads', 'target')
      env['ORG_GRADLE_PROJECT_android.overridePathCheck'] = 'true'
    }
  }
}

// The Android Studio project is generated locally. Keep its custom resources in source control.
function syncAndroid() {
  const main = 'src-tauri/gen/android/app/src/main'
  if (!existsSync(main)) return
  cpSync('src-tauri/icons/android', join(main, 'res'), { recursive: true })
  cpSync('src-tauri/android', main, { recursive: true })
}

try {
  if (android && ['build', 'dev', 'open'].includes(args[1])) syncAndroid()
  await cli.run(args, 'pnpm run tauri')
  if (android && args[1] === 'init') syncAndroid()
} catch (error) {
  cli.logError(error.message)
  process.exitCode = 1
}
