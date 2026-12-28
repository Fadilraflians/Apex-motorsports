'use client';

import { useEffect, useRef, useState } from 'react';
import { carUrl } from '@/lib/car-loader';
import { cars } from '@/lib/game-data';
import { createCarStage, type CarStage } from '@/lib/car-stage';
import type { Driver } from '@/lib/drivers';
import type { AeroMode } from '@/lib/car-aero';

type Load = { state: 'loading' | 'ready' | 'error'; progress: number };

type Props = {
  file: string;
  color: string | null;
  zoom?: boolean;
  onPaintable?: (paintable: boolean) => void;
  showDriver?: boolean;
  /** Driver yang duduk di mobil saat showDriver aktif. */
  driver?: Driver;
  /** Kamera mendekat ke kokpit. */
  focusDriver?: boolean;
  /** Tampilan aerodinamika (peta tekanan dan aliran udara). */
  aero?: AeroMode | null;
  /** Mobil yang mungkin dipilih berikutnya (tetangga): disiapkan di GPU setelah mobil ini tampil. */
  nearby?: string[];
  /** Semua mobil yang bisa dipilih, terdekat dulu: versi garasinya disiapkan agar pergantian tanpa jeda. */
  choices?: string[];
  /** Mobil yang sedang disorot kursor: disiapkan saat itu juga. */
  hovered?: string | null;
};

export default function CarViewer({ file, color, zoom = true, onPaintable, showDriver = false, driver, focusDriver = false, aero = null, nearby, choices, hovered = null }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<CarStage | null>(null);
  const [load, setLoad] = useState<Load>({ state: 'loading', progress: 0 });
  // Keterangan memuat baru muncul bila mobil benar-benar harus ditunggu (unduhan pertama di jaringan lambat).
  const [slow, setSlow] = useState(false);
  const previous = useRef(file);

  useEffect(() => {
    let dead = false;
    let created: CarStage | undefined;
    // Ditunda satu microtask: pemasangan yang langsung dibatalkan (StrictMode) tidak sempat mengambil
    // renderer bersama dari panggung yang benar-benar tampil.
    Promise.resolve()
      .then(() => (dead ? Promise.reject(new Error('cancelled')) : createCarStage(host.current!, { zoom })))
      .then(next => {
        if (dead) return next.dispose();
        created = next;
        setStage(next);
      })
      .catch(() => !dead && setLoad({ state: 'error', progress: 0 }));
    return () => {
      dead = true;
      created?.dispose();
      setStage(null);
    };
  }, [zoom]);

  useEffect(() => {
    stage?.setColor(color);
  }, [stage, color]);

  // Driver dipilih sebelum ditampilkan agar model default tidak sempat dimuat.
  useEffect(() => {
    if (!stage) return;
    void (async () => {
      if (driver) await stage.setDriver(driver);
      await stage.setDriverVisible(showDriver);
    })();
  }, [stage, showDriver, driver]);

  useEffect(() => {
    stage?.setDriverFocus(focusDriver && showDriver);
  }, [stage, focusDriver, showDriver]);

  useEffect(() => {
    stage?.setAero(aero);
  }, [stage, aero]);

  // Sebelum mobilnya dipasang: panggung perlu tahu ini garasi, supaya sejak awal memakai versi garasi.
  const every = choices?.join('|') ?? '';
  useEffect(() => {
    if (stage && every) stage.preload(every.split('|').map(carUrl));
  }, [stage, every]);

  // Tidak ada foto pengganti: mobil lama tetap tampil sampai mobil 3D pilihan siap, lalu keduanya bertukar tempat.
  useEffect(() => {
    if (!stage) return;
    let stale = false;
    const order = (name: string) => cars.findIndex(item => item.file === name);
    const direction = order(file) < order(previous.current) ? -1 : 1;
    previous.current = file;
    setLoad({ state: 'loading', progress: 0 });
    setSlow(false);
    const wait = window.setTimeout(() => setSlow(true), 450);
    stage
      .setCar(carUrl(file), progress => !stale && setLoad({ state: 'loading', progress }), direction)
      .then(info => {
        if (stale || !info) return;
        window.clearTimeout(wait);
        setLoad({ state: 'ready', progress: 100 });
        onPaintable?.(info.paintable);
      })
      .catch(() => !stale && setLoad({ state: 'error', progress: 0 }));
    return () => {
      stale = true;
      window.clearTimeout(wait);
    };
  }, [stage, file, onPaintable]);

  useEffect(() => {
    if (stage && hovered) stage.prepare(carUrl(hovered));
  }, [stage, hovered]);

  // Tetangga disiapkan satu per satu selagi pemain melihat mobil ini.
  const queue = nearby?.join('|') ?? '';
  const settled = load.state === 'ready';
  useEffect(() => {
    if (!stage || !settled || !queue) return;
    const timers = queue.split('|').map((name, index) => window.setTimeout(() => stage.prepare(carUrl(name)), 700 + index * 900));
    return () => timers.forEach(timer => window.clearTimeout(timer));
  }, [stage, settled, queue]);

  return (
    <div className="car-viewer">
      <div className="car-viewer-canvas" ref={host} />
      {(load.state === 'error' || (load.state === 'loading' && slow)) && (
        <div className="viewer-status" role="status">
          {load.state === 'loading' ? (
            <>
              <span>Memuat model 3D {load.progress > 0 && `${load.progress}%`}</span>
              <div className="viewer-progress"><i style={{ width: `${load.progress}%` }} /></div>
            </>
          ) : (
            <span>Model gagal dimuat</span>
          )}
        </div>
      )}
    </div>
  );
}
