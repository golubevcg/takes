import { useRef, type ReactNode } from 'react';
import { PlusIcon } from '../shell/icons';

export interface SidebarProps {
  /** Opens the + menu below the button. */
  onAdd: (at: { x: number; y: number }) => void;
  addOpen: boolean;
  /** The project tree. */
  tree: ReactNode;
  /** The scene navigator for the open episode, or null when hidden or not a script. */
  scenes: { title: string; count: number; list: ReactNode } | null;
}

/** The project sidebar (288 px): the project tree, then the open episode's scenes. */
export function Sidebar({ onAdd, addOpen, tree, scenes }: SidebarProps) {
  const add = useRef<HTMLButtonElement>(null);
  return (
    <aside className="sidebar" aria-label="Project sidebar">
      <section className="sidebar-section sidebar-project" aria-labelledby="sidebar-project">
        <header className="sidebar-header">
          <h2 id="sidebar-project">Project</h2>
          <button
            ref={add}
            type="button"
            className="icon-button sidebar-add"
            aria-label="Add to project"
            title="Add to project"
            aria-haspopup="menu"
            aria-expanded={addOpen}
            onClick={() => {
              const rect = add.current!.getBoundingClientRect();
              onAdd({ x: rect.left, y: rect.bottom + 4 });
            }}
          >
            <PlusIcon size={16} />
          </button>
        </header>
        <div className="sidebar-scroll">{tree}</div>
      </section>
      {scenes && (
        <section className="sidebar-section sidebar-scenes" aria-labelledby="sidebar-scenes">
          <header className="sidebar-header">
            <h2 id="sidebar-scenes">{scenes.title}</h2>
            <span className="sidebar-count" aria-label={`${scenes.count} scenes`}>
              {scenes.count}
            </span>
          </header>
          <div className="sidebar-scroll">{scenes.list}</div>
        </section>
      )}
    </aside>
  );
}
