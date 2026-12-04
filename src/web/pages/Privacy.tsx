import { Link } from 'react-router-dom';
import { LegalFooter } from '../components/LegalFooter';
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
        <p className="muted">Short version: your data is used to plan your meals. We never sell it. Last updated December 3, 2026.</p>

        <h2>Anonymous by default</h2>
        <p>
          You don’t need an email or a password. When you first open MacroMind we create an anonymous account and keep you signed in with a cookie on this
          device. To use another device, create a recovery code in Settings.
        </p>

        <h2>What we collect, and why</h2>
        <ul>
          <li>
            <strong>Profile:</strong> goal, birth year, sex (optional), height, weight, activity level, diet and allergies, to set your targets and keep
            unsafe foods out of your plans.
          </li>
          <li>
            <strong>Health answers:</strong> whether you’re pregnant or breastfeeding, have chronic kidney disease, take insulin or sulfonylureas for
            diabetes, or have had an eating disorder. These change what MacroMind will suggest, to keep you safe.
          </li>
          <li>
            <strong>Food and body data:</strong> foods you keep or ban, what you eat and when, and your weigh-ins, to learn your tastes, timing, portions
            and real energy expenditure.
          </li>
          <li>
            <strong>Schedule:</strong> wake, sleep, work and workout times, to time your meals.
          </li>
          <li>
            <strong>Reminders (optional):</strong> if you turn them on, your browser’s push address, your timezone and reminder times. Notifications
            carry no data; your device fetches the message from us when it arrives.
          </li>
          <li>
            <strong>Feedback</strong> you send us, and basic technical logs (like errors) to keep the service running.
          </li>
        </ul>

        <h2>Your consent</h2>
        <p>
          Weight, food intake and health answers are health data. We only collect and use them after you explicitly agree, during setup, and only to
          personalize your plans and run MacroMind.
        </p>

        <h2>No selling. No ads.</h2>
        <p>
          We never sell your data and never share it for advertising. There are no third-party ad trackers in MacroMind. We use service providers (such as
          our hosting provider) only to run the service, under contract.
        </p>

        <h2>How it helps everyone</h2>
        <p>
          We learn from aggregate, de-identified patterns, for example “which foods people tend to swap for which”, to improve suggestions for everyone.
          These patterns never identify you.
        </p>

        <h2>Consumer health data rights</h2>
        <p>
          Laws like Washington’s My Health My Data Act give you specific rights over consumer health data. We extend them to everyone:
        </p>
        <ul>
          <li>
            <strong>Access:</strong> export everything we hold about you from Settings, at any time.
          </li>
          <li>
            <strong>Delete:</strong> delete your account and all its data from Settings. Deletion is permanent.
          </li>
          <li>
            <strong>Withdraw consent:</strong> you can withdraw consent at any time by deleting your account in Settings, or by contacting us. We then stop
            processing your health data.
          </li>
        </ul>
        <p>We keep your data until you delete your account. Backups that contain deleted data expire on a short, fixed schedule.</p>

        <h2>Contact</h2>
        <p>
          Questions or requests: <a href="mailto:emailrohan11@gmail.com">emailrohan11@gmail.com</a>
        </p>

        <h2>Not medical advice</h2>
        <p>
          MacroMind gives general nutrition guidance. See our <Link to="/terms">Terms</Link>.
        </p>

        <p>
          <Link to="/">← Back to MacroMind</Link>
        </p>
      </main>
      <LegalFooter />
    </div>
  );
}
