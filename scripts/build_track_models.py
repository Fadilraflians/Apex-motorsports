"""Menyiapkan 10 sirkuit dari folder Track untuk game.

Sumber : Track/*.glb (tidak diubah)
Hasil  : public/tracks/3d/{id}.glb   model ringan (dipotong per petak, tekstur WebP)
         public/tracks/3d/{id}.json  garis balap, lebar aspal, dinding, ketinggian permukaan
         lib/track-layouts.ts        denah untuk peta di menu dan HUD
Pakai  : python scripts/build_track_models.py [id ...]       (butuh numpy, scipy, pillow, opencv)
         --tanpa-model  hanya hitung ulang data lintasan

Garis balap diambil dari permukaan aspal model itu sendiri (lihat track_course.py), sehingga
mobil selalu melaju tepat di atas jalan yang terlihat.
"""
import json
import sys
import time
from pathlib import Path

import numpy as np

from track_cache import CACHE, draw_map
from track_course import (RES, Surfaces, centre_on_bands, centre_on_stripes, fit_to_stripes, stripe_report, smooth_jerk, edge_stripes, obstacle_mask, centre_on_road, find_loop, track_bands, orient, resample, road_profile,
                          smooth_loop, trace_route, trace_waypoints, wall_distances)
from track_files import FILES
from track_glb import ROOT, Track
from track_model import build_model

TARGET = ROOT / 'public' / 'tracks' / '3d'
SPACING = 2.0
LATERAL = np.arange(-30, 30.01, 2.5)

# Waypoint berurutan searah balap (wp[0] -> wp[1] = garis start lurus menuju tikungan 1).
TRACK_SPECS = {
    1: {
        # cota_pits_22 sendirian membentuk seluruh putaran lintasan; material lain = tambalan,
        # jalan servis, pit, dan paddock (cota_pits_29 sangat luas).
        'method': 'medial',
        'materials': ('cota_pits_22',),
        'exclude': 'track_exclude_1.json',
        'straighten': 'auto',
        'map_rotation': 'auto',
        # lurusan utama menuju T1 (hairpin menanjak), searah jarum jam berlawanan
        'wps': [(-500, 795), (-420, 847)],
    },
    2: {
        # Albert Park (Melbourne) tata letak 2018. Garis tengah dari relasi OSM "Albert Park Circuit"
        # (osm/2.json dari osm/albert-park/*.osm lewat osm_from_api.py --relasi 280443), diselaraskan ke model.
        # OSM sudah tata letak 2021+ (chicane T9-T10 dihapus): bagian itu mengikuti aspal model (detour).
        'method': 'osm',
        'materials': ('PAT_rolex.004_65', 'PAT_rolex.004_30', 'PAT_rolex.004_27', 'PAT_rolex.004_85'),
        'osm': {
            'start_way': -1,  # GP loop
            'transform': (-1.2871, 0.99344, -46.35, -64.68),
            'kerbs': ('PAT_rolex.004_73', 'PAT_rolex.004_16'),
            'detours': [
                [(40, -760), (121, -470), (105, -400), (60, -370), (38, -320)],
                # tikungan timur (T13-T14): garis OSM memotong rumput di dalam tikungan
                {'direct': True, 'points': [(723, 711), (727, 753), (727, 787), (709, 799), (668, 816), (626, 833),
                                            (586, 845), (541, 864), (500, 873)]},
                # tikungan terakhir: lintasan utama di luar, bukan pulau pemisah jalur masuk pit
                {'direct': True, 'points': [(280, 749), (247, 764), (214, 763), (185, 748), (160, 723)]},
            ],
            # garis OSM di sisi timur meleset beberapa meter ke rumput/balik pagar: tengah pita aspal
            'between_walls': {'keep': [((40, -760), (38, -320)), ((723, 711), (500, 873)), ((280, 749), (160, 723))]},
        },
        'straighten': 'auto',
        'straight_bow': 1.0,
        'map_rotation': 'auto',
        # garis start di lurusan pit (Aughtie Drive), searah jarum jam menuju T1
        'wps': [(50, 645), (0, 592)],
    },
    3: {
        # Garis tengah diukur otomatis dari pita aspal (find_loop). Start di lurusan utama,
        # arah balap searah jarum jam: lurusan -> T1 (kanan) -> T2 -> T3 ... -> T14 -> lurusan.
        'method': 'medial',
        # Pita aspal lintasan di GLB (MOTOROLA_96 mengelilingi seluruh sirkuit, dua lainnya sambungan kecil).
        'materials': ('MOTOROLA_96', 'MOTOROLA_53', 'MOTOROLA_8'),
        # Cat di atas aspal (kotak grid, garis start): tetap bagian lintasan saat mencari pita aspal.
        'paint': ('MOTOROLA_80',),
        # Pit lane memakai material aspal yang sama dengan lurusan, dan chicane lama sebelum T13
        # (ditutup tembok sejak 2023) masih beraspal: keduanya dikeluarkan dari pencarian garis.
        'exclude': 'track_exclude_3.json',
        # Bagian lurus (lurusan utama, lurusan belakang) diluruskan: runoff beraspal dan garis
        # start membuat garis tengah hasil ukur sedikit berkelok.
        'straighten': 'auto',
        # Garis start = gantry lampu start utama (grid di belakangnya), arah menuju T1.
        'wps': [(269.2, -46.1), (230.0, 5.0)],
        # Panel lampu start di model (tekstur kotak lampu + logo F1): dinyalakan saat hitung mundur.
        'start_lights': 'MOTOROLA_92',
        # Kotak grid yang dicat di aspal (MOTOROLA_80): pusat mobil (meter sebelum gantry, lane +kanan/-kiri).
        # Depan kotak pole 40,5 m di belakang gantry AWS, lalu selang-seling kiri/kanan.
        'grid': [(-42.85, 3.75), (-54.35, -3.75), (-60.85, 3.75), (-69.85, -3.75)],
        # Peta di menu/HUD: putar agar lurusan utama mendatar di bawah dan T1 di kiri.
        'map_rotation': 'auto',
    },
    4: {
        # Bugatti: semua aspal di model memakai 01_-_Default (termasuk jalan 24 Jam, paddock, parkir),
        # jadi rute ditentukan titik panduan per sektor dari pita jalan berurutan di model:
        # lurusan utama (barat) -> Dunlop -> S -> hairpin timur laut -> diagonal -> loop selatan.
        'method': 'route',
        'materials': ('01_-_Default.002', 'ROADREAL2_WET.002', 'ROADREAL3_WET.002'),
        'exclude': 'track_exclude_4.json',
        # aspal tertutup bidang tanah (FPOLE): pakai garis tepi lintasan untuk menengahkan & lebar
        'edge_stripes': 'ROADTSTRIPE.002',
        'smooth_jerk': 40000,
        'fit_stripes': 3000,
        'straights': [((-22, 300), (10, -140))],
        'straighten': 'auto',
        'straight_bow': 1.5,
        # orientasi model sudah sama dengan peta resmi (lurusan start di kiri, mengarah ke atas)
        # urutan tikungan peta resmi: start -> T1 -> Dunlop (T2-T4) -> La Chapelle (T5-T6) -> Musee (T7)
        # -> Garage Vert (T8) -> lurusan panjang -> S Chemin aux Boeufs (T9-T10) -> S Bleus (T11-T12)
        # -> Raccordement (T13-T14) -> lurusan start
        # Titik tengah antara garis tepi lintasan (ROADTSTRIPE), urut tikungan peta resmi:
        # lurusan -> T1 -> Dunlop (T2-T4) -> La Chapelle (T5-T6) -> kaki A -> Musee (T7) -> kaki B
        # -> Garage Vert (T8) -> lurusan panjang -> S Chemin aux Boeufs (T9-T10) -> S Bleus (T11)
        # -> T12 -> jalan barat daya -> Raccordement (T13-T14) -> lurusan start
        'wps': [(-3, 40), (6, -100), (58, -300), (90, -400), (215, -500), (274, -565), (271, -590), (283, -620), (349, -656), (400, -693), (446, -734), (480, -768),
                (511, -800), (565, -828), (614, -790), (584, -679), (493, -600), (400, -556), (377, -500), (400, -462), (450, -455), (500, -475), (551, -500),
                (660, -600), (830, -640), (628, -450), (456, -250), (436, -225), (418, -201), (335, 150), (262, 255), (210, 220),
                (108, 220), (66, 330), (53, 372), (16, 384), (-12, 372), (-24, 345), (-14, 220)],
    },
    5: {
        # Shanghai International Circuit (menggantikan Spa-Francorchamps 2009). Model: Track/shanghai_international_circuit.glb
        # (dari Track/source/shanghai_compressed.glb). Aspal 'tarmac' juga menutupi runoff dan jalan penghubung di infield,
        # jadi rute ditentukan waypoint yang mengikuti garis balap bercat di model (material 'raceline'):
        # lurusan start -> T1-T3 (siput kanan) -> T4-T5 -> hairpin T6 -> T7-T8 -> T9-T10 -> T11 -> T12-T13 (siput atas)
        # -> lurusan belakang 1,2 km -> hairpin T14 -> T15-T16 -> lurusan start. Searah jarum jam; pit lane tidak dipakai.
        'method': 'route',
        'materials': ('tarmac', 'raceline', 'skid', 'Line_asf'),
        # pit lane juga beraspal 'tarmac' dan sejajar lurusan start: dikeluarkan agar rute tetap di lintasan
        'exclude': 'track_exclude_5.json',
        # alpha tekstur aspal Shanghai = peta kilap, bukan transparansi
        'opaque': ('tarmac',),
        'edge_lines': ('Line_asf',),
        # racing line & bekas ban = lapisan transparan di atas aspal (di GLB tertulis OPAQUE, jadi tampak hitam pekat);
        # tekstur pit lane hitam polos: pakai tekstur aspal
        'model_materials': {
            'raceline': {'overlay': True},
            'skid': {'overlay': True},
            'Pit_lane': {'texture_from': 'tarmac', 'tint': 0.85},
            # pohon, pagar, dan payung tertulis OPAQUE di GLB aslinya: latar tembus pandangnya tampak hitam
            **{name: {'cutout': True} for name in (
                'Recinto', 'sha_barrier_grandstandboundary_a', 'tree04a', 'tree04b', 'tree06a', 'treeline', 'sha_distantbuildings_a',
                'sha_barrier_pitwall_a!0', 'aa_4', 'aa_1!0', 'sha_grandstand_underbrolly_b_02')},
        },
        'paint': ('sha_gridlines_a',),
        # gerbang spanduk di atas lintasan: bukan permukaan jalan (tinggi jalan tidak boleh diambil dari sini)
        'not_road': ('sha_banner_greyframe_a', 'sha_banner_startfinish_a', 'sha_banner_pitentrance_a'),
        # hiasan, bukan dinding: papan iklan Pirelli rebah di lereng dekat T5, tiang kecil nomor grid di aspal
        'not_wall': ('Pirelli_NEW', 'wall8'),
        # lebar lintasan = aspal bersambung dari garis tengah (runoff memakai material 'Out', tidak terhitung)
        'surface_width': ('tarmac', 'raceline', 'skid', 'Line_asf', 'sha_gridlines_a'),
        'straighten': 'auto',
        'straight_bow': 1.5,
        'map_rotation': 'auto',
        'start_lights': 'core_start_lights_a',
        # garis start di bawah gantry lampu start / spanduk start-finish, menuju T1
        'wps': [
            (-108.0, 380.0), (-250.0, 420.0), (-345.0, 442.5), (-405.0, 447.0), (-472.5, 420.0), (-499.5, 352.5),
            (-480.0, 300.0), (-427.5, 282.0), (-402.0, 315.0), (-409.5, 360.0), (-387.0, 396.0), (-352.5, 387.0),
            (-336.0, 337.5), (-360.0, 240.0), (-435.0, 180.0), (-510.0, 97.5), (-555.0, 15.0), (-592.5, -90.0),
            (-607.5, -157.5), (-577.5, -177.0), (-532.5, -142.5), (-495.0, -82.5), (-442.5, 15.0), (-397.5, 82.5),
            (-337.5, 120.0), (-270.0, 120.0), (-202.5, 75.0), (-165.0, -7.5), (-127.5, -52.5), (-75.0, -64.5),
            (-30.0, -45.0), (0.0, 7.5), (25.5, 52.5), (60.0, 60.0), (97.5, 22.5), (112.5, -15.0),
            (60.0, -105.0), (-15.0, -225.0), (-75.0, -322.5), (-112.5, -405.0), (-165.0, -397.5), (-202.5, -382.5),
            (-232.5, -412.5), (-240.0, -472.5), (-210.0, -517.5), (-150.0, -540.0), (-90.0, -532.5), (-45.0, -495.0),
            (60.0, -322.5), (210.0, -105.0), (360.0, 150.0), (510.0, 390.0), (600.0, 510.0), (609.0, 529.5),
            (570.0, 537.0), (525.0, 502.5), (450.0, 420.0), (397.5, 330.0), (367.5, 277.5), (315.0, 277.5),
            (240.0, 292.5), (170.0, 313.0), (100.0, 329.0), (30.0, 345.0),
        ],
    },
    6: {
        # Bentuk Spa di model ini tidak persis sama dengan peta asli (OSM meleset sampai ~20 m), jadi garis pandu
        # ditelusuri di aspal model ('trace': titik wps), lalu ditengahkan di antara dua garis putih tepi lintasan.
        # Eau Rouge-Raidillon: jalur balap (bekas ban + kerb merah), bukan jalur keluar pit di sebelahnya;
        # Rivage: tikungan luar (kerb di kedua sisi), bukan jalur baru di sisi dalam.
        'method': 'osm',
        'materials': ('asph.001', 'asph_new.001', 'asph_patch_joint.001', 'groove_custom.001', 'groove1.001',
                      'groove2.001', 'groove3.001'),
        'osm': {'trace': True, 'kerbs': ('line.001',)},
        'straighten': 'auto',
        'straight_bow': 1.0,
        'map_rotation': 'auto',
        'wps': [
            (-364, -805), (-393, -850), (-433, -917), (-448, -957), (-433, -969), (-407, -960), (-340, -930),
            (-247, -883), (-187, -843), (-133, -793), (-67, -717), (7, -637), (47, -590), (80, -565), (113, -545),
            (147, -523), (167, -490), (180, -460), (188, -423), (197, -390), (217, -360), (237, -330), (260, -293),
            (290, -253), (317, -217), (364, -147), (393, -65), (423, 31), (482, 201), (549, 401), (579, 490),
            (612, 578), (622, 616), (622, 640), (615, 661), (594, 678), (575, 699), (567, 722), (571, 752),
            (584, 796), (596, 831), (594, 858), (584, 875), (542, 904), (453, 967), (379, 1030), (335, 1063),
            (305, 1070), (272, 1052), (261, 1022), (276, 985), (320, 952), (369, 918), (395, 890), (404, 867),
            (395, 837), (379, 790), (359, 733), (342, 680), (324, 615), (305, 533), (287, 444), (272, 404),
            (246, 367), (201, 348), (142, 348), (80, 359), (28, 396), (-9, 455), (-39, 536), (-76, 647), (-105, 721),
            (-135, 773), (-172, 788), (-216, 777), (-253, 759), (-290, 756), (-327, 773), (-364, 825), (-409, 907),
            (-439, 959), (-476, 981), (-513, 970), (-594, 918), (-639, 870), (-647, 818), (-627, 751), (-601, 684),
            (-535, 596), (-491, 548), (-450, 512), (-391, 478), (-336, 448), (-304, 428), (-254, 403), (-218, 376),
            (-182, 337), (-154, 299), (-136, 266), (-123, 230), (-109, 188), (-90, 147), (-77, 111), (-72, 70),
            (-78, 29), (-97, -16), (-124, -73), (-149, -130), (-170, -184), (-186, -239), (-195, -303), (-200, -370),
            (-208, -430), (-206, -452), (-191, -456), (-165, -458), (-151, -473), (-158, -493), (-178, -527),
            (-208, -573), (-247, -630), (-293, -703), (-328, -755),
        ],
    },
    7: {
        # Garis tengah dari bentuk sirkuit asli di OpenStreetMap (osm/7.json, satu way "Hungaroring";
        # "Bokszutca" = pit lane tidak dipakai), diselaraskan ke model lalu ditengahkan di koridor aspal.
        # Aspal lintasan = drs_floor _76 (+ tambalan _56); kerb = _0/_1/_2 (tekstur merah-putih).
        'method': 'osm',
        'materials': ('drs_floor_a_01.001_76', 'drs_floor_a_01.001_56'),
        'osm': {
            'start_way': 231328650,
            'transform': (1.3955, 0.99969, 34.5, 48.5),
            'kerbs': ('drs_floor_a_01.001_0', 'drs_floor_a_01.001_1', 'drs_floor_a_01.001_2'),
        },
        'straighten': 'auto',
        'straight_bow': 1.0,
        'map_rotation': 'auto',
        # garis start di lurusan utama, arah menuju T1
        'wps': [
            (-240, 355), (-590, 25), (-360, 125), (-155, 205), (-205, 40),
            (-205, -55), (10, -355), (75, -605), (360, -220), (390, 210),
            (165, 425), (25, 325), (-5, 385), (55, 460), (105, 540), (10, 555),
        ],
    },
    8: {
        # Marina Bay Street Circuit (Singapura), tata letak sebelum 2023. Garis tengah dari relasi OSM
        # "Marina Bay Street Circuit" (osm/8.json dari osm/marina-bay.osm: putaran dicari lewat graf jalan
        # anggotanya, ~4,97 km = tata letak 2023). Model masih punya seksi lama yang memutari tribun
        # The Float (T16-T19): bagian itu mengikuti aspal model (detour). Arah balap berlawanan jarum jam.
        'method': 'osm',
        # aspal saja: 11001Mtl_87/_8 = atap tribun miring di atas lurusan start (bukan jalan)
        'materials': ('11001Mtl_14', '11001Mtl_15', '11001Mtl_96'),
        'osm': {
            'start_way': -1,  # GP loop
            'transform': (-179.9855, 0.99997, 71.7, 191.51),
            'kerbs': ('11001Mtl_16', '11001Mtl_72'),
            'detours': [
                [(-200, 50), (-145, 0), (0, -50), (130, 0), (180, 70)],
                # T1-T3: pita aspal berbekas ban (bukan run-off bercat biru / jalur keluar pit di sebelahnya)
                [(-560, 545), (-556, 567), (-540, 575), (-517, 577), (-500, 580), (-479, 592), (-460, 613),
                 (-443, 628), (-425, 629), (-411, 614), (-409, 590)],
                # hairpin mengelilingi pulau segitiga (garis OSM memotong pulau dan membentuk simpul)
                {'direct': True, 'points': [(402, 327), (412, 305), (421, 286), (430, 269), (441, 262), (452, 267), (461, 280), (473, 295), (489, 312)]},
                # Jembatan Anderson: dek jalan, bukan trotoar di sisinya
                {'direct': True, 'points': [(601, -255), (612, -238), (630, -224), (651, -209), (672, -194), (687, -183), (703, -170)]},
            ],
            # sirkuit jalan raya: tengah ruas jalan di antara pembatas beton (bukan trotoar di baliknya)
            'between_walls': {'keep': [((-560, 545), (-409, 590)), ((402, 327), (489, 312)), ((601, -255), (703, -170))]},
        },
        'straighten': 'auto',
        'straight_bow': 1.0,
        'map_rotation': 'auto',
        # garis start di lurusan pit (Republic Boulevard), menuju T1 (Sheares)
        'wps': [(-620, 150), (-615, 300)],
    },
    9: {
        # Bentuk Nürburgring GP di model berbeda dari peta asli (bagian selatan meleset 25-40 m), jadi garis pandu
        # ditelusuri di aspal model ('trace': titik wps), lalu ditengahkan di antara dua garis putih tepi lintasan.
        # Mercedes Arena dipakai (tata letak GP), chicane NGK lewat sisi kiri (garis waktu + kerb di kedua sisi).
        'method': 'osm',
        'materials': ('asph.003', 'asph_new.001'),
        'osm': {'trace': True, 'kerbs': ('lines.003',)},
        'straighten': 'auto',
        'straight_bow': 1.0,
        'map_rotation': 'auto',
        'wps': [
            (-913, 2786), (-985, 2857), (-1018, 2895), (-1043, 2920), (-1068, 2941), (-1093, 2960),
            (-1115, 2977), (-1163, 3010), (-1193, 3025), (-1210, 3003), (-1202, 2977), (-1177, 2923), (-1156, 2877),
            (-1170, 2830), (-1210, 2811), (-1290, 2825), (-1350, 2847), (-1375, 2880), (-1353, 2911), (-1293, 2918),
            (-1275, 2937), (-1275, 2977), (-1280, 3006), (-1294, 3094), (-1309, 3162), (-1337, 3262), (-1362, 3331),
            (-1371, 3375), (-1359, 3412), (-1325, 3441), (-1269, 3466), (-1242, 3494), (-1245, 3525), (-1275, 3545),
            (-1387, 3603), (-1481, 3675), (-1562, 3769), (-1612, 3853), (-1653, 3887), (-1687, 3869), (-1692, 3837),
            (-1669, 3806), (-1606, 3744), (-1512, 3656), (-1469, 3600), (-1464, 3556), (-1480, 3494), (-1481, 3456),
            (-1466, 3400), (-1425, 3275), (-1394, 3169), (-1359, 3069), (-1366, 3044), (-1394, 3025), (-1450, 3000),
            (-1502, 2974), (-1529, 2951), (-1537, 2915), (-1520, 2886), (-1485, 2845), (-1449, 2798), (-1385, 2717), (-1323, 2630), (-1290, 2597),
            (-1237, 2573), (-1077, 2533), (-863, 2480), (-848, 2466), (-848, 2430), (-820, 2414), (-777, 2397),
            (-725, 2383), (-675, 2371), (-637, 2362), (-607, 2359), (-582, 2370), (-566, 2390), (-562, 2410),
            (-569, 2430), (-582, 2447), (-600, 2465), (-637, 2502), (-664, 2534), (-747, 2618), (-830, 2702), (-872, 2745),
        ],
    },
    10: {
        # Garis tengah dari bentuk sirkuit GP asli di OpenStreetMap (osm/10.json: Abbey -> Farm -> Village
        # -> The Loop -> Aintree -> Wellington -> Brooklands -> Luffield -> Woodcote -> Copse -> Maggotts
        # -> Becketts -> Chapel -> Hangar -> Stowe -> Vale -> Club -> Hamilton Straight), diselaraskan
        # ke model lalu ditengahkan di koridor aspal antara kerb. Aspal sirkuit International/National
        # di infield tidak dipakai. "National Pit Straight" adalah lintasan, jadi hanya "pit lane" yang dilewati.
        'method': 'osm',
        'materials': ('asphalt.001',),
        'osm': {
            'start_way': 169854842,  # Abbey
            'avoid': ('pit lane', 'circuitpit', 'circuit pit', 'moto', 'kart'),
            'transform': (-1.5381, 1.00143, 40.42, -69.03),
            'kerbs': ('Curb_new.001', 'curb.001'),
        },
        'straighten': 'auto',
        'straight_bow': 1.0,
        'map_rotation': 'auto',
        # garis start di Hamilton Straight (Wing), arah menuju Abbey
        'wps': [
            (-368, 212), (-268, 65), (-155, -10), (185, -155), (265, -205), (-220, -595),
            (-270, -550), (-200, -830), (325, -870), (415, -210), (380, -25),
            (0, 810), (-505, 430), (-412, 280),
        ],
    },
}


# Kotak grid yang dicat di aspal tiap sirkuit: pusat mobil (meter sebelum garis start, lane +kanan/-kiri),
# diukur dari garis/stiker kotak grid di model (garis depan kotak - 2,45 m, atau pusat stiker kotak).
GRID_BOXES = {
    10: [(-25.68, -3.47), (-33.96, 3.54), (-41.93, -3.32), (-49.94, 3.44), (-57.98, -3.35), (-66.01, 3.36), (-73.91, -3.46), (-81.91, 3.41), (-89.86, -3.41), (-97.86, 3.4), (-105.87, -3.41), (-113.99, 3.34), (-121.8, -3.4), (-129.89, 3.5), (-137.84, -3.23), (-145.94, 3.66), (-153.72, -3.2), (-162.02, 3.37), (-169.35, -4.06), (-178.06, 2.67)],
    1: [(-7.96, 3.8), (-15.96, -2.97), (-23.95, 3.8), (-31.96, -2.95), (-39.95, 3.8), (-47.96, -2.95), (-55.95, 3.8), (-63.95, -2.94), (-71.95, 3.81), (-79.95, -2.94), (-87.95, 3.81), (-95.96, -2.94), (-103.95, 3.82), (-111.97, -2.93), (-119.96, 3.82), (-127.95, -2.93), (-135.93, 3.81), (-143.95, -2.92), (-151.95, 3.84), (-159.94, -2.91)],
    2: [(-2.59, -2.91), (-10.61, 3.71), (-18.87, -2.74), (-27.5, 3.85), (-34.74, -2.84), (-43.05, 3.71), (-51.1, -2.93), (-59.34, 4.01), (-67.32, -2.61), (-75.59, 4.03)],
    3: [(-46.47, 3.07), (-54.68, -3.23), (-62.38, 3.17), (-70.44, -3.15), (-78.34, 3.12), (-86.56, -3.17), (-94.43, 3.2), (-102.48, -3.12), (-110.33, 3.18), (-118.39, -2.93), (-126.29, 3.11), (-134.51, -3.17), (-142.38, 3.39), (-150.44, -3.12), (-157.81, 2.49), (-166.44, -3.19), (-174.34, 3.08)],
    4: [(-150.92, -3.41), (-159.12, -0.35), (-166.75, -4.17), (-174.5, -0.36), (-182.16, -4.05), (-189.75, -0.08), (-197.34, -4.16), (-205.13, 0.57), (-212.38, -3.81), (-220.53, 0.24), (-228.08, -3.9), (-235.89, 0.2), (-243.57, -4.26), (-251.35, -0.32), (-259.37, -4.8), (-267.73, -0.18), (-275.35, -5.14)],
    5: [(-40.52, -1.26), (-49.43, 3.11), (-58.35, -1.28), (-67.42, 3.11), (-76.17, -1.3), (-85.25, 3.09), (-94.0, -1.34), (-103.08, 3.06), (-111.83, -1.36), (-120.91, 3.04), (-129.66, -1.39), (-138.73, 3.01), (-147.48, -1.42), (-156.56, 2.99), (-165.32, -1.45), (-174.4, 2.96), (-183.15, -1.47), (-192.22, 2.93), (-200.97, -1.51), (-210.06, 2.91)],
    6: [(-97.67, 4.36), (-105.72, -4.35), (-113.62, 4.31), (-121.67, -4.34), (-129.57, 4.31), (-137.62, -4.33), (-145.61, 4.26), (-153.66, -4.31), (-161.61, 4.26), (-169.66, -4.39), (-177.59, 4.29), (-185.64, -4.42), (-193.64, 4.26), (-201.69, -4.38), (-209.54, 4.27), (-217.61, -4.34), (-225.61, 4.31), (-233.59, -4.39), (-241.68, 4.28), (-249.6, -4.38)],
    7: [(-119.39, -1.72), (-127.43, 5.32), (-135.36, -1.59), (-143.47, 4.76), (-151.17, -2.45), (-159.56, 4.09), (-167.05, -3.22), (-175.5, 3.38), (-183.32, -3.28), (-191.53, 3.63), (-199.42, -3.3), (-207.43, 3.74), (-215.09, -3.01), (-222.63, 4.18), (-231.37, -2.71), (-239.55, 4.22), (-247.4, -2.84), (-255.38, 4.2), (-263.49, -2.94), (-271.26, 4.42)],
    8: [(-11.0, 3.12), (-18.18, -3.03), (-26.8, 2.93), (-34.43, -3.5), (-42.74, 3.0), (-50.88, -2.81)],
    9: [(-9.4, -3.83), (-17.33, 4.12), (-25.35, -3.86), (-33.29, 4.1), (-41.35, -3.85), (-49.31, 4.13), (-57.32, -3.89), (-65.33, 4.13), (-73.33, -3.86), (-81.32, 4.15), (-89.34, -3.84), (-97.33, 4.16), (-105.31, -3.78), (-113.25, 4.07), (-121.36, -3.83), (-129.29, 4.17), (-137.33, -3.78), (-145.25, 4.08), (-153.38, -3.67), (-161.27, 4.29)],
}

def smooth_adaptive(xz, strong_sigma=8.0, light_sigma=2.5):
    """Haluskan garis: kuat di bagian lurus/tikungan lebar, ringan di tikungan tajam.

    Getaran kecil garis hasil ukur membuat bantuan kemudi membelokkan mobil sendiri."""
    from scipy import ndimage
    strong = ndimage.gaussian_filter1d(xz, strong_sigma, axis=0, mode='wrap')
    light = ndimage.gaussian_filter1d(xz, light_sigma, axis=0, mode='wrap')
    big = ndimage.gaussian_filter1d(xz, 10, axis=0, mode='wrap')
    heading = np.unwrap(np.arctan2(np.gradient(big[:, 1]), np.gradient(big[:, 0])))
    radius = SPACING / np.maximum(np.abs(np.gradient(heading)), 1e-6)
    weight = np.clip((radius - 45) / 105, 0, 1)
    weight = ndimage.gaussian_filter1d(weight, 5, mode='wrap')
    return light * (1 - weight[:, None]) + strong * weight[:, None]


def straighten_range(xz, idx, taper=15):
    """Ratakan titik-titik idx (berurutan) ke garis lurus (PCA), dengan peralihan halus di ujung."""
    pts = xz[idx]
    centre = pts.mean(0)
    direction = np.linalg.svd(pts - centre)[2][0]
    projected = centre + np.outer((pts - centre) @ direction, direction)
    k = np.arange(len(idx))
    weight = np.clip(np.minimum(k, len(idx) - 1 - k) / taper, 0, 1)
    weight = 0.5 - 0.5 * np.cos(np.pi * weight)
    out = xz.copy()
    out[idx] = pts * (1 - weight[:, None]) + projected * weight[:, None]
    return out


def straighten_auto(xz, min_length=150.0, max_curve=1 / 700, max_bow=3.0):
    """Cari bagian lintasan yang lurus lalu ratakan kelokan kecilnya.

    Bagian lurus = lengkung garis yang sangat dihaluskan < max_curve sepanjang >= min_length,
    dan garis itu menyimpang < max_bow meter dari garis lurus (tikungan panjang tidak tersentuh)."""
    from scipy import ndimage
    n = len(xz)
    # skala besar (~60 m): kelokan kecil akibat runoff tidak dihitung sebagai tikungan
    smooth = ndimage.gaussian_filter1d(xz, 30, axis=0, mode='wrap')
    heading = np.unwrap(np.arctan2(np.gradient(smooth[:, 1]), np.gradient(smooth[:, 0])))
    curve = np.abs(np.gradient(heading)) / SPACING
    flat = curve < max_curve
    if flat.all():
        return xz, []
    start = int(np.argmin(flat))  # mulai dari titik tidak lurus agar putaran tidak terbelah
    runs, current = [], []
    for step in range(n):
        k = (start + step) % n
        if flat[k]:
            current.append(k)
        elif current:
            runs.append(current)
            current = []
    if current:
        runs.append(current)
    done = []
    for run in runs:
        if len(run) * SPACING < min_length:
            continue
        idx = np.array(run)
        pts = smooth[idx]
        centre = pts.mean(0)
        direction = np.linalg.svd(pts - centre)[2][0]
        offset = pts - centre
        bow = np.abs(offset[:, 0] * direction[1] - offset[:, 1] * direction[0]).max()
        if bow > max_bow:
            continue
        xz = straighten_range(xz, idx)
        done.append((int(idx[0]), int(idx[-1])))
    return xz, done


def start_light_panels(track, xz, centre, material, reach=15.0):
    """Panel lampu start di model: posisi, lebar, tinggi, dan arah hadap (ke grid)."""
    names = [m.get('name') for m in track.materials]
    if material not in names:
        return []
    a, b, c, m = track.triangles()
    sel = m == names.index(material)
    if not sel.any():
        return []
    a, b, c = a[sel], b[sel], c[sel]
    cen = (a + b + c) / 3
    normal = np.cross(b - a, c - a)
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-9)
    from scipy.spatial import cKDTree
    dist, index = cKDTree(xz).query(cen[:, [0, 2]], distance_upper_bound=reach)
    ok = np.isfinite(dist)
    tangent = np.roll(xz, -2, 0) - np.roll(xz, 2, 0)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    panels = []
    for i in np.unique(index[ok]):
        group = ok & (index == i)
        t = tangent[i]
        facing = normal[group][:, [0, 2]] @ t
        front = facing < -0.8  # sisi yang menghadap mobil yang datang
        if front.sum() < 50:
            continue
        p = cen[group][front]
        lateral = -(p[:, 0] - xz[i, 0]) * t[1] + (p[:, 2] - xz[i, 1]) * t[0]
        along = (p[:, 0] - xz[i, 0]) * t[0] + (p[:, 2] - xz[i, 1]) * t[1]
        lat0, lat1 = np.percentile(lateral, [1, 99])
        h0, h1 = np.percentile(p[:, 1], [1, 99])
        mid = (lat0 + lat1) / 2
        x = xz[i, 0] + t[0] * along.min() - t[1] * mid
        z = xz[i, 1] + t[1] * along.min() + t[0] * mid
        panels.append({
            'index': int(i),
            'x': round(float(x), 2), 'z': round(float(z), 2), 'y': round(float((h0 + h1) / 2), 2),
            'width': round(float(lat1 - lat0), 2), 'height': round(float(h1 - h0), 2),
            # arah hadap panel = melawan arah balap
            'heading': round(float(np.arctan2(-t[0], -t[1])), 4),
        })
    # gabungkan panel dari indeks yang bersebelahan
    merged = []
    for panel in sorted(panels, key=lambda p: p['index']):
        if merged and abs(panel['index'] - merged[-1]['index']) <= 2:
            continue
        merged.append(panel)
    return merged


BARRIER_WORDS = ('barrier', 'wall', 'muro', 'rail', 'recinto', 'armco', 'fence')


def surface_reach(track, xz, materials, cell=0.5, far=14.0, not_wall=(), exclude=(), edge_lines=(), edge_from=4.0):
    """Jarak dari garis tengah ke ujung aspal bersambung (material `materials`) di kiri dan kanan tiap titik.
    Pembatas (tembok pit, pagar, armco) selalu menghentikan pencarian walau aspal berlanjut di baliknya."""
    import cv2
    from scipy import ndimage as nd
    names = [m.get('name') for m in track.materials]
    lo = xz.min(0) - 40
    size = np.ceil((xz.max(0) + 40 - lo) / cell).astype(int)
    surface = np.zeros((size[1], size[0]), np.uint8)
    for part in track.parts:
        if part['material'] is None or names[part['material']] not in materials:
            continue
        tri = (part['POSITION'][part['indices']][:, :, [0, 2]] - lo) / cell
        cv2.fillPoly(surface, list(np.round(tri * 4).astype(np.int32)), 1, shift=2)
    surface = nd.binary_closing(surface, np.ones((3, 3)), iterations=2)
    # Pembatas = sisi tegak bermaterial tembok/pagar yang berdiri di permukaan aspal (bukan atap/layar di atas lintasan).
    from scipy.spatial import cKDTree
    road_points = np.concatenate([part['POSITION'][:, [0, 1, 2]] for part in track.parts
                                  if part['material'] is not None and names[part['material']] in materials])
    road_tree = cKDTree(road_points[:, [0, 2]])
    blocked = np.zeros_like(surface, np.uint8)
    for part in track.parts:
        name = (names[part['material']] or '').lower() if part['material'] is not None else ''
        if not any(word in name for word in BARRIER_WORDS) or names[part['material']] in not_wall:
            continue
        tri3 = part['POSITION'][part['indices']]
        normal = np.cross(tri3[:, 1] - tri3[:, 0], tri3[:, 2] - tri3[:, 0])
        normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-9)
        foot = tri3[:, :, 1].min(1)
        _, nearest = road_tree.query(tri3.mean(1)[:, [0, 2]])
        standing = (np.abs(normal[:, 1]) < 0.45) & (foot < road_points[nearest, 1] + 1.0)
        if not standing.any():
            continue
        tri = np.round((tri3[standing][:, :, [0, 2]] - lo) / cell * 4).astype(np.int32)
        cv2.polylines(blocked, list(tri), True, 1, shift=2)
    # Area yang dikecualikan (mis. jalur pit) juga dianggap tembok.
    for polygon in exclude:
        cv2.fillPoly(blocked, [np.round((np.asarray(polygon, float) - lo) / cell * 4).astype(np.int32)], 1, shift=2)
    surface &= blocked == 0
    # Garis putih tepi lintasan = batas lintasan: jalan keluar darurat/jalan servis di baliknya tidak dihitung.
    lines = np.zeros_like(surface, np.uint8)
    for part in track.parts:
        if part['material'] is not None and names[part['material']] in edge_lines:
            tri = (part['POSITION'][part['indices']][:, :, [0, 2]] - lo) / cell
            cv2.fillPoly(lines, list(np.round(tri * 4).astype(np.int32)), 1, shift=2)
    tangent = np.roll(xz, -1, 0) - np.roll(xz, 1, 0)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    side = np.column_stack([-tangent[:, 1], tangent[:, 0]])
    steps = np.arange(0.5, far + 0.01, 0.25)
    result = []
    for direction in (-1.0, 1.0):
        out = np.zeros(len(xz))
        for i in range(len(xz)):
            p = (xz[i] + direction * side[i] * steps[:, None] - lo) / cell
            ci = np.clip(p[:, 0].astype(int), 0, size[0] - 1)
            cj = np.clip(p[:, 1].astype(int), 0, size[1] - 1)
            # aspal berakhir bila 3 m berturut-turut bukan aspal (logo/kotak grid yang dicat bukan ujung jalan)
            on = surface[cj, ci].astype(np.int32)
            run = np.convolve(1 - on, np.ones(12, np.int32), 'full')[11:]
            ends = np.nonzero(((run >= 12) & (on == 0)) | (blocked[cj, ci] > 0) | ((lines[cj, ci] > 0) & (steps >= edge_from)))[0]
            out[i] = steps[ends[0]] if len(ends) else steps[-1]
        result.append(out)
    return result[0], result[1]


def centre_on_surface(track, xz, materials, rounds=3, not_wall=(), exclude=(), edge_lines=()):
    """Geser garis ke tengah aspal bersambung (kiri = kanan), halus dan dibatasi 4 m per putaran."""
    from scipy import ndimage as nd
    for _ in range(rounds):
        left, right = surface_reach(track, xz, materials, not_wall=not_wall, exclude=exclude, edge_lines=edge_lines)
        tangent = np.roll(xz, -1, 0) - np.roll(xz, 1, 0)
        tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
        side = np.column_stack([-tangent[:, 1], tangent[:, 0]])
        shift = nd.gaussian_filter1d(np.clip((right - left) / 2, -4, 4), 6, mode='wrap')
        xz = resample(xz + side * shift[:, None], SPACING)
    return xz


def build_course(track_id, track):
    spec = TRACK_SPECS[track_id]
    surfaces = Surfaces(track, not_road=spec.get('not_road', ()), opaque=spec.get('opaque', ()), extra_road=spec.get('opaque', ()))
    wps = spec['wps']
    exclude = ()
    if spec.get('exclude'):
        exclude = list(json.loads((Path(__file__).parent / spec['exclude']).read_text(encoding='utf-8')).values())
    osm_stripes = None
    if spec.get('method') == 'osm':
        from track_osm import osm_course
        xz, grid, width_mask, masks, osm_stripes = osm_course(track, surfaces, dict(spec, id=track_id), exclude, SPACING)
    elif spec.get('method') == 'medial':
        debug = {}
        xz, grid, width_mask, depth = find_loop(surfaces, debug=debug, materials=spec.get('materials'), exclude=exclude)
        masks = debug['masks']
    elif spec.get('method') == 'route':
        # rute lewat waypoint, hanya di atas aspal lintasan (bukan paddock/jalan servis)
        debug = {}
        route_points = wps
        if spec.get('guide'):
            # garis panduan rapat (mis. garis lama yang bentuknya sudah benar): titik tiap ~80 m
            guide = json.loads((Path(__file__).parent / spec['guide']).read_text(encoding='utf-8'))
            g = np.column_stack([guide['x'], guide['z']])
            g = orient(g, wps[0], wps[1])
            seg = np.linalg.norm(np.diff(np.vstack([g, g[:1]]), axis=0), axis=1)
            cum = np.concatenate([[0], np.cumsum(seg)])
            route_points = [tuple(g[np.searchsorted(cum, d, side='right') - 1]) for d in np.arange(0, cum[-1] - 40, spec.get('guide_spacing', 80))]
        xz, grid, width_mask, masks, depth = trace_route(surfaces, route_points, spec['materials'], exclude=exclude, debug=debug)
        print(f"   bagian rute di luar aspal: {debug['offroad']:.1%}")
    else:
        xz, grid, width_mask, road, masks, depth = trace_waypoints(
            surfaces, wps, closing=spec['closing'], radius=spec['radius']
        )
    xz = resample(xz, SPACING)
    if spec.get('method') != 'osm':
        # garis OSM sudah halus dan tepat di tengah koridor: tidak dihaluskan/digeser lagi
        xz = smooth_loop(xz, 4)
        xz = orient(xz, wps[0], wps[1])
        xz = centre_on_road(xz, width_mask, grid)
        xz = resample(smooth_loop(xz, 8), SPACING)
    band_materials = None
    if spec.get('method') in ('medial', 'route'):
        names = [m.get('name') for m in track.materials]
        band_materials = [names.index(n) for n in spec.get('materials', ()) + spec.get('paint', ()) if n in names]
        if band_materials:
            from scipy import ndimage as nd
            band_allowed = nd.binary_dilation(width_mask, iterations=2)
            band_walls = obstacle_mask(track, grid, masks['ground'])
            white_break = spec.get('white_break', True)
            # tengah pita aspal di antara garis putih/kerb/tembok, bukan runoff atau pit lane
            xz = resample(centre_on_bands(xz, grid, masks['material'], band_materials, surfaces.kinds, surfaces.colours,
                                          allowed=band_allowed, obstacles=band_walls, white_break=white_break), SPACING)
        if spec.get('edge_stripes'):
            # garis tepi lintasan di model: tengah = antara garis tepi kiri dan kanan
            xz = resample(centre_on_stripes(track, xz, spec['edge_stripes']), SPACING)
        xz = resample(smooth_adaptive(xz), SPACING)
    xz = orient(xz, wps[0], wps[1])
    if spec.get('straighten') == 'auto':
        xz, straight_parts = straighten_auto(xz, max_bow=spec.get('straight_bow', 3.0))
        print('   bagian lurus diratakan:', straight_parts)
    if spec.get('smooth_jerk'):
        # hilangkan patahan/zig-zag (termasuk sambungan lurusan) tanpa memotong tikungan
        xz = resample(smooth_jerk(xz, spec['smooth_jerk']), SPACING)
        xz = orient(xz, wps[0], wps[1])
    if spec.get('edge_stripes') and spec.get('fit_stripes'):
        # akhir: tepat di tengah koridor aspal antara dua garis tepi, tetap halus
        from track_corridor import Stripes, fit_corridor, corridor_report
        stripes = Stripes(track, spec['edge_stripes'])
        road_mats = spec['materials'] + spec.get('paint', ())
        xz = resample(fit_corridor(track, xz, None, road_mats, exclude=exclude, lam=spec['fit_stripes'], stripes=stripes), SPACING)
        xz = orient(xz, wps[0], wps[1])
        for a_pt, b_pt in spec.get('straights', ()):
            # lurusan yang ditentukan: rata total (garis tengah koridor bisa bergoyang karena kotak grid/garis start)
            i0 = int(np.argmin(np.linalg.norm(xz - np.array(a_pt), axis=1)))
            i1 = int(np.argmin(np.linalg.norm(xz - np.array(b_pt), axis=1)))
            idx = np.arange(i0, i1 + 1) if i1 > i0 else np.concatenate([np.arange(i0, len(xz)), np.arange(0, i1 + 1)])
            pts = xz[idx]; c0 = pts.mean(0); dirn = np.linalg.svd(pts - c0)[2][0]
            bow = np.abs((pts - c0) @ np.array([-dirn[1], dirn[0]])).max()
            xz = straighten_range(xz, idx, taper=30)
            print(f'   lurusan {a_pt}->{b_pt}: titik {i0}..{i1}, simpangan sebelum diratakan {bow:.2f} m')
        xz, auto_parts = straighten_auto(xz, max_curve=1 / 600, max_bow=1.5)
        print('   lurusan otomatis setelah koridor:', auto_parts)
        off, wid, pen = corridor_report(track, xz, None, road_mats, exclude=exclude, stripes=stripes)
        ok = np.isfinite(off)
        bad = np.where(ok & (np.abs(off) > 0.8))[0]
        print(f'   cek: di dalam koridor {ok.mean():.0%}, |dari tengah| rata2 {np.abs(off[ok]).mean():.2f} m, >0.8 m di {len(bad)} titik',
              [(int(i), round(float(off[i]), 1)) for i in bad[:: max(1, len(bad) // 15)]])
        outside = np.where(~ok)[0]
        runs = np.split(outside, np.where(np.diff(outside) > 1)[0] + 1) if len(outside) else []
        print('   di luar koridor (rentang titik):', [(int(r[0]), int(r[-1])) for r in runs if len(r) > 3])
        print(f'   koridor bergaris tepi dua sisi {np.mean(pen == 0):.0%}, satu sisi {np.mean(pen == 1):.0%}, tanpa {np.mean(pen == 2):.0%}')
    if spec.get('surface_width'):
        xz = orient(centre_on_surface(track, xz, spec['surface_width'], not_wall=spec.get('not_wall', ()), exclude=exclude, edge_lines=spec.get('edge_lines', ())), wps[0], wps[1])
        xz, _ = straighten_auto(xz, max_bow=spec.get('straight_bow', 3.0))
    CACHE.mkdir(exist_ok=True)
    draw_map(track_id, grid, masks, path=xz, points=wps, out=CACHE / f'final{track_id}.png')
    heights, centre, left, right, normal = road_profile(surfaces, xz, width_mask, grid, LATERAL)
    wall_left, wall_right = wall_distances(track, xz, centre, normal, not_wall=spec.get('not_wall', ()))
    left = np.clip(smooth_loop(left[:, None], 3)[:, 0], 4.5, 22)
    right = np.clip(smooth_loop(right[:, None], 3)[:, 0], 4.5, 22)
    if band_materials:
        # Lebar lintasan = pita aspal di antara garis tepi (runoff tidak termasuk).
        from scipy import ndimage as nd
        start, end, _ = track_bands(xz, grid, masks['material'], band_materials, surfaces.kinds, surfaces.colours, allowed=band_allowed,
                                    obstacles=band_walls, white_break=white_break)
        for values, band in ((left, -start), (right, end)):
            ok = np.isfinite(band) & (band > 2)
            filled = np.where(ok, band, values)
            filled = nd.minimum_filter1d(filled, 5, mode='wrap')
            filled = nd.gaussian_filter1d(filled, 2, mode='wrap')
            values[:] = np.clip(filled, 3.5, 14)
        print('   lebar pita aspal: median', float(np.median(left + right)), 'min', float((left + right).min()))
    if spec.get('edge_stripes'):
        from scipy import ndimage as nd
        sl, sr = edge_stripes(track, xz, spec['edge_stripes'])
        for values, edge in ((left, -sl), (right, sr)):
            ok = np.isfinite(edge)
            filled = np.where(ok, edge + 0.5, values)
            filled = nd.gaussian_filter1d(nd.minimum_filter1d(filled, 5, mode='wrap'), 2, mode='wrap')
            values[:] = np.clip(filled, 3.5, 12)
        print('   garis tepi ditemukan di', f'{np.isfinite(sl + sr).mean():.0%}', 'titik; lebar median', float(np.median(left + right)))
    if spec.get('surface_width'):
        from scipy import ndimage as nd
        reach_left, reach_right = surface_reach(track, xz, spec['surface_width'], not_wall=spec.get('not_wall', ()), exclude=exclude,
                                                 edge_lines=spec.get('edge_lines', ()))
        for values, edge in ((left, reach_left), (right, reach_right)):
            # median: celah sempit antar material (kotak grid, sambungan) tidak membuat lintasan menyempit sesaat
            filled = nd.gaussian_filter1d(nd.median_filter(edge, 11, mode='wrap'), 2, mode='wrap')
            values[:] = np.clip(filled, 3.5, 11.5)
        print(f'   lebar aspal: median {np.median(left + right):.1f} m, min {(left + right).min():.1f} m, '
              f'selisih kiri-kanan median {np.median(np.abs(left - right)):.1f} m')
    if osm_stripes is not None:
        from track_osm import corridor_widths, line_widths
        if spec['osm'].get('trace'):
            left, right, found = line_widths(xz, osm_stripes)
        else:
            left, right, found = corridor_widths(track, xz, spec, osm_stripes, exclude)
        print(f'   koridor aspal ditemukan di {found:.0%} titik; lebar median {np.median(left + right):.1f} m, min {(left + right).min():.1f} m')
    # Aspal di balik tembok (runoff berpagar) bukan bagian lintasan: lebar dibatasi tembok.
    left = np.maximum(np.minimum(left, wall_left - 1.2), 3.5)
    right = np.maximum(np.minimum(right, wall_right - 1.2), 3.5)
    wall_left = np.maximum(wall_left, left + 1.5)
    wall_right = np.maximum(wall_right, right + 1.5)
    relative = np.round((heights - centre[:, None]) * 100).astype(int)
    data = {
        'id': track_id,
        'spacing': SPACING,
        'x': np.round(xz[:, 0], 2).tolist(),
        'z': np.round(xz[:, 1], 2).tolist(),
        'y': np.round(centre, 2).tolist(),
        'roadLeft': np.round(left, 1).tolist(),
        'roadRight': np.round(right, 1).tolist(),
        'wallLeft': np.round(wall_left, 1).tolist(),
        'wallRight': np.round(wall_right, 1).tolist(),
        'lateral': LATERAL.tolist(),
        'heights': relative.reshape(-1).tolist(),
    }
    grid = GRID_BOXES.get(track_id) or spec.get('grid')
    if grid:
        data['grid'] = [{'s': s_, 'lane': lane} for s_, lane in grid]
    if spec.get('start_lights'):
        data['startLights'] = start_light_panels(track, xz, centre, spec['start_lights'])
        print('   panel lampu start:', data['startLights'])
    length = float(np.sum(np.linalg.norm(np.diff(np.vstack([xz, xz[:1]]), axis=0), axis=1)))
    return data, length


def write_layouts():
    """lib/track-layouts.ts dari data lintasan yang sudah dibuat."""
    lines = [
        '// Dibuat oleh scripts/build_track_models.py dari model GLB di folder Track. Jangan diedit manual.',
        '',
        'export type TrackLayout = {',
        '  width: number;',
        '  /** Putaran peta (radian) agar denah tampil seperti peta resmi; tanpa pencerminan. */',
        '  rotation?: number;',
        '  /** Titik tengah lintasan berurutan sesuai arah balap: x, z, tinggi (meter). */',
        '  points: number[];',
        '};',
        '',
        'export const layouts: Record<number, TrackLayout> = {',
    ]
    ids = sorted(int(p.stem) for p in TARGET.glob('*.json') if p.stem.isdigit())
    for track_id in ids:
        path = TARGET / f'{track_id}.json'
        data = json.loads(path.read_text(encoding='utf-8'))
        step = 4
        values = []
        for i in range(0, len(data['x']), step):
            values += [round(data['x'][i], 1), round(data['z'][i], 1), round(data['y'][i], 1)]
        width = round(float(np.median(np.array(data['roadLeft']) + np.array(data['roadRight']))), 1)
        rotation = ''
        if TRACK_SPECS.get(track_id, {}).get('map_rotation') == 'auto':
            # arah balap di garis start menghadap ke kiri peta (lurusan utama mendatar)
            dx = data['x'][40] - data['x'][0]
            dz = data['z'][40] - data['z'][0]
            rotation = f' rotation: {np.pi - np.arctan2(dz, dx):.4f},'
        lines.append(f'  {track_id}: {{ width: {width},{rotation} points: [{",".join(str(v) for v in values)}] }},')
    lines.append('};')
    (ROOT / 'lib' / 'track-layouts.ts').write_text('\n'.join(lines) + '\n', encoding='utf-8')


def main():
    args = sys.argv[1:]
    skip_model = '--tanpa-model' in args
    skip_course = '--hanya-model' in args
    wanted = [int(a) for a in args if a.isdigit()] or sorted(FILES)
    TARGET.mkdir(parents=True, exist_ok=True)
    for track_id in wanted:
        t = time.time()
        source = ROOT / 'Track' / FILES[track_id]
        track = Track(source)
        length = 0.0
        if not skip_course:
            data, length = build_course(track_id, track)
            (TARGET / f'{track_id}.json').write_text(json.dumps(data, separators=(',', ':')), encoding='utf-8')
        info = ''
        if not skip_model:
            stats = build_model(track, TARGET / f'{track_id}.glb', overrides=TRACK_SPECS[track_id].get('model_materials'))
            size = (TARGET / f'{track_id}.glb').stat().st_size / 1e6
            info = f'model {source.stat().st_size / 1e6:.0f} -> {size:.0f} MB, {stats["meshes"]} potongan, {stats["triangles"]} segitiga'
        print(f'{track_id:2} {FILES[track_id][:38]:38} lintasan {length:6.0f} m  {info}  ({time.time() - t:.0f} dtk)', flush=True)
    if not skip_course:
        write_layouts()


if __name__ == '__main__':
    main()
