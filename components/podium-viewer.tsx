'use client';

import { useEffect, useRef, useState } from 'react';
import type { Driver } from '@/lib/drivers';

/** Podium 3D juara 1-2-3 (hanya juara 1 memegang piala). drivers[0] = juara 1. */
export default function PodiumViewer({ drivers }: { drivers: Driver[] }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const key = drivers.map(driver => driver.id).join('|');

  useEffect(() => {
    let dead = false;
    let dispose: (() => void) | undefined;
    import('@/lib/podium-stage')
      .then(({ createPodiumStage }) => createPodiumStage(host.current!, drivers))
      .then(stage => {
        if (dead) stage.dispose();
        else dispose = stage.dispose;
      })
      .catch(() => !dead && setFailed(true));
    return () => {
      dead = true;
      dispose?.();
    };
    // Podium dibuat ulang hanya bila susunan juaranya berubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (failed) return null;
  return <div className="podium-view" ref={host} aria-hidden="true" />;
}
