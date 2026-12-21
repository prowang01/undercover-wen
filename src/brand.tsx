import { useState } from 'react';
import { EVENT_TITLE, LOGO_SRC } from './theme';

/** Logo Wen (médaillon rond). Décoratif : le nom est toujours écrit à côté. Repli : rien, le titre reste. */
export function WenLogo({ size }: { size: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <span className="wen-logo" style={{ width: size, height: size }} aria-hidden>
      <img src={LOGO_SRC} alt="" decoding="async" draggable={false} onError={() => setFailed(true)} />
    </span>
  );
}

const SUBTITLE = EVENT_TITLE ? `${EVENT_TITLE} · Réseaux Wen` : 'Réseaux Wen';

/** Logo à côté d’« Undercover Wen », avec le titre de l’événement quand il est actif. */
export function Brand({ hero = false }: { hero?: boolean }) {
  return (
    <div className={`brand ${hero ? 'brand-hero' : ''}`}>
      <WenLogo size={hero ? 104 : 46} />
      <div className="brand-text">
        {hero ? <h1>Undercover Wen</h1> : <strong className="brand-title">Undercover Wen</strong>}
        <span className="brand-sub">{SUBTITLE}</span>
      </div>
    </div>
  );
}

/** Bandeau bordeaux des pages hors partie (masqué par le CSS sur l’écran de partie, dont la disposition ne change pas). */
export function SiteHeader() {
  return (
    <header className="site-head">
      <Brand />
    </header>
  );
}
