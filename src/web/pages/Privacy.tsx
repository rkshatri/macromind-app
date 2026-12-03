import { Link } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { useTitle } from '../hooks/useTitle';

export function Privacy() {
  useTitle('Privacy');
  return (
    <div className="landing">
      <header className="landing-nav">
        <Link to="/" aria-label="MacroMind home">
          <Logo />
        </Link>
      </header>
      <main id="main" className="prose-page prose">
        <h1>Privacy, in plain language</h1>
        <p className="muted">Short version: your data is used to plan your meals, and nothing else.</p>

        <h2>Anonymous by default</h2>
        <p>
          You don’t need an email or a password. When you first open MacroMind we create an anonymous account and keep you signed in with a cookie on this
          device. If you want to use another device, you can create a recovery code in Settings.
        </p>

        <h2>What we store, and why</h2>
        <p>
          We store what you tell us (your goal, body stats, schedule), the foods you keep or ban, what you eat, your weigh-ins and the feedback you send.
          We use it to plan your meals and to learn your tastes, timing, portions and real energy expenditure.
        </p>

        <h2>How it helps everyone</h2>
        <p>
          We combine anonymous, aggregate signals (for example “people who keep oats often swap them for granola”) to improve suggestions for everyone.
          These never identify you.
        </p>

        <h2>No ads. No selling.</h2>
        <p>We don’t show ads, and we don’t sell or share your personal data with advertisers or data brokers.</p>

        <h2>You’re in control</h2>
        <p>
          In <Link to="/settings">Settings</Link> you can export everything we have about you as a file, or delete your account and all of its data at any
          time.
        </p>

        <h2>Not medical advice</h2>
        <p>MacroMind gives general nutrition guidance. If you have a medical condition, are pregnant, or have a history of disordered eating, talk to a professional first.</p>

        <p>
          <Link to="/">← Back to MacroMind</Link>
        </p>
      </main>
    </div>
  );
}
