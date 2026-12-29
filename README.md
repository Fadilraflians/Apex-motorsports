# APEX Motorsport

Proyek antarmuka game balap berbasis Next.js, React, TypeScript, dan Three.js. Aset 3D lokal diletakkan di `public/cars`.

## Menjalankan aplikasi

```bash
npm install
npm run dev
```

Buka `http://localhost:3000`. Tampilan dibagi menjadi empat halaman:

| Alamat | Isi |
| --- | --- |
| `/` | Menu utama beserta pilihan mobil dan sirkuit saat ini |
| `/mobil` | Garasi: 47 mobil, pencarian, filter merek dan kelas, warna, model 3D |
| `/sirkuit` | 10 sirkuit dari folder `Track`: foto, peta, dan detail sirkuit |
| `/balapan` | Ringkasan pilihan dan arena balap 3D |

Pilihan mobil, warna, sirkuit, driver, audio, kamera, dan autopilot tersimpan di browser.

### Sirkuit

Lintasan dan seluruh pemandangan balapan berasal dari model GLB di folder `Track` (tidak ada lagi lintasan buatan). Berkas aslinya 44–200 MB, jadi `scripts/build_track_models.py` membuat versi siap pakai di `public/tracks/3d`:

* `{id}.glb`: model yang dipotong per petak 320 m (hanya bagian yang terlihat kamera yang digambar) dengan tekstur WebP dan geometri yang dipadatkan.
* `{id}.json`: garis balap yang diukur dari permukaan aspal model, lebar aspal, jarak ke dinding, dan ketinggian jalan. Fisika mobil memakai data ini sehingga mobil selalu berada di atas aspal yang terlihat.
* `lib/track-layouts.ts`: denah untuk peta di menu dan HUD.

Jalankan ulang setelah mengganti berkas di folder `Track` (butuh Python dengan numpy, scipy, pillow, dan opencv):

```bash
python scripts/build_track_models.py        # semua sirkuit
python scripts/build_track_models.py 5      # satu sirkuit
```

Sirkuit 2 (Albert Park), 5–10 memakai garis tengah dari OpenStreetMap (`'method': 'osm'`): `scripts/osm_from_api.py` mengunduh/menyusun putaran GP dari data OSM ke `scripts/osm/{id}.json`, `scripts/osm_fit.py ID -1 [material,...|auto]` mencari transformasi OSM → model, dan `'detours'` di `TRACK_SPECS` membuat bagian garis mengikuti aspal model bila tata letak model lebih lama dari OSM (chicane T9–T10 Albert Park 2018, seksi The Float Marina Bay).

Batas lintasan (tepi aspal dan tembok/pagar) lalu diperiksa dan dirapikan dari tampilan atas model, bukan dari OSM: `scripts/track_limits.py`. Ubin warna dari atas dirender oleh Chrome lewat `public/_debug/track-view.html` (butuh dev server dan Chrome headless dengan `--remote-debugging-port`):

```bash
python scripts/track_limits.py 8 --daftar-ubin=ubin8              # daftar ubin 80 m
node scripts/track_topview.mjs 9222 8 ubin8/tiles.json ubin8       # render ubin (bisa dilanjutkan)
python scripts/track_limits.py 8 --ubin=ubin8                      # laporan saja
python scripts/track_limits.py 8 --ubin=ubin8 --tulis --objek-pendek=0   # perbaiki public/tracks/3d/8.json
```

Aspal = warna abu-abu berkroma rendah (+kerb, +garis putih), rumput/pasir/run-off terang bukan; garis tengah digeser ke tengah aspal bila keluar. Tembok = irisan mendatar segitiga tegak (tembok, pagar, pembatas) 0,4–1,1 m di atas jalan, dicari dengan menembakkan sinar ke samping dari tiap titik; `roadLeft/Right` tidak pernah lebih dari tembok − 1,2 m. Saat ini hanya dipakai untuk sirkuit 2 (Albert Park) dan 8 (Marina Bay), dengan `--objek-pendek=0` (semua objek tegak dihitung pembatas); nilai bawaan 2 mengabaikan objek terpencil ≤ 8 m seperti kubus di kotak grid. Setelah menulis ulang JSON, naikkan `TRACK_DATA_VERSION` di `lib/load-track.ts`.

Sirkuit 6 (Spa) dan 9 (Nürburgring) bentuk modelnya berbeda dari peta asli, jadi garis pandunya ditelusuri di aspal model (`'trace': True` + `wps`) dan ditengahkan di antara dua garis putih tepi lintasan. Setelah JSON lintasan dibuat ulang, rapikan berurutan (butuh numpy, scipy):

```bash
python scripts/refine_track_courses.py 9   # lurusan rata, tinggi permukaan tiap 1 m
python scripts/fix_kinks.py 9              # patahan garis tengah
python scripts/retrace.py 8                # potongan yang salah jalur (hanya 1, 2, 8; sekali per data baru)
python scripts/clamp_walls.py 9            # batas dinding = dinding yang terlihat di model
```

Naikkan `TRACK_DATA_VERSION` (`lib/load-track.ts`) setiap kali datanya berubah.

Foto sirkuit di menu ada di `public/tracks/*.jpg` (daftarnya di `components/track-art.tsx`), dan layar memuat sebelum balapan memakai `public/loading/sirkuit.webp`. Arena balap berjalan dalam layar penuh dengan lawan AI, beberapa sudut kamera, bantuan kemudi, audio mesin, peta, hasil balapan, serta kendali sentuh. WASD/panah untuk gas, rem, dan kemudi; C mengganti kamera, O menyalakan/mematikan autopilot, R kembali ke lintasan, M mematikan suara, dan Esc menjeda.

### Kamera POV dan autopilot

* **Samping driver** (kamera terakhir, tombol C): dari samping pintu driver, serong ke depan, supaya drivernya terlihat selama balapan; dari belakang ia tertutup atap mobil. Bila driver ditampilkan, kaca kabin semua mobil dibuat bening di balapan (`CABIN_GLASS`, `CLEAR_GLASS` di `lib/race/game.ts`).
* **POV driver** (tombol C): kamera di mata driver pemain di dalam kabin mobil asli. Kepala/helm driver disembunyikan, badan dan tangan di setir tetap terlihat; kamera ikut miring bersama mobil. Titik mata ada di `EYE` (`lib/driver-model.ts`). Layar yang digeser hanya memutar pandangan ke kiri/kanan; kamera lain bisa melihat ke segala arah.
* **Autopilot gas** dan **autopilot kemudi** (menu jeda → Pengaturan, ikon ⚙ di bar atas, tombol AUTO di layar sentuh, atau O): gas/rem otomatis mengikuti kecepatan garis balap dan menjaga jarak dari mobil di depan; kemudi otomatis mengikuti garis balap. Pemain tetap bisa mengambil alih kapan saja: menekan gas/rem mengalahkan autopilot gas, menekan belok mengalahkan autopilot kemudi (`drivePlayer` di `lib/race/game.ts`). Pilihan kamera dan autopilot tersimpan di browser.

### Safety car

Mobil ini bukan peserta: tidak ada di daftar mobil (`lib/game-data.ts`) maupun klasemen. Modelnya `public/cars/2019_mercedes-benz_amg_gtr_safety_car.glb`, logikanya `lib/race/safety-car.ts`.

* **Pembukaan**: berdiri di depan grid dengan lampu oranye berkedip, melaju saat lampu merah pertama menyala, lalu menepi.
* **Siaga**: parkir di luar aspal dengan lampu menyala. Tempatnya dicari sendiri dari data sirkuit (`parkingSpots`: minimal 4 m antara aspal dan tembok, tanah rata).
* **Bertugas**: tabrakan besar pemain (tembok di atas 17 m/detik, mobil lain di atas 14 m/detik) memanggilnya ke depan pemimpin balapan. Semua mobil berbaris tanpa menyalip (`queueSpeed` di `lib/race/game.ts`), laju pemain ikut dibatasi, dan setelah sekitar setengah putaran (paling lama 75 detik) ia masuk lalu balapan dilanjutkan. Tidak keluar di 14 detik pertama atau menjelang finis, paling banyak tiga kali per balapan. Bisa dimatikan di menu jeda → Pengaturan → Safety car.

### Aplikasi HP (PWA)

Game bisa dipasang seperti aplikasi: `app/manifest.ts` (nama, ikon di `public/icons`, layar penuh), `public/sw.js` (service worker: halaman menu dan gambar tetap terbuka saat sinyal putus; model 3D tetap butuh internet), dan `components/pwa.tsx` (pendaftaran service worker hanya di build produksi + tombol **Pasang** di bar atas dan menu ⚙). Di Android/Chrome tombol itu langsung memasang; di iPhone dan iPad (Chrome atau Safari) tombolnya membuka jendela **Unduh APEX** (`components/install-guide.tsx`): yang diunduh adalah profil web clip Apple (`app/apex.mobileconfig/route.ts`) yang menaruh ikon game layar penuh setelah dipasang lewat Pengaturan → Profil Diunduh. Profilnya belum ditandatangani, jadi iPhone menulis “Not Signed”. Cara tanpa unduh (Bagikan → Tambah ke Layar Utama) ada di jendela yang sama; browser di dalam aplikasi lain diarahkan ke Chrome. Di HP navigasi pindah ke bilah tab bawah, dan HUD balapan punya tata letak khusus potret dan landscape.

### Deploy (Vercel)

Project Vercel terhubung ke repo GitHub; setiap push ke `master` membuat deploy produksi. Model 3D disimpan dengan Git LFS, jadi **Git LFS harus dinyalakan** di Vercel (Project → Settings → Git → Git Large File Storage) lalu deploy ulang; tanpa itu yang ter-deploy hanya berkas penunjuk LFS (±130 byte) dan mobil/sirkuit gagal dimuat. `.lfsconfig` membuat Vercel (dan clone baru) tidak mengunduh model asli di `Track/` dan `Mobil Sport/` (±1,9 GB) supaya kuota bandwidth LFS GitHub tidak cepat habis; `.vercelignore` membuang folder sumber dan alat debug dari build.

Gambar daftar mobil ada di `public/thumbs` (nama file sama dengan model di `public/cars`, webp 480×270 berlatar transparan, sudut 3/4 depan). Saat menambah mobil baru, tambahkan juga gambarnya; bisa dibuat dengan `createCarStage(el, { thumbnail: true })` lalu `snapshot()`. Model yang depannya menghadap −z diputar lewat `TURN` di `scripts/optimize_cars.py`; setelah membangun ulang mobil, naikkan `CARS_VERSION` (`lib/car-loader.ts`) karena `/cars` disimpan browser sehari, dan versi foto di `thumbUrl` (`lib/game-data.ts`) bila fotonya berubah. Urutan membuat mobil: `optimize_cars.py` → `build_driver_seats.py` → `compress_cars.mjs` (tekstur WebP seukuran kebutuhan + geometri meshopt; skrip Python hanya bisa membaca model yang belum dipadatkan) → `build_wheels.mjs` → `level_cars.mjs` → `build_lite_cars.mjs`. Yang terakhir membuat versi garasi di `public/cars/lite`, satu-satunya model yang ditampilkan menu Mobil (menu utama dan balapan memakai model penuh; bayangan mobil di balapan juga memakai versi ini). Tiap mobil punya dua berkas: `.glb` (bentuk 30–105 ribu segitiga, bahan yang sama dengan model penuh, gambar kecil) dan `.tex` (gambar tajam 512–2048 px, diatur `SHARP`/`SHARPEST`). Mobil yang diklik baru masuk panggung setelah gambar tajamnya terpasang dan tidak pernah ditukar dengan model lain selama terlihat (`enterGarage` di `lib/car-stage.ts`), jadi tampilannya selalu satu. Skrip itu juga membandingkan hasilnya dengan model penuh dan membuang segitiga yang tembus. Naikkan `LITE_VERSION` (`lib/car-loader.ts`) setiap kali isinya berubah. Cat pabrikan untuk model yang polos ada di `FACTORY` (`lib/car-loader.ts`), dan titik mata kamera POV di `eye` pada `driver-seats.json`. Nilai kecepatan, akselerasi, dan handling adalah angka permainan, bukan data pabrikan.

HTML lama tetap tersedia di `Lamborghini Aventador Racing.html` sebagai sumber gameplay Three.js yang perlu dipakai saat porting tahap berikutnya. Tampilan sebelumnya dicadangkan di `_backup-tampilan-lama`.

### Driver

Menu **Driver** (`/driver`) berisi 5 pembalap fiksi, putra dan putri (`lib/drivers.ts`). Semuanya memakai model dari `Mobil Sport/driver` dengan pose duduk (`scripts/build_seated_driver.py` → `public/models/race-driver-seated.glb`), livery masing-masing (`python scripts/build_driver_variants.py` → `public/models/drivers/*.webp`), postur berbeda, dan kuncir rambut untuk driver putri (`lib/driver-model.ts`). Posisi duduk per mobil ada di `public/models/driver-seats.json` (`python scripts/build_driver_seats.py [file.glb ...]`): setir tiap mobil dicari dari peta kedalaman di depan driver (`scripts/steering_wheel.py`) atau nama materialnya (W14, MCL35M), driver disejajarkan di belakang setir, dan kursi digeser maju/mundur agar setir terjangkau selama helm masih di bawah atap. Di F1 driver duduk di depan roll hoop dengan hanya helm yang menyembul. Setiap setir lalu diukur teliti: poros `c` dan kemiringan `tilt`, jari-jari `half`, serta batas atas/bawah `top`/`bottom`, dipakai `lib/race/steering-wheel.ts` untuk memutar hanya setirnya; `build_driver_seats.py` tidak menimpa hasil ukur ini kecuali diberi `--setir`. Lengan diarahkan ke titik genggam setir dengan IK dua ruas di `lib/driver-arms.ts`, dan tangan ikut berputar bersama lingkar setir; sendi lengan diekspor `build_seated_driver.py` ke `race-driver-seated.json`. Driver pilihan duduk di mobil pemain di garasi, menu utama, dan balapan; lawan memakai driver lain. Tombol **Tampilkan/Sembunyikan driver** di garasi berlaku untuk garasi dan balapan.

### Roda dan suara mesin

* `public/flags.webp`: bendera pilihan negara driver, dibuat dengan `node scripts/build_flags.mjs <folder flags/4x3>` dari paket [flag-icons](https://github.com/lipis/flag-icons) (MIT, © Panayiotis Lipiridis); daftarnya di `lib/countries.ts`.
* `public/icons/ios/`: gambar pembuka aplikasi terpasang di iPhone/iPad, dibuat dengan `python scripts/build_ios_splash.py`.
* `public/models/driver-motion.bin`: gerak driver di menu Driver dan podium, dari rekaman gerak manusia (motion capture) CMU; dibuat dengan `python -I scripts/build_driver_motion.py <folder BVH>` dan diputar oleh `lib/driver-motion.ts`. The data used in this project was obtained from [mocap.cs.cmu.edu](http://mocap.cs.cmu.edu). The database was created with funding from NSF EIA-0196217. (Bebas dipakai untuk produk komersial.)
* `public/models/wheels.json`: letak keempat roda tiap mobil, dipakai `lib/race/wheels.ts` untuk memutar dan membelokkan roda. Setelah menambah atau mengganti mobil, jalankan `node scripts/build_wheels.mjs` (setelah `compress_cars.mjs`, karena isinya menunjuk nomor segitiga). Poros tiap roda diukur dari bannya, jadi camber dan roda depan yang membelok pada modelnya tetap berputar lurus; kaliper rem diam. `node scripts/level_cars.mjs` meratakan model yang bannya tidak menapak rata.
* Tampilan arena: `lib/race/arena.ts` (langit, cahaya, kabut tiap cuaca), `lib/race/surface.ts` (aspal, rumput, genangan, bayangan matahari), `lib/race/film.ts` (kamera film: gambar sampai 8K yang dirapatkan atau pembesar tajam, bayangan celah, pendar cahaya, penghalus tepi, warna, tanpa buram gerak; bila perangkat menolaknya, adegan digambar langsung), `lib/race/grass.ts` (rumput 3D di sekitar pemain), `lib/race/rubber.ts` (jejak karet di jalur balap), `lib/race/far-detail.ts` (detail jauh yang tak terlihat dilewati), `lib/race/rain.ts` (tetes hujan, kabut air dari ban, tetes di kaca, lampu hujan), `lib/race/effects.ts` (percikan, asap, serpihan tabrakan), `lib/race/reflections.ts` (sirkuit terpantul di cat dan kaca), `lib/race/car-shadows.ts` (bayangan matahari mobil yang tajam di dekat ban dan melembut menjauh, serta teduh kolong menurut bentuk tiap mobil), dan `lib/race/dashboard.ts` (panel instrumen menyala di kamera POV).
* `public/scenery`: foto langit dan tekstur tanah, dibuat dengan `python scripts/build_scenery.py <folder unduhan>` dari bahan CC0 [Poly Haven](https://polyhaven.com) (`kloofendal_48d_partly_cloudy_puresky`, `kloofendal_overcast_puresky`, `kloppenheim_06_puresky`, `overcast_soil_puresky`, `asphalt_pit_lane`, `aerial_asphalt_01`) dan [ambientCG](https://ambientcg.com) (`Grass004`). Naikkan `SCENERY_VERSION` (`lib/race/scenery.ts`) bila isinya berubah.
* Serat karbon (`lib/carbon-fiber.ts`): dipasang pada bahan yang namanya memuat "carbon"; mobil yang bahannya bernama lain didaftarkan di `NAMED`.
* `lib/race/engine-sounds.ts`: karakter suara tiap mobil (loop, rentang nada, berat, serak, kecerahan, dan `pops` = letupan knalpot saat mengerem; hanya terdengar di mobil F1). Ubah angkanya untuk menyetel satu mobil.
* `lib/race/exhaust.ts`: letak ujung knalpot mobil F1. Hanya mobil di daftar ini yang menyemburkan api, meletup, dan memercikkan bunga api saat mengerem.
* `legs: false` pada `driver-seats.json` (mobil F1): letak driver dan mata disetel tangan terhadap halo, jadi `build_driver_seats.py` melewatinya, dan kaki driver tidak digambar karena tersembunyi di dalam hidung mobil.
* Tembok: `course.wallDepth` (`lib/race/course.ts`) memeriksa keempat sudut bodi mobil pemain terhadap muka tembok, dan `keepInside` (`lib/race/game.ts`) menahan kamera belakang tetap di dalam lintasan.
* `public/audio/engines`: loop mesin hasil olahan `scripts/build_engine_loops.py`.

### Atribusi aset

`public/models/race-driver.glb` — “Race Car Driver - Low Poly” oleh tomkart, dari [Sketchfab](https://sketchfab.com/3d-models/race-car-driver-low-poly-0fedfae53537473ba2ee3d9b722e0c66), berlisensi [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Aset ini dasar kelima driver (livery dan kuncir rambut adalah modifikasi).

`public/audio/engines/*.wav` — dibuat dari efek suara [ElevenLabs](https://elevenlabs.io/sound-effects) (elevenlabs.io), lalu dipotong dan diratakan nadanya. Paket gratis ElevenLabs mewajibkan atribusi ini tetap ada; pemakaian komersial mengikuti ketentuan mereka.

Foto sirkuit dari Wikimedia Commons, dipotong ke 1376×768, berlisensi [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) (hasil potongannya berlisensi sama):

* `public/tracks/albert-park.jpg` — “Turn 11 at the 2026 Australian Grand Prix (028A8465)” oleh Yu Chu Chin (Pangalau), [sumber](https://commons.wikimedia.org/wiki/File:Turn_11_at_the_2026_Australian_Grand_Prix_(028A8465).jpg).

Foto Albert Park pilihan pemilik proyek (stok Shutterstock 2285052683, dari `Track/imgres.htm`) disimpan lokal di `Track/albert-park-shutterstock.jpg` dan tidak ikut di-commit/deploy karena butuh lisensi Shutterstock. Setelah punya lisensinya, salin ke `public/tracks/albert-park.jpg` dan naikkan `?v=` di `components/track-art.tsx`.

* `public/tracks/marina-bay.jpg` — “1 singapore f1 night race 2012 city skyline” oleh chensiyuan, [sumber](https://commons.wikimedia.org/wiki/File:1_singapore_f1_night_race_2012_city_skyline.jpg).
