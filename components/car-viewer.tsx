'use client';

import { useEffect, useRef, useState } from 'react';
import { carUrl, prefetchCar } from '@/lib/car-loader';
import { thumbUrl } from '@/lib/game-data';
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
};

export default function CarViewer({ file, color, zoom = true, onPaintable, showDriver = false, driver, focusDriver = false, aero = null }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<CarStage | null>(null);
  const [load, setLoad] = useState<Load>({ state: 'loading', progress: 0 });
  // Mobil yang sudah tampil di panggung. Selama mobil pilihan belum siap, panggung menampilkan fotonya, bukan mobil lama.
  const [shown, setShown] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(true);

  useEffect(() => {
    prefetchCar(file);
  }, [file]);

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

  useEffect(() => {
    if (!stage) return;
    let stale = false;
    setLoad({ state: 'loading', progress: 0 });
    // Mobil yang sudah pernah dibuka siap hampir seketika: foto baru dipasang bila perlu menunggu.
    const poster = window.setTimeout(() => setWaiting(true), 90);
    // Ditunda sebentar agar menekan panah berkali-kali tidak mengolah semua mobil yang dilewati.
    const start = window.setTimeout(() => {
      stage
        .setCar(carUrl(file), progress => !stale && setLoad({ state: 'loading', progress }))
        .then(info => {
          if (stale || !info) return;
          window.clearTimeout(poster);
          setLoad({ state: 'ready', progress: 100 });
          setShown(file);
          setWaiting(false);
          onPaintable?.(info.paintable);
        })
        .catch(() => !stale && setLoad({ state: 'error', progress: 0 }));
    }, 60);
    return () => {
      stale = true;
      window.clearTimeout(poster);
      window.clearTimeout(start);
    };
  }, [stage, file, onPaintable]);

  return (
    <div className="car-viewer">
      <div className={`car-viewer-canvas ${shown && !waiting ? 'is-ready' : ''}`} ref={host} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={`car-viewer-poster ${waiting ? 'is-shown' : ''}`} src={thumbUrl(file.replace(/\.glb$/, ''))} alt="" aria-hidden="true" />
      {load.state !== 'ready' && waiting && (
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
