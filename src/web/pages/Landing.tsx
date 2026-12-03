import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { LegalFooter } from '../components/LegalFooter';
import { Logo } from '../components/Logo';
import { MacroLine, MacroSummary } from '../components/MacroSummary';
import { RestoreForm } from '../components/RestoreForm';
import { Sheet } from '../components/Sheet';
import { useTitle } from '../hooks/useTitle';

const PREVIEW = {
  targets: { kcal: 2100, protein: 160, carbs: 210, fat: 70 },
  eaten: { kcal: 1010, protein: 82, carbs: 96, fat: 31 },
  projected: { kcal: 2060, protein: 158, carbs: 204, fat: 68 },
};

const STEPS = [
  { n: 1, title: 'Tell us your day', body: 'When you wake, work, train and sleep. Meals land where they fit.' },
  { n: 2, title: 'Pick foods you keep', body: 'Tap the staples you already buy and prep. No recipes, no shopping list.' },
  { n: 3, title: 'Get a plan that learns', body: 'Tap Ate, Swap or Skip. It learns your tastes, timing, portions and real burn.' },
];

export function Landing() {
  useTitle('');
  const [restoreOpen, setRestoreOpen] = useState(false);
  return (
    <div className="landing">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="landing-nav">
        <Logo />
        <Link to="/start" className="btn btn-ghost btn-sm">
          Get started
        </Link>
      </header>
      <main id="main">
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">For lifters and meal-preppers</p>
            <h1 className="hero-title">Hit your protein. Skip the logging.</h1>
            <p className="hero-sub">
              MacroMind plans your day from the foods you already meal-prep and keep, timed around your training, and learns what you actually eat. One
              tap at night and your day’s logged.
            </p>
            <div className="hero-cta">
              <Link to="/start" className="btn btn-primary btn-lg">
                Plan my day, free
              </Link>
              <p className="muted small">Free. No signup to start.</p>
            </div>
          </div>

          <div className="hero-preview gingham" aria-label="Example of a planned day" role="img">
            <span className="hero-note" aria-hidden="true">
              your whole day, already on the stove
            </span>
            <div className="preview-frame" aria-hidden="true" inert>
              <div className="preview-head">
                <strong>Today</strong>
                <span className="muted small">Thu, Dec 3</span>
              </div>
              <MacroSummary {...PREVIEW} />
              <div className="card meal is-eaten">
                <div className="meal-done">
                  <span className="done-badge is-eaten">
                    <Icon name="check" size={16} />
                  </span>
                  <div className="meal-done-text">
                    <p className="meal-done-title">
                      Breakfast<span className="muted"> · 520 kcal</span>
                    </p>
                    <p className="meal-done-items muted">Greek yogurt, Oats, Blueberries</p>
                  </div>
                </div>
              </div>
              <div className="card meal is-next">
                <div className="meal-head">
                  <h3 className="meal-title">
                    <span className="muted small">12:30 · </span>Lunch
                    <span className="badge badge-pin">
                      <Icon name="pin" size={12} /> Meal prep
                    </span>
                  </h3>
                  <MacroLine m={{ kcal: 640, protein: 52, carbs: 62, fat: 18 }} compact />
                </div>
                <ul className="meal-items">
                  <li className="meal-item">
                    <div className="mi-text">
                      <span className="mi-name">Chicken breast</span>
                      <span className="mi-serving muted">1½ × 100 g cooked</span>
                    </div>
                  </li>
                  <li className="meal-item">
                    <div className="mi-text">
                      <span className="mi-name">Jasmine rice</span>
                      <span className="mi-serving muted">1 cup cooked</span>
                    </div>
                  </li>
                </ul>
                <p className="meal-why">Protein-heavy before your 6pm workout.</p>
                <div className="meal-actions">
                  <span className="btn btn-primary btn-eat">
                    <Icon name="check" size={18} /> Ate it
                  </span>
                  <span className="btn btn-secondary">
                    <Icon name="swap" size={18} /> Swap
                  </span>
                  <span className="btn btn-ghost">Skip</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="how" aria-labelledby="how-title">
          <div className="recipe-head">
            <p className="recipe-kicker">How it works</p>
            <h2 id="how-title" className="h2">
              Recipe for an easier day
            </h2>
            <p className="recipe-meta">
              <span>Serves: one busy person</span>
              <span>Prep: 2 minutes, once</span>
              <span>Cook time: none</span>
            </p>
          </div>
          <ol className="how-steps">
            {STEPS.map((s) => (
              <li key={s.n} className="how-step">
                <span className="how-n" aria-hidden="true">
                  {s.n}
                </span>
                <div>
                  <h3 className="h3">{s.title}</h3>
                  <p className="muted">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="features features-4">
          <div className="feature">
            <Icon name="clock" />
            <div>
              <h3 className="h3">Timed around training</h3>
              <p className="muted">Pre-workout carbs when you need them, a protein-heavy meal after, nothing heavy right before you lift.</p>
            </div>
          </div>
          <div className="feature">
            <Icon name="pin" />
            <div>
              <h3 className="h3">Meal-prep repeats</h3>
              <p className="muted">Pin the meal you batch-cooked and it repeats every day. Portions still adapt to hit your numbers.</p>
            </div>
          </div>
          <div className="feature">
            <Icon name="check" />
            <div>
              <h3 className="h3">Protein first</h3>
              <p className="muted">Every plan is built to land your protein target from foods you keep, then fills in carbs and fat.</p>
            </div>
          </div>
          <div className="feature">
            <Icon name="sparkle" />
            <div>
              <h3 className="h3">Targets that adapt</h3>
              <p className="muted">Weigh in now and then. MacroMind learns your real burn from your logs and adjusts, instead of trusting a formula forever.</p>
            </div>
          </div>
        </section>

        <section className="cta-band gingham">
          <h2 className="h2">Your protein, planned. Your day, logged in one tap.</h2>
          <Link to="/start" className="btn btn-primary btn-lg">
            Plan my day, free
          </Link>
          <button type="button" className="link-btn" onClick={() => setRestoreOpen(true)}>
            Already use MacroMind? Restore with your code
          </button>
        </section>
      </main>
      <LegalFooter />
      <Sheet open={restoreOpen} onClose={() => setRestoreOpen(false)} title="Restore your account">
        <RestoreForm onDone={() => setRestoreOpen(false)} />
      </Sheet>
    </div>
  );
}
