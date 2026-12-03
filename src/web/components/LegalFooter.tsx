import { Link } from 'react-router-dom';

export function LegalFooter({ compact }: { compact?: boolean }) {
  return (
    <footer className={compact ? 'legal-foot is-compact' : 'landing-foot'}>
      <nav className="legal-links" aria-label="Legal">
        <Link to="/terms">Terms</Link>
        <Link to="/privacy">Privacy</Link>
      </nav>
      <p className="muted small">
        Food data: <a href="https://fdc.nal.usda.gov" target="_blank" rel="noopener noreferrer">USDA FoodData Central</a> (public domain) and{' '}
        <a href="https://world.openfoodfacts.org" target="_blank" rel="noopener noreferrer">
          Open Food Facts
        </a>{' '}
        (ODbL).
      </p>
      {!compact && <p className="muted small">© {new Date().getFullYear()} MacroMind</p>}
    </footer>
  );
}
