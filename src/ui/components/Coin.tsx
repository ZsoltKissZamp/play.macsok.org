// The coin of a toss, beside who won it (a game's, and a tournament match's).
import { serverNow } from '../../api';
import { Icon } from './Icon';

/** A toss this recent (ms) is shown with the coin turning: the moment it fell, on every phone. */
const FRESH = 15_000;

/** `at`: when it was tossed. */
export function Coin({ at }: { at: number }) {
  return (
    <span className={serverNow() - at < FRESH ? 'coin coin-flip' : 'coin'} aria-hidden="true">
      <Icon name="coin" />
    </span>
  );
}
