import type { Metadata } from 'next';
import DriverSelect from '@/components/driver-select';

export const metadata: Metadata = { title: 'Pilih Driver' };

export default function DriverPage() {
  return <DriverSelect />;
}
