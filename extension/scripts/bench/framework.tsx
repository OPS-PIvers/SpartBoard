import { useState } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';

const CATEGORIES = ['Homework', 'Quiz', 'Project'];

function AssignmentForm() {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [open, setOpen] = useState(false);
  return (
    <main className="panel" style={{ maxWidth: 900, margin: '24px auto' }}>
      <div className="row">
        <label htmlFor="title">Title</label>
        <input
          id="title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="row">
        <button aria-haspopup="listbox" onClick={() => setOpen((o) => !o)}>
          {category || 'Choose a category'}
        </button>
      </div>
      {open &&
        createPortal(
          <div className="menu" role="listbox" style={{ top: 140, left: 260 }}>
            {CATEGORIES.map((name) => (
              <div
                key={name}
                role="option"
                aria-selected={name === category}
                tabIndex={-1}
                style={{ padding: '8px 12px' }}
                onClick={() => {
                  setCategory(name);
                  setOpen(false);
                }}
              >
                {name}
              </div>
            ))}
          </div>,
          document.body
        )}
      <p id="state">{`${title}|${category}`}</p>
    </main>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<AssignmentForm />);
