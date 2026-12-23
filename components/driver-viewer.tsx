'use client';

import { useEffect, useRef, useState } from 'react';
import type { DriverStage } from '@/lib/driver-stage';
import type { Driver } from '@/lib/drivers';

/** Driver berdiri (tanpa mobil) di panggung 3D yang bisa diputar. */
export default function DriverViewer({ driver }: { driver: Driver }) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<DriverStage | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let dead = false;
    let created: DriverStage | undefined;
    import('@/lib/driver-stage')
      .then(({ createDriverStage }) => createDriverStage(host.current!))
      .then(next => {
        if (dead) return next.dispose();
        created = next;
        setStage(next);
      })
      .catch(() => !dead && setState('error'));
    return () => {
      dead = true;
      created?.dispose();
    };
  }, []);

  useEffect(() => {
    if (!stage) return;
    stage.setDriver(driver)
      .then(shown => shown && setState('ready'))
      .catch(() => setState('error'));
  }, [stage, driver]);

  return (
    <div className="car-viewer">
      <div className={`car-viewer-canvas ${state === 'ready' ? 'is-ready' : ''}`} ref={host} />
      {state !== 'ready' && (
        <div className="viewer-status" role="status">
          <span>{state === 'loading' ? 'Memuat driver' : 'Model driver gagal dimuat'}</span>
          {state === 'loading' && <div className="viewer-progress"><i style={{ width: '60%' }} /></div>}
        </div>
      )}
    </div>
  );
}
