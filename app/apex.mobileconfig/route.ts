import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Unduhan untuk iPhone/iPad: profil Apple berisi satu "web clip", yaitu ikon APEX di layar utama yang membuka game
 * layar penuh. Bisa diunduh langsung dari Chrome maupun Safari, lalu dipasang lewat Pengaturan → Profil Diunduh.
 * https://developer.apple.com/documentation/devicemanagement/webclip
 */
export const dynamic = 'force-static';

// Alamat produksi diisi Vercel saat build, jadi ikut berganti bila nanti memakai domain sendiri.
const SITE = process.env.VERCEL_PROJECT_PRODUCTION_URL || 'apex-motorsports-five.vercel.app';
const ABOUT = 'Menaruh ikon APEX Motorsport di layar utama. Tidak mengubah pengaturan lain dan bisa dihapus kapan saja. / Adds the APEX Motorsport icon to your Home Screen. Changes no other settings and can be removed at any time.';

export async function GET() {
  const icon = (await readFile(path.join(process.cwd(), 'public/icons/apple-touch-icon.png'))).toString('base64');
  // UUID dan identifier tetap: mengunduh ulang memperbarui ikon yang lama, bukan menambah ikon kedua.
  const profile = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>FullScreen</key><true/>
      <key>IsRemovable</key><true/>
      <key>Precomposed</key><true/>
      <key>Label</key><string>APEX</string>
      <key>URL</key><string>https://${SITE}/</string>
      <key>Icon</key><data>${icon}</data>
      <key>PayloadType</key><string>com.apple.webClip.managed</string>
      <key>PayloadIdentifier</key><string>app.apexmotorsport.game.webclip</string>
      <key>PayloadUUID</key><string>7B0C2D5E-3F64-4C1A-9E27-5A1D8F40B6C1</string>
      <key>PayloadDisplayName</key><string>APEX Motorsport</string>
      <key>PayloadVersion</key><integer>1</integer>
    </dict>
  </array>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadIdentifier</key><string>app.apexmotorsport.game</string>
  <key>PayloadUUID</key><string>C4E1A9F2-86D3-4B7F-A05C-2E9B7D13F8A4</string>
  <key>PayloadDisplayName</key><string>APEX Motorsport</string>
  <key>PayloadOrganization</key><string>APEX Motorsport</string>
  <key>PayloadDescription</key><string>${ABOUT}</string>
  <key>PayloadRemovalDisallowed</key><false/>
  <key>PayloadVersion</key><integer>1</integer>
</dict>
</plist>
`;
  return new Response(profile, {
    headers: { 'Content-Type': 'application/x-apple-aspen-config', 'Cache-Control': 'public, max-age=0, must-revalidate' },
  });
}
