/* Bahasa permainan. Teks sumber di kode berbahasa Indonesia; bahasa lain diterjemahkan dari kamus ini
   (dipasang ke seluruh halaman oleh components/language-sync.tsx, termasuk teks yang berubah saat balapan). */

export type Language = 'id' | 'en';
export const LANGUAGES: { id: Language; label: string; native: string }[] = [
  { id: 'id', label: 'Indonesia', native: 'Bahasa Indonesia' },
  { id: 'en', label: 'English', native: 'English' },
];

/** Indonesia -> English. Kunci = teks persis seperti tampil di kode (tanpa spasi di ujung). */
const EN: Record<string, string> = {
  // Umum / navigasi
  'Menu': 'Menu', 'Mobil': 'Cars', 'Driver': 'Driver', 'Sirkuit': 'Circuits', 'Balapan': 'Race', 'Menu utama': 'Main menu',
  'Pembalap': 'Driver', 'PEMBALAP': 'DRIVER', 'Pengaturan': 'Settings', 'Pengaturan suara': 'Settings', 'Kembali': 'Back', 'Batal': 'Cancel', 'Tutup': 'Close',
  'Lanjutkan': 'Resume', 'Ganti': 'Change', 'Semua': 'All', 'SEMUA': 'ALL', 'Halaman': 'Page', 'Total': 'Total', 'Tips': 'Tips', 'Bawaan': 'Default',
  'Kustom': 'Custom', 'Rendah': 'Low', 'Tinggi': 'High', 'Tahun': 'Year', 'Kelas': 'Class', 'Merek': 'Brand', 'Rating': 'Rating', 'Studio': 'Studio',
  'Bahasa': 'Language', 'Kamu': 'You', 'Lawan': 'Rivals', 'Grid': 'Grid', 'The grid': 'The grid', 'Leader': 'Leader',
  'Pilih mesin. Kuasai lintasan. Tulis namamu di garis finis.': 'Choose your machine. Master the track. Write your name at the finish line.',
  'Pilih mobil impianmu dan bersiaplah untuk balapan.': 'Pick your dream car and get ready to race.',
  'Mulai Balapan': 'Start Race', 'Mulai balapan': 'Start race', 'Pilih Mobil': 'Choose Car', 'Pilih Driver': 'Choose Driver', 'Pilih Sirkuit': 'Choose Circuit',
  'Pilih sirkuit': 'Choose circuit', 'Ganti mobil': 'Change car', 'Ganti driver': 'Change driver', 'Ganti sirkuit': 'Change circuit',
  'Lanjut pilih mobil': 'Next: choose car', 'Lanjut pilih sirkuit': 'Next: choose circuit', 'Lanjut ke balapan': 'Continue to race', 'Kembali pilih mobil': 'Back to cars',
  'Kembali ke menu': 'Back to menu', 'Pilihan saat ini': 'Current selection', 'Siap balapan': 'Ready to race', 'Race brief': 'Race brief',

  // Pengaturan atas
  'Musik on': 'Music on', 'Musik off': 'Music off', 'Audio on': 'Audio on', 'Audio off': 'Audio off',
  'Kemudi': 'Steering', 'Autopilot': 'Autopilot', 'Gas otomatis on': 'Auto throttle on', 'Gas otomatis off': 'Auto throttle off',
  'Kemudi otomatis on': 'Auto steer on', 'Kemudi otomatis off': 'Auto steer off',
  'Tombol gas, rem, dan belok tetap bisa mengambil alih kapan saja.': 'Throttle, brake and steering buttons can take over at any time.',
  'Layar': 'Display', 'Aplikasi': 'App', 'Aktifkan landscape': 'Enable landscape', 'Mode landscape aktif': 'Landscape mode on',
  // Panduan pasang aplikasi (components/install-guide.tsx)
  'Pasang': 'Install',
  'Pasang APEX': 'Install APEX',
  'Gratis, tanpa App Store atau Play Store': 'Free, no App Store or Play Store needed',
  'Laptop': 'Laptop',
  'Ketuk tombol Bagikan': 'Tap the Share button',
  'Kotak dengan panah ke atas, di ujung bilah alamat.': 'The square with an upward arrow, at the end of the address bar.',
  'Kotak dengan panah ke atas, di kanan atas Safari.': 'The square with an upward arrow, at the top right of Safari.',
  'Kotak dengan panah ke atas, di bilah bawah Safari. Tidak terlihat? Ketuk ••• dulu.': 'The square with an upward arrow, in Safari’s bottom bar. Can’t see it? Tap ••• first.',
  'Pilih “Tambah ke Layar Utama”': 'Choose “Add to Home Screen”',
  'Geser daftarnya ke bawah. Di iPhone berbahasa Inggris: “Add to Home Screen”.': 'Scroll down the list to find it.',
  'Ketuk “Tambah”': 'Tap “Add”',
  'Ikon APEX muncul di layar utama. Buka dari sana: tampil layar penuh seperti aplikasi biasa.': 'The APEX icon appears on your Home Screen. Open it from there: it runs fullscreen like any app.',
  'Buka menu browser': 'Open the browser menu',
  'Tiga titik (⋮) di kanan atas Chrome. Di Samsung Internet: garis tiga di kanan bawah.': 'The three dots (⋮) at the top right of Chrome. In Samsung Internet: the three lines at the bottom right.',
  'Pilih “Instal aplikasi”': 'Choose “Install app”',
  'Di sebagian HP namanya “Tambahkan ke layar utama”.': 'On some phones it is called “Add to Home screen”.',
  'Ketuk “Instal”': 'Tap “Install”',
  'APEX muncul di daftar aplikasi dan terbuka layar penuh.': 'APEX appears in your app list and opens fullscreen.',
  'Klik ikon pasang': 'Click the install icon',
  'Di ujung kanan bilah alamat Chrome atau Edge.': 'At the right end of the address bar in Chrome or Edge.',
  'Atau lewat menu': 'Or use the menu',
  'Menu (⋮) lalu “Instal APEX Motorsport”.': 'Menu (⋮), then “Install APEX Motorsport”.',
  'Klik “Instal”': 'Click “Install”',
  'APEX terbuka di jendelanya sendiri dan ada di menu Start.': 'APEX opens in its own window and appears in the Start menu.',
  'Buka di Chrome dulu': 'Open it in Chrome first',
  'Unduh langsung lewat Chrome': 'Download directly in Chrome',
  'Browser ini mungkin tidak bisa mengunduh pemasang APEX. Buka di Chrome, atau pakai langkah di bawah.': 'This browser may not be able to download the APEX installer. Open it in Chrome, or use the steps below.',
  'Tidak punya Chrome?': 'No Chrome?',
  'Unduh APEX': 'Download APEX',
  'Ketuk “Izinkan”': 'Tap “Allow”',
  'Safari bertanya dulu sebelum mengunduh.': 'Safari asks before it downloads.',
  'Ketuk “Lanjutkan”, lalu “Izinkan”': 'Tap “Continue”, then “Allow”',
  'Chrome bertanya dulu sebelum mengunduh. Setelah itu tutup jendelanya.': 'Chrome asks before it downloads. Then close that window.',
  'Buka Pengaturan, ketuk “Profil Diunduh”': 'Open Settings, tap “Profile Downloaded”',
  'Letaknya di bagian atas. Tidak ada? Unduh lagi, karena Apple menghapusnya setelah 8 menit.': 'It is near the top. Not there? Download it again, because Apple deletes it after 8 minutes.',
  'Masukkan kode sandi HP. Ikon APEX muncul di layar utama dan terbuka layar penuh.': 'Enter your passcode. The APEX icon appears on your Home Screen and opens fullscreen.',
  'Berkas ini hanya menaruh ikon APEX di layar utama. iPhone menulis “Not Signed” (belum ditandatangani) karena game ini tidak lewat App Store.': 'This file only puts the APEX icon on your Home Screen. iPhone labels it “Not Signed” because the game is not from the App Store.',
  'Cara lain tanpa unduh: 3 ketukan': 'Another way, no download: 3 taps',
  'Halaman ini terbuka di dalam aplikasi lain yang tidak bisa memasang aplikasi. Buka di Chrome.': 'This page is open inside another app that cannot install apps. Open it in Chrome.',
  'Buka di Safari': 'Open in Safari',
  'Buka di Chrome': 'Open in Chrome',
  'Tautan disalin': 'Link copied',
  'Salin tautan': 'Copy link',
  'Pasang sekarang': 'Install now',
  'Buka alamat ini di Chrome iPhone, lalu ketuk “Pasang”:': 'Open this address in Chrome on your iPhone, then tap “Install”:',
  'Buka alamat ini di Chrome HP:': 'Open this address in Chrome on your phone:',
  'Layar penuh, terkunci mendatar': 'Fullscreen, locked to landscape', 'Pasang aplikasi': 'Install app',
  'APEX dimainkan dalam posisi mendatar': 'APEX is played in landscape', 'Putar HP-mu': 'Rotate your phone',

  // Splash / pemuatan
  'Memuat APEX Motorsport': 'Loading APEX Motorsport', 'Memanaskan ban': 'Warming up the tyres', 'Menyalakan mesin': 'Starting the engine',
  'Menyiapkan grafis': 'Preparing graphics', 'Menyiapkan sirkuit': 'Preparing the circuit', 'Memuat sirkuit': 'Loading circuit', 'Membuka garasi': 'Opening the garage',
  'Memuat driver': 'Loading driver', 'Model gagal dimuat': 'Model failed to load', 'Model driver gagal dimuat': 'Driver model failed to load',
  'Arena gagal dimuat. Pastikan browser mendukung WebGL, lalu coba lagi.': 'The arena failed to load. Make sure your browser supports WebGL, then try again.',
  'Ketuk layar untuk nyalakan mesin': 'Tap the screen to start the engine',
  'Rem sebelum tikungan, gas lagi saat keluar': 'Brake before the corner, back on the throttle on exit',
  'Ikuti panah hijau: itu garis balap tercepat': 'Follow the green arrows: that is the fastest racing line',
  'Atur kemudi Tombol, Setir, atau Gyro di pengaturan': 'Choose Buttons, Wheel or Gyro steering in settings',

  // Mobil / garasi
  'Cari mobil': 'Search cars', 'Daftar mobil': 'Car list', 'Filter kelas': 'Class filter', 'Filter merek': 'Brand filter', 'Hapus filter': 'Clear filters',
  'Semua merek': 'All brands', 'Tidak ada mobil yang cocok.': 'No matching cars.', 'Mobil berikutnya': 'Next car', 'Mobil sebelumnya': 'Previous car',
  'Tutup daftar mobil': 'Close car list', 'Buka daftar mobil': 'Open car list', 'Tutup lembar teknis': 'Close spec sheet', 'Buka lembar teknis': 'Open spec sheet',
  'Mobil kamu': 'Your car', 'Tampilan 3D mobil': '3D car view', 'Lihat mobil layar penuh': 'View car fullscreen', 'Tutup tampilan penuh': 'Close fullscreen view',
  'Lembar teknis': 'Spec sheet', 'Spesifikasi dan tuning': 'Specs and tuning', 'Performa': 'Performance', 'Kecepatan': 'Top speed', 'Akselerasi': 'Acceleration',
  'Handling': 'Handling', 'Rata-rata tiga atribut': 'Average of three attributes', 'Tuning': 'Tuning', 'Tuning performa': 'Performance tuning', 'Reset tuning': 'Reset tuning',
  'Mesin': 'Engine', 'Turbo': 'Turbo', 'Suspensi': 'Suspension', 'Rem': 'Brakes', 'Asli pabrik': 'Factory stock',
  'Warna mobil': 'Car colour', 'Warna asli': 'Original colour', 'Hanya warna asli': 'Original colour only', 'Cat dan bodi asli': 'Original paint and body', 'Cat': 'Paint',
  'Rosso': 'Rosso', 'Perak': 'Silver', 'Biru': 'Blue', 'Emas': 'Gold', 'Hitam': 'Black', 'Hijau': 'Green',
  'Terowongan angin': 'Wind tunnel', 'Peta tekanan udara': 'Air pressure map', 'Tekanan': 'Pressure', 'Asap': 'Smoke',
  'Angin dari depan · asap rapat = udara cepat': 'Head wind · dense smoke = fast air', 'Tekanan & kecepatan udara': 'Pressure & air speed',
  'Mode tampilan': 'View mode', 'Driver masuk ke kokpit': 'Driver gets into the cockpit',

  // Driver
  'Daftar driver': 'Driver list', 'Driver berikutnya': 'Next driver', 'Driver sebelumnya': 'Previous driver', 'Profil driver': 'Driver profile',
  'Gaya balap': 'Racing style', 'Livery': 'Livery', 'Warna livery': 'Livery colours', 'Baju': 'Suit', 'Aksen': 'Accent', 'Sarung tangan': 'Gloves',
  'Putra': 'Male', 'Putri': 'Female', 'Seret untuk memutar driver': 'Drag to rotate the driver', 'Driver tampil': 'Driver shown',
  'Driver tampil di garasi & balapan': 'Driver shown in garage & race', 'Driver disembunyikan di garasi & balapan': 'Driver hidden in garage & race',
  'Agresif di pengereman': 'Aggressive on the brakes', 'Mulus dan konsisten': 'Smooth and consistent', 'Raja tikungan cepat': 'King of fast corners',
  'Spesialis balapan malam': 'Night race specialist', 'Ahli strategi ban': 'Tyre strategy expert',
  'Juara karting Eropa yang dikenal berani menyalip di ujung pengereman.': 'European karting champion known for daring late-braking overtakes.',
  'Pembalap putri dengan catatan lap paling konsisten di grid, tenang di bawah tekanan.': 'The most consistent lap-timer on the grid, calm under pressure.',
  'Bintang muda dari Sentul yang paling kuat di tikungan berkecepatan tinggi.': 'A young star from Sentul, strongest in high-speed corners.',
  'Tumbuh di sirkuit jalan raya; tajam di tembok sempit dan lintasan malam.': 'Raised on street circuits; sharp between tight walls and under the lights.',
  'Insinyur yang menjadi pembalap: hemat ban dan kuat di lap-lap terakhir.': 'An engineer turned racer: easy on the tyres and strong in the final laps.',
  'Merah Putih': 'Red & White',
  'Ubah nama & negara': 'Edit name & country', 'Nama & negara': 'Name & country', 'Ubah nama dan negara driver': 'Edit driver name and country', 'Nama driver': 'Driver name',
  'Tulis nama driver': 'Type a driver name', 'Nama ini dipakai di menu, klasemen balapan, dan hasil akhir.': 'This name appears in the menus, race standings and final results.',
  'Nama tidak boleh kosong.': 'The name cannot be empty.', '↺ Kembalikan bawaan': '↺ Reset to default', 'Negara': 'Country', 'Cari negara': 'Search country', 'Simpan': 'Save', '· Kamu': '· You',

  // Sirkuit
  'Semua sirkuit': 'All circuits', 'Detail sirkuit': 'Circuit details', 'Pratinjau sirkuit': 'Circuit preview', 'Peta sirkuit': 'Circuit map', 'Rute balap': 'Race route',
  'Panjang': 'Length', 'Tikungan': 'Corners', 'Putaran': 'Laps', 'Cuaca': 'Weather', 'Tingkat kesulitan': 'Difficulty', 'Kesulitan': 'Difficulty', 'Tur sirkuit': 'Circuit tour',
  'AMERIKA SERIKAT': 'UNITED STATES', 'AUSTRALIA': 'AUSTRALIA', 'SPANYOL': 'SPAIN', 'PRANCIS': 'FRANCE', 'TIONGKOK': 'CHINA', 'BELGIA': 'BELGIUM',
  'HUNGARIA': 'HUNGARY', 'SINGAPURA': 'SINGAPORE', 'JERMAN': 'GERMANY', 'INGGRIS': 'GREAT BRITAIN', 'Marina Bay · Singapura': 'Marina Bay · Singapore',
  'AHLI': 'EXPERT', 'PRO': 'PRO', 'EKSTREM': 'EXTREME', 'LEGENDA': 'LEGEND', 'CERAH': 'CLEAR', 'BERAWAN': 'CLOUDY', 'MALAM': 'NIGHT', 'SENJA': 'DUSK', 'HUJAN': 'RAIN',
  'Cerah': 'Clear', 'Berawan': 'Cloudy', 'Senja': 'Dusk', 'Hujan': 'Rain', 'Malam': 'Night',
  'MUDAH': 'EASY', 'NORMAL': 'NORMAL', 'SULIT': 'HARD', 'Mudah': 'Easy', 'Normal': 'Normal', 'Sulit': 'Hard', 'Legenda': 'Legend',
  'Lawan santai, cocok untuk belajar sirkuit.': 'Relaxed rivals, good for learning the circuit.', 'Lawan seimbang.': 'Evenly matched rivals.',
  'Lawan hampir secepat kamu.': 'Rivals almost as fast as you.', 'Lawan lebih cepat: butuh balapan sempurna.': 'Faster rivals: you need a perfect race.',
  'Lintasan Austin dengan tanjakan menuju tikungan pertama dan sektor teknis yang mengalir.': 'The Austin track with its climb to turn one and a flowing technical sector.',
  'Sirkuit semi-jalan raya mengelilingi danau Albert Park, cepat dan mengalir dengan tembok yang dekat.': 'A semi-street circuit around Albert Park lake, fast and flowing with walls close by.',
  'Kombinasi tikungan cepat dan teknis di lintasan Catalunya.': 'A mix of fast and technical corners at Catalunya.',
  'Lintasan permanen Le Mans dengan chicane, tikungan rapat, dan tribun besar.': 'The permanent Le Mans track with chicanes, tight corners and big grandstands.',
  'Sirkuit Shanghai dengan tikungan siput panjang di awal lap dan lintasan lurus belakang lebih dari satu kilometer.': 'Shanghai with its long snail corner at the start of the lap and a back straight over a kilometre long.',
  'Tata lintasan Spa era modern dengan perubahan elevasi dan rangkaian tikungan cepat.': 'The modern Spa layout with big elevation changes and sequences of fast corners.',
  'Sirkuit berliku di lembah dekat Budapest dengan sedikit lintasan lurus panjang.': 'A twisty circuit in a valley near Budapest with few long straights.',
  'Sirkuit jalan raya di tengah kota Singapura: tikungan rapat, tembok beton, dan seksi di bawah tribun The Float.': 'A street circuit in the heart of Singapore: tight corners, concrete walls and a section beneath The Float grandstand.',
  'Model tata arena Nürburgring versi 2022, dikelilingi suasana hutan Eifel.': 'The 2022 Nürburgring layout, surrounded by the Eifel forest.',
  'Sirkuit cepat Inggris dengan rangkaian Maggotts-Becketts dan lintasan lurus Hangar.': 'Britain’s fast circuit with the Maggotts-Becketts sequence and the Hangar straight.',

  // Race brief
  'Atur balapan': 'Race setup', 'Jumlah lap': 'Laps', 'Jumlah peserta': 'Racers', 'Grafis': 'Graphics', 'Standar': 'Standard', 'STANDAR': 'STANDARD', 'Ultra': 'Ultra',
  'Ringan dan lancar di semua perangkat.': 'Light and smooth on every device.', 'Rincian mendekati laptop RTX. Gambar tetap tajam: bila HP berat, efeknya yang dikurangi otomatis.': 'Detail close to an RTX laptop. The picture stays sharp: if the phone struggles, effects are reduced automatically.', 'Digambar sampai 8K lalu dirapatkan, dengan pantulan lebih tajam. Butuh GPU kuat.': 'Drawn at up to 8K and scaled down, with sharper reflections. Needs a strong GPU.', 'Gambar belum setajam seharusnya': 'The picture is not as sharp as it should be', 'Browser ini masih memakai grafis hemat daya. Bila laptopmu punya NVIDIA atau AMD:': 'This browser is still using the power-saving graphics. If your laptop has NVIDIA or AMD:', 'Setelan Windows, Sistem, Layar, Grafis: pilih browser ini, lalu Performa tinggi.': 'Windows Settings, System, Display, Graphics: choose this browser, then High performance.', 'Ketik chrome://restart di bilah alamat, lalu Enter.': 'Type chrome://restart in the address bar, then Enter.',
  'Cek grid dan hitung mundur': 'Check the grid and countdown', 'Kontrol': 'Controls', 'Gas · Rem': 'Throttle · Brake', 'gas + kemudi': 'throttle + steering',

  // Balapan / HUD
  'Posisi': 'Position', 'Lap': 'Lap', 'Lap ini': 'This lap', 'Terbaik': 'Best', 'Gigi': 'Gear', 'km/jam': 'km/h', 'Jarak': 'Distance', 'Selisih waktu': 'Time gap',
  'Klasemen': 'Standings', 'Buka klasemen': 'Open standings', 'Tutup klasemen': 'Close standings', 'Memimpin': 'Leading', 'Kamu di depan': 'You are ahead',
  'Mulai saat lampu hijau': 'Go on green', 'Ketuk layar atau tekan tombol apa saja untuk lewati': 'Tap the screen or press any key to skip',
  'Dilarang menyalip': 'No overtaking', 'Masuk putaran ini': 'In this lap', 'Bendera hijau': 'Green flag', 'Balapan lanjut': 'Racing resumes', 'Keluar saat tabrakan besar': 'Comes out after a big crash',
  'Arah terbalik': 'Wrong way', 'Kembali ke lintasan': 'Back to track', 'Rem!': 'Brake!', 'GO!': 'GO!', 'Gas': 'Throttle', 'Belok kiri': 'Steer left', 'Belok kanan': 'Steer right',
  'Kamera': 'Camera', 'Kamera / POV': 'Camera / POV', 'Belakang dekat': 'Chase near', 'Belakang jauh': 'Chase far', 'Kap mesin': 'Bonnet', 'Helikopter': 'Helicopter', 'POV driver': 'Driver POV', 'Samping driver': 'Driver side',
  'Controller tersambung': 'Controller connected', 'Controller': 'Controller', '(tersambung)': '(connected)', '(PS4, PS5, Xbox)': '(PS4, PS5, Xbox)', 'Lihat sekeliling': 'Look around', 'Ganti kamera': 'Change camera',
  'Sambungkan lewat kabel USB atau Bluetooth, lalu tekan tombol apa saja di controller.': 'Connect by USB cable or Bluetooth, then press any button on the controller.',
  'Ganti sudut kamera': 'Change camera angle', 'Klik-tahan lalu geser layar untuk melihat sekeliling mobil, sampai ke depan.': 'Click, hold and drag to look around the car, all the way to the front.',
  'Cara mengemudi': 'Steering mode', '(layar sentuh)': '(touchscreen)', 'Bantuan': 'Assists', 'Autopilot gas': 'Auto throttle', 'Gas dan rem otomatis': 'Automatic throttle and brakes',
  'Autopilot kemudi': 'Auto steer', 'Belok mengikuti jalur': 'Steers along the racing line', 'Bantuan kemudi': 'Steering assist', 'Menjaga mobil tetap stabil': 'Keeps the car stable',
  'Jalur hijau': 'Green line', 'Panah garis balap': 'Racing line arrows', 'Suara & layar': 'Sound & display', 'Suara mesin': 'Engine sound', 'Raungan mobil': 'Engine roar',
  'Layar penuh': 'Fullscreen', 'Masuk atau keluar': 'Enter or exit',
  'Autopilot tetap bisa diambil alih: tekan Gas/Rem atau belok kapan saja.': 'You can take over from autopilot at any time: press Throttle/Brake or steer.',
  'menyalakan atau mematikan keduanya.': 'toggles both.', 'Tutup pengaturan': 'Close settings', 'Jeda': 'Paused', 'Ulangi balapan': 'Restart race', 'Keluar dari arena': 'Leave the arena',
  'Hasil balapan': 'Race results', 'Balapan lagi': 'Race again', 'Kembali ke grid': 'Back to the grid', 'Finis': 'Finish', 'FINIS': 'FINISH', 'Juara 1!': 'Winner!',
  'Lap terbaikmu': 'Your best lap', 'Ketuk = tengah': 'Tap = centre', 'Ketuk ◀ ▶ untuk belok': 'Tap ◀ ▶ to steer', 'Ketuk untuk keluar layar penuh': 'Tap to exit fullscreen',
  'Tombol': 'Buttons', 'Setir': 'Wheel', 'Gyro': 'Gyro', 'Setir: putar untuk belok': 'Wheel: turn to steer', 'Putar setir di layar': 'Turn the on-screen wheel',
  'Miringkan HP seperti setir': 'Tilt your phone like a wheel', 'Aktifkan gyro': 'Enable gyro', 'Gyro aktif. Ketuk untuk menengahkan': 'Gyro on. Tap to recentre',
  'Gyro tidak tersedia di perangkat ini': 'Gyro is not available on this device', 'Grid sudah': 'Grid', 'Pengaturan balapan': 'Race settings',
  'APEX Motorsport, menu utama': 'APEX Motorsport, main menu', 'Musik': 'Music', 'Audio': 'Audio', 'Gas otomatis': 'Auto throttle', 'Kemudi otomatis': 'Auto steer',
  'Memuat model 3D': 'Loading 3D model', 'dari': 'of', 'poin': 'points', 'kecepatan': 'top speed', 'akselerasi': 'acceleration', '/ level': '/ level',
  'Upgrade Mesin': 'Upgrade Engine', 'Upgrade Turbo': 'Upgrade Turbo', 'Upgrade Suspensi': 'Upgrade Suspension', 'Upgrade Rem': 'Upgrade Brakes',
  '· Pembalap': '· Driver', 'putra': 'male', 'putri': 'female', 'lap': 'laps', 'tikungan': 'corners', 'siap.': 'ready.', 'Mobil kamu · #': 'Your car · #',
  'lap ·': 'laps ·', 'mobil ·': 'cars ·', 'lawan': 'rivals', 'mobil': 'cars', 'pembalap': 'drivers', 'sirkuit': 'circuits',
};

/** Pola untuk teks yang berisi angka/nama (urutan penting: yang lebih khusus di atas). */
const EN_PATTERNS: [RegExp, string][] = [
  [/^Balapan di (.+)$/, 'Race at $1'],
  [/^Pilih Mobil · (.+)$/, 'Choose Car · $1'],
  [/^Pilih Driver · (.+)$/, 'Choose Driver · $1'],
  [/^Pilih Sirkuit · (.+)$/, 'Choose Circuit · $1'],
  [/^Balapan · (.+)$/, 'Race · $1'],
  [/^Garasi · (.+)$/, 'Garage · $1'],
  [/^Posisi (\d+)$/, 'Position $1'],
  [/^POSISI (\d+)$/, 'POSITION $1'],
  [/^P(\d+) · Klasemen$/, 'P$1 · Standings'],
  [/^Depan · P(\d+)$/, 'Ahead · P$1'],
  [/^Belakang · P(\d+)$/, 'Behind · P$1'],
  [/^(.+) · Kamu$/, '$1 · You'],
  [/^Kamera: (.*)$/, 'Camera: $1'],
  [/^Driver: (.+)$/, 'Driver: $1'],
  [/^Lampu start (.+)$/, 'Start lights $1'],
  [/^Memuat mobil di grid \((\d+)\/(\d+)\)$/, 'Loading cars on the grid ($1/$2)'],
  [/^Memuat APEX Motorsport (\d+)%$/, 'Loading APEX Motorsport $1%'],
  [/^Level (\d+) dari (\d+)$/, 'Level $1 of $2'],
  [/^(\d+) dari 5$/, '$1 of 5'],
  [/^Upgrade (.+)$/, 'Upgrade $1'],
  [/^(\d+) mobil$/, '$1 cars'],
  [/^(\d+) pembalap$/, '$1 drivers'],
  [/^(\d+) sirkuit$/, '$1 circuits'],
  [/^(\d+) lap$/, '$1 laps'],
  [/^Lap terbaikmu (.+)$/, 'Your best lap $1'],
  [/^FINIS \/ (.+)$/, 'FINISH / $1'],
  [/^Musik (on|off)$/, 'Music $1'],
];

const TABLES: Record<Language, { words: Map<string, string>; patterns: [RegExp, string][] } | null> = {
  id: null,
  en: { words: new Map(Object.entries(EN)), patterns: EN_PATTERNS },
};
// Kunci huruf besar: teks yang sama ditulis kapital di kode (label menu dsb).
for (const [key, value] of Object.entries(EN)) {
  const upper = key.toUpperCase();
  if (!TABLES.en!.words.has(upper)) TABLES.en!.words.set(upper, value.toUpperCase());
}

/** Terjemahkan satu teks; spasi di ujung dipertahankan. null = tidak ada terjemahan. */
export function translate(language: Language, text: string): string | null {
  const table = TABLES[language];
  if (!table) return null;
  const core = text.trim();
  if (!core) return null;
  let out = table.words.get(core);
  if (out === undefined) {
    for (const [pattern, replacement] of table.patterns) {
      if (pattern.test(core)) {
        out = core.replace(pattern, replacement);
        break;
      }
    }
  }
  if (out === undefined || out === core) return null;
  const start = text.indexOf(core);
  return text.slice(0, start) + out + text.slice(start + core.length);
}
