'use client';

import { useEffect, useRef, useState } from 'react';
import { carUrl, prefetchCar } from '@/lib/car-loader';
import { createCarStage, type CarStage } from '@/lib/car-stage';

type Load = { state: 'loading' | 'ready' | 'error'; progress: number };

type Props = {
  file: string;
  color: string | null;
  zoom?: boolean;
  onPaintable?: (paintable: boolean) => void;
  showDriver?: boolean;
};

export default function CarViewer({ file, color, zoom = true, onPaintable, showDriver = false }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<CarStage | null>(null);
  const [load, setLoad] = useState<Load>({ state: 'loading', progress: 0 });
  const [hasShownModel, setHasShownModel] = useState(false);

  useEffect(() => {
    prefetchCar(file);
  }, [file]);

  useEffect(() => {
    let dead = false;
    let created: CarStage | undefined;
    createCarStage(host.current!, { zoom })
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

  useEffect(() => {
    void stage?.setDriverVisible(showDriver);
  }, [stage, showDriver]);

  useEffect(() => {
    if (!stage) return;
    let stale = false;
    setLoad({ state: 'loading', progress: 0 });
    stage
      .setCar(carUrl(file), progress => !stale && setLoad({ state: 'loading', progress }))
      .then(info => {
        if (stale || !info) return;
        setLoad({ state: 'ready', progress: 100 });
        setHasShownModel(true);
        onPaintable?.(info.paintable);
      })
      .catch(() => !stale && setLoad({ state: 'error', progress: 0 }));
    return () => {
      stale = true;
    };
  }, [stage, file, onPaintable]);

  return (
    <div className="car-viewer">
      <div className={`car-viewer-canvas ${hasShownModel ? 'is-ready' : ''}`} ref={host} />
      {load.state !== 'ready' && (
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
