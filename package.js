// Packages PXLBuilder for macOS (arm64 + x64) and Windows (x64) into release/.
const { packager } = require('@electron/packager');
const targets = process.argv.slice(2).length ? process.argv.slice(2) : ['darwin-arm64', 'darwin-x64', 'win32-x64'];
(async () => {
  for (const t of targets) {
    const [platform, arch] = t.split('-');
    const out = await packager({
      dir: __dirname, out: 'release', overwrite: true, platform, arch,
      name: 'PXLBuilder', executableName: 'PXLBuilder', appBundleId: 'live.pxlbox.pxlbuilder', appCategoryType: 'public.app-category.productivity',
      // Windows icons can only be embedded when packaging on Windows (the release workflow does that)
      icon: platform === 'darwin' ? 'build/icon.icns' : (process.platform === 'win32' ? 'build/icon.ico' : undefined), asar: true,
      // Developer ID signing + notarisation, used only when the release workflow provides the Apple secrets
      osxSign: platform === 'darwin' && process.env.MAC_SIGN_IDENTITY ? {
        identity: process.env.MAC_SIGN_IDENTITY,
        optionsForFile: () => ({ hardenedRuntime: true, entitlements: 'build/entitlements.mac.plist' })
      } : undefined,
      osxNotarize: platform === 'darwin' && process.env.MAC_SIGN_IDENTITY && process.env.APPLE_ID ? {
        appleId: process.env.APPLE_ID, appleIdPassword: process.env.APPLE_APP_PASSWORD, teamId: process.env.APPLE_TEAM_ID
      } : undefined,
      ignore: [/^\/samples-out($|\/)/, /^\/brand($|\/)/, /^\/\.gitignore$/, /^\/\.github($|\/)/, /^\/build\/entitlements\.mac\.plist$/, /^\/src($|\/)/, /^\/release($|\/)/, /^\/dist($|\/)/, /^\/build\/icon\.(icns|ico)$/, /^\/package\.js$/, /^\/build\.js$/, /^\/README\.md$/],
    });
    console.log('packaged', out.join(', '));
  }
})().catch(e => { console.error(e); process.exit(1); });
