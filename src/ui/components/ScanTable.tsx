// "Scan the QR code": the camera for a table's sticker (or an event's code), where one may book.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { scannedRoute } from '../../app/links';
import { useT } from '../../i18n';
import { Scanner } from './Scanner';
import { Icon } from './Icon';
import { Button } from './controls';

/** For a button that opens the camera; `window` goes beside it. */
export function useScanTable() {
  const t = useT();
  const nav = useNavigate();
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** One of ours opens its page (a table, an event…), anything else is said so. */
  const scanned = (text: string) => {
    const route = scannedRoute(text);
    if (!route) return setError('home_scan_not_ours');
    setScanning(false);
    nav(route);
  };
  return {
    open: () => {
      setError(null);
      setScanning(true);
    },
    window: scanning && <Scanner title={t('home_scan_camera')} noCameraText={t('home_scan_no_camera')} error={error} onText={scanned} onClose={() => setScanning(false)} />,
  };
}

export function ScanTableButton({ size }: { size?: 'big' }) {
  const t = useT();
  const scan = useScanTable();
  return (
    <>
      <Button type="button" kind="primary" size={size} onClick={scan.open}>
        <Icon name="scan" /> {t('home_scan_button')}
      </Button>
      {scan.window}
    </>
  );
}
