import { Link } from 'react-router-dom';
import { LegalFooter } from '../components/LegalFooter';
import { Logo } from '../components/Logo';
import { useTitle } from '../hooks/useTitle';

export function Terms() {
  useTitle('Terms');
  return (
    <div className="landing">
      <header className="landing-nav">
        <Link to="/" aria-label="MacroMind home">
          <Logo />
        </Link>
      </header>
      <main id="main" className="prose-page prose">
        <h1>Terms of use</h1>
        <p className="muted">Plain language, so you know what you’re agreeing to. Last updated December 3, 2026.</p>

        <h2>What MacroMind is</h2>
        <p>
          MacroMind is a general wellness tool that suggests meals from foods you choose. It is <strong>not medical advice</strong>, and it is not for
          diagnosing, treating, curing or preventing any disease or condition. If you have a health condition, are pregnant or breastfeeding, take
          medication that affects blood sugar, or have a history of disordered eating, talk to a doctor or registered dietitian before changing how you
          eat.
        </p>

        <h2>Who can use it</h2>
        <p>You must be 18 or older to use MacroMind.</p>

        <h2>Estimates, not guarantees</h2>
        <p>
          Nutrition values, portion sizes, energy-expenditure estimates and foods recognized from what you type (including AI-parsed foods) are
          estimates. They can be wrong. Treat the numbers as a guide, not a measurement.
        </p>

        <h2>Allergies and what you eat</h2>
        <p>
          If you tell us about allergies, we leave out foods that list those allergens and foods whose allergens we don’t know. But food data can be
          incomplete or out of date, and recipes change. <strong>Always check the label.</strong> You are responsible for what you choose to eat.
        </p>

        <h2>Your data</h2>
        <p>
          You own your data. We use it to run MacroMind as described in our <Link to="/privacy">Privacy Policy</Link>. You can export it or delete your
          account at any time in Settings.
        </p>

        <h2>Fair use</h2>
        <p>Don’t misuse the service: no attempts to break, overload or reverse-engineer it, and no automated scraping.</p>

        <h2>No warranty</h2>
        <p>
          MacroMind is provided “as is” and “as available”, without warranties of any kind, express or implied, including fitness for a particular
          purpose. We don’t promise it will be uninterrupted, error-free or that it will help you reach a particular result.
        </p>

        <h2>Limitation of liability</h2>
        <p>
          To the fullest extent the law allows, MacroMind and its makers are not liable for any indirect, incidental, special or consequential damages,
          or for any harm arising from your use of the service or reliance on its suggestions. Where liability can’t be excluded, it is limited to the
          amount you paid us in the 12 months before the claim (MacroMind is currently free, so that may be zero).
        </p>

        <h2>Changes</h2>
        <p>
          We may update these terms. If a change is material, we’ll tell you in the app and ask you to agree again before you continue. You can stop
          using MacroMind and delete your account at any time.
        </p>

        <h2>Governing law</h2>
        <p>
          These terms are governed by the laws of <mark className="placeholder">[State]</mark>, USA, without regard to conflict-of-law rules.
        </p>

        <p>
          <Link to="/">← Back to MacroMind</Link>
        </p>
      </main>
      <LegalFooter />
    </div>
  );
}
