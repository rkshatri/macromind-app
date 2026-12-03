import type { ReactNode } from 'react';
import { useFeedback } from './FeedbackSheet';
import { Icon } from './Icon';

export function PageHeader({ title, sub, actions, children }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  const feedback = useFeedback();
  return (
    <header className="page-head">
      <div className="page-head-main">
        {children ?? (
          <div>
            <h1 className="page-title">{title}</h1>
            {sub && <p className="page-sub">{sub}</p>}
          </div>
        )}
      </div>
      <div className="page-head-actions">
        {actions}
        <button type="button" className="icon-btn only-mobile" aria-label="Send feedback" onClick={feedback.open}>
          <Icon name="message" />
        </button>
      </div>
    </header>
  );
}
